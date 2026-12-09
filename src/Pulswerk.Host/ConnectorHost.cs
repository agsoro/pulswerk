// ConnectorHost.cs – orchestrates the Pulswerk connector lifecycle
//
//  Loads configuration, initialises stores, drivers, and the monitoring
//  dashboard, then hands off to DevicePoller for the actual read loops.

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.IO.BACnet;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pulswerk.Core;
using Pulswerk.Dashboard;
using Pulswerk.Drivers;
using Pulswerk.Drivers.BACnet;
using Pulswerk.Drivers.Ocpp;
using Pulswerk.Drivers.Knx;
using Pulswerk.Storage;
using Pulswerk.Billing;
using Pulswerk.Ems;

namespace Pulswerk.Host
{
    using TelemetryValues = Dictionary<string, object>;

    /// <summary>
    /// Hosts the full connector lifecycle: config → stores → drivers →
    /// monitoring dashboard → polling loops → graceful shutdown.
    /// </summary>
    sealed partial class ConnectorHost
    {
        readonly AppConfig _cfg;
        readonly Dictionary<string, ConnectionConfig> _connections;
        readonly Dictionary<string, IDeviceDriver> _drivers = new();
        readonly ConcurrentDictionary<string, byte> _offlineDevices = new();
        readonly ConcurrentDictionary<string, DateTime> _lastPolledAt = new();
        readonly Dictionary<string, SemaphoreSlim> _connLocks = new();

        ConsoleLogger _logger = null!;
        DashboardDataService? _dataService;
        TelemetryStore _dataStore = null!;
        AlarmStore _alarmStore = null!;
        BillingStore _billingStore = null!;
        DashboardServer? _dashboardServer;
        DevicePoller _poller = null!;
        ControlEngine? _controlEngine;

        ConnectorHost(AppConfig cfg)
        {
            _cfg = cfg;
            _connections = cfg.Connections.ToDictionary(c => c.Id);
        }

        // =====================================================================
        //  Entry point
        // =====================================================================

        /// <summary>
        /// Loads config, wires services, runs the polling loops, and blocks
        /// until Ctrl+C.  Returns the exit code (0 = clean shutdown).
        /// </summary>
        public static async Task<int> RunAsync()
        {
            var version = System.Reflection.Assembly.GetExecutingAssembly().GetName().Version;
            Console.WriteLine($"=== Pulswerk v{version?.Major}.{version?.Minor}.{version?.Build} ===\n");

            var loaded = LoadConfig();
            if (loaded == null) return 1;

            var (cfg, configPath) = loaded.Value;
            var host = new ConnectorHost(cfg);
            await host.StartAsync(configPath);
            return 0;
        }

        // =====================================================================
        //  Startup sequence
        // =====================================================================

        async Task StartAsync(string configPath)
        {
            InitLogging(configPath);
            InitStores();
            InitDrivers();
            PrintSummary();

            using var cts = new CancellationTokenSource();
            Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };
            IDisposable? sigtermReg = null;
            if (!OperatingSystem.IsWindows())
            {
                sigtermReg = System.Runtime.InteropServices.PosixSignalRegistration.Create(
                    System.Runtime.InteropServices.PosixSignal.SIGTERM,
                    ctx => { ctx.Cancel = true; cts.Cancel(); });
            }

            Task dashboardTask = StartMonitoringDashboard(cts.Token);
            StartBacnetClients();
            StartKnxConnections();

            InitializeConnectionLocks();
            _controlEngine = new ControlEngine(
                _cfg.Controls, _cfg.Devices, _drivers, _connections, _connLocks, _alarmStore);
            if (_cfg.Modules?.Ems ?? true)
            {
                var emsValues = Pulswerk.Ems.EmsService.Instance.GetTelemetryValues()
                    .ToDictionary(
                        pair => pair.Key.StartsWith("ems_", StringComparison.OrdinalIgnoreCase)
                            ? pair.Key
                            : $"ems_{pair.Key}",
                        pair => pair.Value);
                _controlEngine.Update(emsValues);
            }

            _poller = new DevicePoller(
                _drivers, _dataService, _offlineDevices, _lastPolledAt,
                values => _controlEngine.Update(values),
                deviceName => _controlEngine.MarkDeviceSeen(deviceName));
            StartPollingLoops(cts.Token);
            StartControlLoop(cts.Token);

            // BACnet COV discovery + hierarchy run in background — Modbus polling is already active
            _ = Task.Run(() => StartCovSubscriptions(cts.Token), cts.Token);
            StartHierarchyJobs(cts.Token);

            // Block until Ctrl+C or SIGTERM
            try { await Task.Delay(-1, cts.Token); }
            catch (TaskCanceledException) { }

            try
            {
                await dashboardTask;
            }
            catch (OperationCanceledException) { }
            finally
            {
                Shutdown();
                sigtermReg?.Dispose();
            }
        }

        // ── Config loading ───────────────────────────────────────────────────

        static (AppConfig Cfg, string Path)? LoadConfig()
        {
            string? baseConfigPath = ResolveConfigPath();
            if (baseConfigPath == null)
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.Error.WriteLine("\n[FATAL] pulswerk.json not found.");
                Console.Error.WriteLine("The application cannot start without settings. Please check your deployment.");
                Console.ResetColor();
                return null;
            }

            try
            {
                var options = new JsonSerializerOptions
                {
                    ReadCommentHandling = JsonCommentHandling.Skip,
                    AllowTrailingCommas = true
                };

                string baseJson = File.ReadAllText(baseConfigPath);
                var baseCfg = JsonSerializer.Deserialize<AppConfig>(baseJson, options)
                              ?? throw new Exception("Deserialization returned null.");

                string dataDir = Path.Combine(AppContext.BaseDirectory, "data");
                if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);

                string overridePath = Path.Combine(dataDir, "pulswerk.override.json");
                if (File.Exists(overridePath))
                {
                    try
                    {
                        string overrideJson = File.ReadAllText(overridePath);
                        var overrideCfg = JsonSerializer.Deserialize<AppConfig>(overrideJson, options);
                        if (overrideCfg != null)
                        {
                            // Merge base and override configs
                            baseCfg = MergeConfigs(baseCfg, overrideCfg);
                            Log.Info($"[Config] Loaded override config from {overridePath}");
                        }
                    }
                    catch (Exception ex)
                    {
                        Log.Error($"[Config] Failed to load override config: {ex.Message}");
                    }
                }

                ConfigValidator.Validate(baseCfg);
                return (baseCfg, baseConfigPath);
            }
            catch (JsonException ex)
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.Error.WriteLine("\n[FATAL] Syntax error in pulswerk.json:");
                Console.Error.WriteLine($"  Line {ex.LineNumber}, Position {ex.BytePositionInLine}: {ex.Message}");
                Console.Error.WriteLine("\nApplication will now exit.");
                Console.ResetColor();
                return null;
            }
            catch (Exception ex)
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.Error.WriteLine("\n[FATAL] Invalid configuration:");
                Console.Error.WriteLine(ex.Message);
                Console.Error.WriteLine("\nApplication will now exit.");
                Console.ResetColor();
                return null;
            }
        }

        static AppConfig MergeConfigs(AppConfig baseCfg, AppConfig overrideCfg)
        {
            var mergedConnections = new List<ConnectionConfig>(baseCfg.Connections ?? new());
            if (overrideCfg.Connections != null)
            {
                foreach (var c in overrideCfg.Connections)
                {
                    var existing = mergedConnections.FindIndex(x => x.Id == c.Id);
                    if (existing >= 0) mergedConnections[existing] = c;
                    else mergedConnections.Add(c);
                }
            }

            var mergedDevices = new List<DeviceConfig>(baseCfg.Devices ?? new());
            if (overrideCfg.Devices != null)
            {
                foreach (var d in overrideCfg.Devices)
                {
                    var existing = mergedDevices.FindIndex(x => x.Id == d.Id);
                    if (existing >= 0) mergedDevices[existing] = d;
                    else mergedDevices.Add(d);
                }
            }

            return new AppConfig(
                overrideCfg.InfluxDb ?? baseCfg.InfluxDb,
                overrideCfg.Database ?? baseCfg.Database,
                overrideCfg.Polling ?? baseCfg.Polling,
                mergedConnections,
                mergedDevices,
                overrideCfg.Server ?? baseCfg.Server,
                overrideCfg.Modules ?? baseCfg.Modules,
                overrideCfg.Latitude ?? baseCfg.Latitude,
                overrideCfg.Longitude ?? baseCfg.Longitude,
                overrideCfg.Controls ?? baseCfg.Controls,
                overrideCfg.Mobilithek ?? baseCfg.Mobilithek
            );
        }

        // ── Logging ──────────────────────────────────────────────────────────

        void InitLogging(string configPath)
        {
            _logger = new ConsoleLogger(new LogBuffer(_cfg.Server?.LogBufferSize ?? 5000));
            Log.Init(_logger);
            Log.Info($"Config: {configPath}");
        }

        // ── Data stores ──────────────────────────────────────────────────────

        void InitStores()
        {
            var influx = _cfg.InfluxDb ?? new InfluxConfig();
            string influxUrl = Environment.GetEnvironmentVariable("INFLUXDB_URL") ?? influx.Url;
            string influxToken = Environment.GetEnvironmentVariable("INFLUXDB_TOKEN") ?? influx.Token;
            string influxOrg = Environment.GetEnvironmentVariable("INFLUXDB_ORG") ?? influx.Org;
            string influxBucket = Environment.GetEnvironmentVariable("INFLUXDB_BUCKET") ?? influx.Bucket;

            var dbCfg = _cfg.Database ?? new DatabaseConfig();

            _dataStore = new TelemetryStore(
                influxUrl, influxToken, influxOrg, influxBucket,
                dbCfg.RetentionDays, dbCfg.CompactionAfterDays);

            string dataDir = Path.Combine(AppContext.BaseDirectory, "data");
            if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);
            string alarmDbPath = Path.Combine(dataDir, "alarms.db");
            _alarmStore = new AlarmStore(alarmDbPath);

            string billingDbPath = Path.Combine(dataDir, "billing.db");
            _billingStore = new BillingStore(billingDbPath);

            Log.Info($"InfluxDB: {influxUrl} org={influxOrg} bucket={influxBucket}");
            Log.Info($"AlarmDB:  {alarmDbPath}");
            Log.Info($"BillingDB: {billingDbPath}");
        }

        // ── Drivers ──────────────────────────────────────────────────────────

        void InitDrivers()
        {
            _ = typeof(Pulswerk.Ems.EmsService).Assembly;
            foreach (var d in _cfg.Devices)
            {
                if (d.DeviceType == "virtual" || d.DeviceType == "ems") continue;
                var driver = DeviceDriverFactory.Create(d.DeviceType);
                if (driver is Pulswerk.Drivers.Weather.OpenMeteoDriver weather)
                    weather.ConfigureLocation(_cfg.Latitude, _cfg.Longitude);
                _drivers[d.Name] = driver;
                _lastPolledAt[d.Name] = DateTime.MinValue;
            }
        }

        // ── Summary ──────────────────────────────────────────────────────────

        void PrintSummary()
        {
            Log.Info($"Server Config: Port={_cfg.Server?.Port}");

            Log.Info("Connections (" + _cfg.Connections.Count + "):");
            foreach (var c in _cfg.Connections)
                Log.Info($"  [{c.Id,-22}] {c.Type,-12} {c.Address}:{c.Port}");

            Log.Info($"Devices ({_cfg.Devices.Count}):");
            foreach (var d in _cfg.Devices)
            {
                if (d.ConnectionId != null && _connections.TryGetValue(d.ConnectionId, out var conn))
                {
                    var addr = d.Address ?? conn.Address;
                    Log.Info($"  [{d.DeviceType,-15}] {d.Name,-38} → {addr}:{conn.Port}");
                }
            }
        }

        // ── Monitoring dashboard ─────────────────────────────────────────────

        Task StartMonitoringDashboard(CancellationToken ct)
        {
            if (_cfg.Server == null) return Task.CompletedTask;
            Log.Info($"Starting dashboard on port {_cfg.Server.Port}...");

            var dataService = new DashboardDataService(
                _logger.Buffer, _cfg, _dataStore, _alarmStore,
                _offlineDevices, _lastPolledAt, _drivers);
            _dataService = dataService;

            string dataDir = Path.Combine(AppContext.BaseDirectory, "data");
            var dashboardStore = new DashboardStore(dataDir);

            _dashboardServer = new DashboardServer(dataService, dashboardStore, _billingStore);
            var server = _dashboardServer;

            var modules = _cfg.Modules ?? new ModulesConfig();

            if (modules.Wallbox)
            {
                OcppManagerService.Instance.Initialize(_billingStore);
                OcppManagerService.Instance.OnTelemetryUpdated += (chargePointId, key, value) =>
                {
                    var device = dataService.Config.Devices.Find(d => 
                        d.DeviceType.Equals("ocpp", StringComparison.OrdinalIgnoreCase) && 
                        string.Equals(d.Id, chargePointId, StringComparison.OrdinalIgnoreCase)
                    );

                    if (device != null)
                    {
                        var update = new Dictionary<string, object>
                        {
                            [$"{device.Id}_{key}"] = value
                        };
                        var persisted = dataService.UpdateTelemetries(update);
                        if (persisted != null)
                        {
                            foreach (var p in persisted)
                            {
                                _dataStore.Insert(p.Key,
                                    new DateTimeOffset(p.Value.ts).ToUnixTimeMilliseconds(),
                                    p.Value.val);
                            }
                        }
                    }
                };

                OcppManagerService.Instance.OnServerTelemetryUpdated += (key, value) =>
                {
                    var serverDevices = dataService.Config.Devices.Where(d =>
                        d.DeviceType.Equals("ocpp-master", StringComparison.OrdinalIgnoreCase)
                    );

                    foreach (var sDev in serverDevices)
                    {
                        var update = new Dictionary<string, object>
                        {
                            [$"{sDev.Id}_{key}"] = value
                        };
                        var persisted = dataService.UpdateTelemetries(update);
                        if (persisted != null)
                        {
                            foreach (var p in persisted)
                            {
                                _dataStore.Insert(p.Key,
                                    new DateTimeOffset(p.Value.ts).ToUnixTimeMilliseconds(),
                                    p.Value.val);
                            }
                        }
                    }
                };
            }

            if (modules.Ems)
            {
                var emsDevice = dataService.Config.Devices.FirstOrDefault(d => d.Id.Equals("ems", StringComparison.OrdinalIgnoreCase));
                if (emsDevice == null)
                {
                    emsDevice = new DeviceConfig(
                        Id: "ems",
                        Name: "Energy Management System",
                        DeviceType: "ems",
                        Path: new List<string> { "EMS" }
                    );
                    dataService.Config.Devices.Add(emsDevice);
                }

                if (!_drivers.ContainsKey(emsDevice.Name))
                {
                    _drivers[emsDevice.Name] = new Pulswerk.Ems.EmsDriver();
                }

                EmsService.Instance.Initialize(
                    _dataStore,
                    _billingStore,
                    key =>
                    {
                        var liveVals = dataService.GetCurrentValues(new List<string> { key });
                        if (liveVals.TryGetValue(key, out var liveStr) && double.TryParse(liveStr, out double liveVal))
                            return liveVal;
                        return null;
                    },
                    async (key, value) => await dataService.WriteValueAsync(key, value)
                );

                // Automatically register all configured OCPP wallboxes as EMS consumers with defaults.
                EmsService.Instance.SyncWallboxConsumers(dataService.Config.Devices);

                EmsService.Instance.OnTelemetryUpdated += (telemetries) =>
                {
                    var update = new Dictionary<string, object>();
                    foreach (var kvp in telemetries)
                    {
                        string fullKey = kvp.Key.StartsWith("ems_") ? kvp.Key : $"ems_{kvp.Key}";
                        update[fullKey] = kvp.Value;
                    }

                    _controlEngine?.Update(update);

                    var persisted = dataService.UpdateTelemetries(update, isPush: true);
                    if (persisted != null)
                    {
                        foreach (var p in persisted)
                        {
                            _dataStore.Insert(p.Key,
                                new DateTimeOffset(p.Value.ts).ToUnixTimeMilliseconds(),
                                p.Value.val);
                        }
                    }
                };

                EmsService.Instance.Start();
            }

            return Task.Run(async () =>
            {
                try { await server.RunAsync(ct); }
                catch (OperationCanceledException) { }
                catch (Exception ex) { Log.Error($"[Monitoring] {ex.Message}"); }
            }, ct);
        }

        // ── BACnet client init ───────────────────────────────────────────────

        void StartBacnetClients()
        {
            foreach (var conn in _cfg.Connections.Where(c => c.Type == "bacnet-ip"))
            {
                int bindPort = conn.LocalPort
                    ?? throw new InvalidOperationException($"Connection '{conn.Id}' is missing localPort.");
                string bindAddr = string.IsNullOrWhiteSpace(conn.LocalAddress)
                    ? "0.0.0.0" : conn.LocalAddress;

                Log.Info($"[BACnet] Initialising connection '{conn.Id}' (addr={bindAddr}, port={bindPort}, deviceId={conn.LocalDeviceId ?? 1234})…");
                try
                {
                    var client = BacnetDriver.GetSharedClient(conn);

                    if (client == null)
                    {
                        var transport = new BacnetIpUdpProtocolTransport(
                            bindPort, false, false, 1472, bindAddr);
                        client = new BacnetClient(transport, (int)(conn.LocalDeviceId ?? 1234));
                        client.Start();
                        Log.Info($"[BACnet] Started new client for '{conn.Id}' on port {bindPort}.");
                    }
                    else
                    {
                        Log.Info($"[BACnet] Reusing existing client for '{conn.Id}' on port {bindPort}.");
                    }

                    BacnetDriver.RegisterClient(conn.Id, bindAddr, bindPort, client);
                }
                catch (Exception ex)
                {
                    Log.Error($"[BACnet] Failed to start client for connection '{conn.Id}' on port {bindPort}: {ex.Message}");
                }
            }
        }

        // ── KNX client init ──────────────────────────────────────────────────

        void StartKnxConnections()
        {
            // Apply the process-wide concurrent-connect limit before starting any
            // connection. The first KNX connection that specifies the value wins.
            var maxConcurrent = _cfg.Connections
                .Where(c => c.Type == "knx-ip" && c.KnxMaxConcurrentConnects.HasValue)
                .Select(c => c.KnxMaxConcurrentConnects!.Value)
                .Cast<int?>()
                .FirstOrDefault();
            if (maxConcurrent.HasValue)
            {
                Log.Info($"[KNX] Limiting concurrent tunnel handshakes to {maxConcurrent.Value}.");
                KnxConnection.ConfigureMaxConcurrentConnects(maxConcurrent.Value);
            }

            foreach (var conn in _cfg.Connections.Where(c => c.Type == "knx-ip"))
            {
                try
                {
                    Log.Info($"[KNX] Initialising connection '{conn.Id}'...");
                    var knxConn = new KnxConnection(conn);

                    // Unsolicited GroupValueWrite telegrams (a device spontaneously pushing
                    // a new value) are genuine "push" traffic — feed them straight into the
                    // telemetry pipeline tagged as push, mirroring the BACnet COV path,
                    // instead of waiting for the next poll cycle to scrape the cache as pull.
                    var capturedConn = conn;
                    knxConn.OnUnsolicitedGroupWrite += (groupAddress, payload) =>
                        HandleKnxPush(capturedConn, groupAddress, payload);

                    knxConn.Start();
                }
                catch (Exception ex)
                {
                    Log.Error($"[KNX] Failed to start connection '{conn.Id}': {ex.Message}");
                }
            }
        }

        // Handles an unsolicited KNX GroupValueWrite by decoding it for every KNX device on
        // the originating connection and publishing the affected telemetries as push traffic.
        void HandleKnxPush(ConnectionConfig conn, ushort groupAddress, byte[] payload)
        {
            try
            {
                var devices = _cfg.Devices.Where(d =>
                    string.Equals(d.DeviceType, "knx", StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(d.ConnectionId, conn.Id, StringComparison.OrdinalIgnoreCase));

                foreach (var device in devices)
                {
                    if (!_drivers.TryGetValue(device.Name, out var driver) || driver is not KnxDriver knxDriver)
                        continue;

                    var values = knxDriver.DecodePushUpdate(device, groupAddress, payload);
                    if (values.Count == 0)
                        continue;

                    _dataStore.InsertBatch(values);
                    var persisted = _dataService?.UpdateTelemetries(values, isPush: true);
                    if (persisted != null)
                    {
                        foreach (var p in persisted)
                        {
                            if (!values.ContainsKey(p.Key))
                                _dataStore.Insert(p.Key,
                                    new DateTimeOffset(p.Value.ts).ToUnixTimeMilliseconds(),
                                    p.Value.val);
                        }
                    }

                    _controlEngine?.Update(values);

                    _lastPolledAt[device.Name] = DateTime.UtcNow;
                }
            }
            catch (Exception ex)
            {
                Log.Debug($"[KNX] Failed to handle pushed value for {KnxConnection.FormatGroupAddress(groupAddress)} on '{conn.Id}': {ex.Message}");
            }
        }

        void ShutdownKnxConnections()
        {
            foreach (var conn in _cfg.Connections.Where(c => c.Type == "knx-ip"))
            {
                if (KnxConnection.TryGetConnection(conn.Id, out var knxConn) && knxConn != null)
                {
                    try
                    {
                        knxConn.Dispose();
                    }
                    catch (Exception ex)
                    {
                        Log.Error($"[KNX] Error during disconnect of '{conn.Id}': {ex.Message}");
                    }
                }
            }
        }

        // ── COV subscriptions ────────────────────────────────────────────────

        void StartCovSubscriptions(CancellationToken ct)
        {
            // Group COV devices by connection — parallelize across connections,
            // but keep devices on the same connection sequential to avoid
            // UDP contention on the shared BACnet socket.
            var covDevices = _cfg.Devices
                .Where(d => d.EffectiveCov is { Enabled: true })
                .GroupBy(d => d.ConnectionId)
                .ToList();

            if (covDevices.Count == 0) return;

            var tasks = covDevices.Select(connGroup => Task.Run(() =>
            {
                foreach (var d in connGroup)
                {
                    try
                    {
                        var covDriver = _drivers[d.Name] as BacnetDriver;
                        if (covDriver == null)
                        {
                            Log.Warning($"[COV] Skipping '{d.Name}': driver is {d.DeviceType}, not BACnet.");
                            continue;
                        }

                        var capturedDevice = d;
                        if (d.ConnectionId == null || !_connections.TryGetValue(d.ConnectionId, out var capturedConn))
                        {
                            Log.Error($"[COV] Device '{d.Name}' has invalid connectionId '{d.ConnectionId}'");
                            continue;
                        }

                        Log.Info($"[COV] Initialising COV mode for '{d.Name}'…");

                        covDriver.InitCovMode(
                            capturedConn,
                            capturedDevice,
                            _alarmStore,
                            _dataStore,
                            telemetryValues =>
                            {
                                var persisted = _dataService?.UpdateTelemetries(telemetryValues, isPush: true);
                                if (persisted != null)
                                {
                                    foreach (var p in persisted)
                                        _dataStore.Insert(p.Key,
                                            new DateTimeOffset(p.Value.ts).ToUnixTimeMilliseconds(),
                                            p.Value.val);
                                }
                                return Task.CompletedTask;
                            },
                            attributes => { _dataService?.UpdateAttributes(attributes); return Task.CompletedTask; });

                        _lastPolledAt[d.Name] = DateTime.UtcNow;
                    }
                    catch (Exception ex)
                    {
                        Log.Error($"[COV] Failed to init COV for '{d.Name}': {ex.Message}");
                    }
                }
            }, ct)).ToArray();

            Task.WaitAll(tasks);
            Log.Info($"[COV] All COV subscriptions initialised ({covDevices.Sum(g => g.Count())} devices across {covDevices.Count} connections).");
        }

        // ── BACnet hierarchy background jobs ─────────────────────────────────

        void StartHierarchyJobs(CancellationToken ct)
        {
            foreach (var d in _cfg.Devices)
            {
                if (!IsBacnet(d) || !d.HierarchyEnabled) continue;

                var driver = _drivers[d.Name] as BacnetDriver;
                if (driver == null) continue;

                var capturedDevice = d;
                _ = Task.Run(async () =>
                {
                    Log.Info($"[Hierarchy] Background job started for '{capturedDevice.Name}'.");
                    try
                    {
                        DezikoTree? tree = null;
                        while (!ct.IsCancellationRequested)
                        {
                            tree = driver.GetDiscoveredTree(capturedDevice.Name);
                            if (tree is not null) break;
                            await Task.Delay(5_000, ct);
                        }

                        if (tree is null || ct.IsCancellationRequested) return;

                        Log.Info(
                            $"[Hierarchy] Tree ready for '{capturedDevice.Name}' " +
                            $"(roots={tree.Roots.Count}).");
                        driver.MarkHierarchyReady(capturedDevice.Name);
                        Log.Info(
                            $"[Hierarchy] Asset map initialized for '{capturedDevice.Name}'.");
                    }
                    catch (OperationCanceledException) { /* shutting down */ }
                    catch (Exception ex)
                    {
                        Log.Error($"[Hierarchy] '{capturedDevice.Name}': {ex.GetType().Name}: {ex.Message}");
                    }
                }, ct);
            }
        }

        // ── Polling loops ────────────────────────────────────────────────────

        void StartPollingLoops(CancellationToken ct)
        {
            Log.Info("Starting device polling loops. Ctrl+C to stop.");

            int staggerIndex = 0;
            foreach (var device in _cfg.Devices)
            {
                if (device.DeviceType == "virtual" || device.DeviceType == "ems") continue;
                var capturedDevice = device;
                if (device.ConnectionId == null || !_connections.TryGetValue(device.ConnectionId, out var capturedConn))
                {
                    Log.Error($"[Loop] Device '{device.Name}' has invalid connectionId '{device.ConnectionId}'");
                    continue;
                }
                var connLock = _connLocks[device.ConnectionId];

                // BACnet devices default to 1h full-read interval to avoid overloading
                // field controllers. COV-mode devices handle real-time updates via
                // subscriptions; this interval only governs periodic rediscovery/full reads.
                int defaultIntervalSeconds = IsBacnet(device) ? 3600
                    : IsWeather(device) ? 900
                    : (_cfg.Polling?.IntervalSeconds ?? 60);

                int intervalMs = (capturedDevice.PollIntervalSeconds ?? defaultIntervalSeconds) * 1000;

                // Stagger each device loop start by 250ms to spread initial load
                int staggerMs = staggerIndex++ * 250;

                _ = Task.Run(async () =>
                {
                    // Initial stagger delay
                    if (staggerMs > 0)
                    {
                        try { await Task.Delay(staggerMs, ct); }
                        catch (TaskCanceledException) { return; }
                    }

                    while (!ct.IsCancellationRequested)
                    {
                        try
                        {
                            await connLock.WaitAsync(ct);
                            try
                            {
                                _poller.PollAndPublish(
                                    capturedDevice, capturedConn,
                                    _dataStore, _alarmStore, intervalMs);
                            }
                            finally
                            {
                                connLock.Release();
                            }
                        }
                        catch (OperationCanceledException) { break; }
                        catch (Exception ex)
                        {
                            Log.Error($"[Loop] FATAL error for {capturedDevice.Name}: {ex.Message}");
                        }

                        try { await Task.Delay(1_000, ct); }
                        catch (TaskCanceledException) { break; }
                    }
                }, ct);
            }
        }

        void InitializeConnectionLocks()
        {
            foreach (var conn in _cfg.Connections)
                _connLocks[conn.Id] = new SemaphoreSlim(1, 1);
        }

        void StartControlLoop(CancellationToken ct)
        {
            if (_controlEngine is not { HasRules: true }) return;

            Log.Info($"Starting control rules ({_cfg.Controls!.Count}).");
            _ = Task.Run(async () =>
            {
                while (!ct.IsCancellationRequested)
                {
                    try { await _controlEngine.EvaluateDueAsync(); }
                    catch (Exception ex) { Log.Error($"[Control] Evaluation error: {ex.Message}"); }

                    try { await Task.Delay(1_000, ct); }
                    catch (TaskCanceledException) { break; }
                }
            }, ct);
        }

        // ── Shutdown ─────────────────────────────────────────────────────────

        void Shutdown()
        {
            Log.Info("Shutting down…");

            ShutdownKnxConnections();

            foreach (var d in _cfg.Devices)
                if (d.EffectiveCov is { Enabled: true })
                    (_drivers[d.Name] as BacnetDriver)?.DisposeCovClient(d.Name);

            var dbCfg = _cfg.Database ?? new DatabaseConfig();
            _alarmStore.PurgeCleared(dbCfg.AlarmRetentionDays);

            if (_cfg.Modules?.Ems ?? true)
            {
                EmsService.Instance.Stop();
            }
            _dataStore.Dispose();
            _alarmStore.Dispose();
            _billingStore.Dispose();
            _dashboardServer?.Dispose();

            // Dispose the per-connection serialisation semaphores (each allocates a WaitHandle).
            foreach (var sem in _connLocks.Values)
            {
                try { sem.Dispose(); } catch { }
            }
            _connLocks.Clear();
        }

        // ── Helpers ──────────────────────────────────────────────────────────

        static bool IsBacnet(DeviceConfig d) =>
            d.DeviceType.Equals("bacnet", StringComparison.OrdinalIgnoreCase) ||
            d.DeviceType.Equals("deziko", StringComparison.OrdinalIgnoreCase);

        static bool IsWeather(DeviceConfig d) =>
            d.DeviceType.Equals("open-meteo", StringComparison.OrdinalIgnoreCase);

        static string? ResolveConfigPath()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null)
            {
                var path = Path.Combine(dir.FullName, "pulswerk.json");
                if (File.Exists(path)) return path;
                dir = dir.Parent;
            }
            return null;
        }
    }
}
