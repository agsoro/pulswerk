using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Pulswerk.Core;
using Pulswerk.Storage;
using Pulswerk.Billing;

namespace Pulswerk.Drivers.Ocpp
{
    public sealed class OcppManagerService
    {
        private static readonly Lazy<OcppManagerService> _instance = new(() => new OcppManagerService());
        public static OcppManagerService Instance => _instance.Value;

        // Tracks active WebSocket connections by ChargePointId
        private readonly ConcurrentDictionary<string, WebSocket> _activeSockets = new(StringComparer.OrdinalIgnoreCase);

        // Tracks in-memory live telemetry values by ChargePointId
        private readonly ConcurrentDictionary<string, Dictionary<string, object>> _liveTelemetry = new(StringComparer.OrdinalIgnoreCase);

        // Tracks active transaction IDs to details (ChargePointId, ConnectorId, IdTag, StartMeterValue)
        private readonly ConcurrentDictionary<int, ActiveTransactionInfo> _activeTransactions = new();
        private readonly ConcurrentDictionary<string, int> _chargePointTransactionIds = new(StringComparer.OrdinalIgnoreCase);
        private readonly ConcurrentDictionary<string, int> _chargePointConnectorIds = new(StringComparer.OrdinalIgnoreCase);
        private readonly ConcurrentDictionary<string, TaskCompletionSource<bool>> _pendingCallResults = new();

        // Serializes outbound frames per charge point: WebSocket.SendAsync must not be
        // called concurrently, and sends now originate from both the receive loop and
        // background CALL handlers.
        private readonly ConcurrentDictionary<string, SemaphoreSlim> _sendLocks = new(StringComparer.OrdinalIgnoreCase);

        // Chains CALL handlers per charge point so they still run in arrival order even
        // though the receive loop no longer awaits them.
        private readonly ConcurrentDictionary<string, Task> _callChains = new(StringComparer.OrdinalIgnoreCase);

        // Incremented on every accepted WebSocket connection. Telemetry configuration is
        // applied once per generation, so the connect hook and the BootNotification handler
        // do not send the same ChangeConfiguration batch twice on every reconnect.
        private readonly ConcurrentDictionary<string, int> _connectionGenerations = new(StringComparer.OrdinalIgnoreCase);
        private readonly ConcurrentDictionary<string, int> _configuredGenerations = new(StringComparer.OrdinalIgnoreCase);
        private readonly ConcurrentDictionary<string, SemaphoreSlim> _configLocks = new(StringComparer.OrdinalIgnoreCase);
        private readonly ConcurrentDictionary<string, SemaphoreSlim> _chargingProfileLocks = new(StringComparer.OrdinalIgnoreCase);

        private Timer? _watchdogTimer;

        private int _transactionIdCounter = 1000;
        private BillingStore? _billingStore;

        // Fixed maximum per-phase charge current (A) and the default number of phases.
        public const double DefaultMaxCurrentAmps = 16.0;
        public const int MaxPhases = 3;

        // Minimum charge current per phase (IEC 61851 / OCPP). A car will not charge
        // below this, so when power drops below 4.14 kW we switch to 1 phase (@ 6A = 1.38 kW)
        // instead of reducing below 6A. Below 1.38 kW charging is paused (0A).
        public const double MinCurrentAmps = 6.0;

        /// <summary>How long to wait for a charge point CallResult before treating the call as failed.</summary>
        private static readonly TimeSpan CallResultTimeout = TimeSpan.FromSeconds(10);

        public event Action<string, string, object>? OnTelemetryUpdated;
        public event Action<string, object>? OnServerTelemetryUpdated;

        private OcppManagerService() { }

        public void Initialize(BillingStore billingStore)
        {
            _billingStore = billingStore;
            _watchdogTimer ??= new Timer(CheckWatchdog, null, TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(30));
            Log.Info("[OCPP] OcppManagerService initialized.");
        }

        public bool IsConnected(string chargePointId) => _activeSockets.ContainsKey(chargePointId);

        public Dictionary<string, object> GetTelemetry(string chargePointId)
        {
            if (_liveTelemetry.TryGetValue(chargePointId, out var dict))
            {
                lock (dict)
                {
                    var res = new Dictionary<string, object>(dict);
                    if (!res.ContainsKey("charging_phases"))
                        res["charging_phases"] = (double)MaxPhases;
                    return res;
                }
            }
            return new Dictionary<string, object>
            {
                ["status"] = "Unavailable",
                ["power"] = 0.0,
                ["energy_import"] = 0.0,
                ["current"] = 0.0,
                ["voltage"] = 0.0,
                ["active_user"] = "None",
                ["charging_phases"] = (double)MaxPhases
            };
        }

        // Handles WebSocket connection loop
        public async Task HandleConnectionAsync(string chargePointId, WebSocket socket, CancellationToken ct)
        {
            Log.Info($"[OCPP] Charger '{chargePointId}' connecting...");
            
            // Atomically register the new socket before closing any previous one.
            // Awaiting oldSocket.CloseAsync before registering would leave a gap where a
            // third connection could register and then be overwritten/removed by this one.
            WebSocket? oldSocket = null;
            while (true)
            {
                if (_activeSockets.TryGetValue(chargePointId, out var existing))
                {
                    if (_activeSockets.TryUpdate(chargePointId, socket, existing))
                    {
                        oldSocket = existing;
                        break;
                    }
                }
                else if (_activeSockets.TryAdd(chargePointId, socket))
                {
                    oldSocket = null;
                    break;
                }
            }

            if (oldSocket != null && !ReferenceEquals(oldSocket, socket))
            {
                Log.Info($"[OCPP] Charger '{chargePointId}' replacing existing active WebSocket connection.");
                var replacedSocket = oldSocket;
                _ = Task.Run(async () =>
                {
                    try
                    {
                        using var closeCts = new CancellationTokenSource(TimeSpan.FromSeconds(2));
                        if (replacedSocket.State == WebSocketState.Open || replacedSocket.State == WebSocketState.CloseReceived)
                        {
                            await replacedSocket.CloseAsync(WebSocketCloseStatus.NormalClosure, "Replaced", closeCts.Token);
                        }
                    }
                    catch
                    {
                        try { replacedSocket.Abort(); } catch { }
                    }
                    finally
                    {
                        // The replaced socket is no longer referenced anywhere — dispose it instead of
                        // leaving it for the finalizer (it holds an unmanaged socket handle + buffers).
                        try { replacedSocket.Dispose(); } catch { }
                    }
                });
            }

            int generation = _connectionGenerations.AddOrUpdate(chargePointId, 1, (_, previous) => previous + 1);
            
            // Set initial telemetry as connected
            UpdateTelemetryValue(chargePointId, "status", "Connected");
            Log.Info($"[OCPP] Charger '{chargePointId}' connected successfully.");

            _ = Task.Run(async () =>
            {
                await Task.Delay(500);
                await ConfigureChargerTelemetryAsync(chargePointId);
            });

            var buffer = new byte[8192];
            try
            {
                while (socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
                {
                    using var ms = new MemoryStream();
                    WebSocketReceiveResult result;
                    do
                    {
                        result = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), ct);
                        if (result.MessageType == WebSocketMessageType.Close)
                            break;

                        ms.Write(buffer, 0, result.Count);

                        // Prevent unbounded memory allocation (max 2MB per message)
                        if (ms.Length > 2 * 1024 * 1024)
                        {
                            Log.Warning($"[OCPP] [{chargePointId}] Message exceeded 2MB limit. Closing connection.");
                            await socket.CloseAsync(WebSocketCloseStatus.MessageTooBig, "Message too big", CancellationToken.None);
                            return;
                        }
                    } while (!result.EndOfMessage);

                    if (result.MessageType == WebSocketMessageType.Close)
                    {
                        await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "Closing", CancellationToken.None);
                        break;
                    }

                    if (result.MessageType == WebSocketMessageType.Text)
                    {
                        string message = Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length);
                        ProcessOcppMessage(chargePointId, message);
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Warning($"[OCPP] Connection error on '{chargePointId}': {ex.Message}");
            }
            finally
            {
                // Atomically remove only if this handler still owns the active socket.
                // A separate check + TryRemove(key) would race with a reconnecting charger
                // and could remove the newer connection's socket, leaving it orphaned.
                bool stillOwner = _activeSockets.TryRemove(new KeyValuePair<string, WebSocket>(chargePointId, socket));
                if (stillOwner)
                {
                    UpdateTelemetryValue(chargePointId, "status", "Offline");

                    // Purge any transactions still open for this charge point. A charger that
                    // disconnects mid-charge (crash, network loss) may never send StopTransaction,
                    // and transaction ids are monotonically increasing, so without this the
                    // _activeTransactions dictionary would accumulate orphaned entries forever.
                    foreach (var kvp in _activeTransactions)
                    {
                        if (string.Equals(kvp.Value.ChargePointId, chargePointId, StringComparison.OrdinalIgnoreCase))
                            _activeTransactions.TryRemove(kvp.Key, out _);
                    }
                    _chargePointTransactionIds.TryRemove(chargePointId, out _);
                    _chargePointConnectorIds.TryRemove(chargePointId, out _);
                    _sendLocks.TryRemove(chargePointId, out _);
                    _callChains.TryRemove(chargePointId, out _);
                    _configuredGenerations.TryRemove(chargePointId, out _);
                    _configLocks.TryRemove(chargePointId, out _);
                    _chargingProfileLocks.TryRemove(chargePointId, out _);

                    PublishServerTelemetry();

                    Log.Info($"[OCPP] Charger '{chargePointId}' disconnected.");
                }
                else
                {
                    Log.Info($"[OCPP] Charger '{chargePointId}' connection closed, but a newer connection is active. Skipping cleanup.");
                }
            }
        }

        private void UpdateTelemetryValue(string chargePointId, string key, object value)
        {
            var dict = _liveTelemetry.GetOrAdd(chargePointId, _ => new Dictionary<string, object>());
            lock (dict)
            {
                dict[key] = value;
            }

            OnTelemetryUpdated?.Invoke(chargePointId, key, value);
        }

        // Processes OCPP 1.6-J messages
        private void ProcessOcppMessage(string chargePointId, string rawMessage)
        {
            try
            {
                Log.Debug($"[OCPP] [{chargePointId}] <<< {rawMessage}");
                using var doc = JsonDocument.Parse(rawMessage);
                var root = doc.RootElement;
                if (root.ValueKind != JsonValueKind.Array || root.GetArrayLength() < 3)
                {
                    Log.Warning($"[OCPP] [{chargePointId}] Invalid message format: {rawMessage}");
                    return;
                }

                int messageType = root[0].GetInt32();
                string messageId = root[1].GetString() ?? "";

                // MessageType 2 = CALL
                if (messageType == 2)
                {
                    string action = root[2].GetString() ?? "";
                    // Clone: the JsonDocument is disposed when this method returns, but the
                    // handler runs on a background task.
                    var payload = root[3].Clone();

                    // Handlers must not run inline: some of them (MeterValues, StopTransaction)
                    // send Smart Charging calls and wait for the CALLRESULT, which can only be
                    // read by this receive loop. Awaiting here would deadlock until the
                    // CallResultTimeout expires. Chaining keeps per-charger ordering.
                    _callChains.AddOrUpdate(
                        chargePointId,
                        _ => RunCallHandlerAsync(chargePointId, messageId, action, payload),
                        (_, previous) => previous.ContinueWith(
                            _ => RunCallHandlerAsync(chargePointId, messageId, action, payload),
                            CancellationToken.None,
                            TaskContinuationOptions.None,
                            TaskScheduler.Default).Unwrap());
                }
                // MessageType 3 = CALLRESULT
                else if (messageType == 3)
                {
                    string payloadStr = root.GetArrayLength() > 2 ? root[2].ToString() : "";
                    Log.Info($"[OCPP] [{chargePointId}] Received CallResult for message {messageId}: {payloadStr}");
                    if (_pendingCallResults.TryRemove(messageId, out var pendingResult))
                    {
                        pendingResult.TrySetResult(IsCallResultAccepted(root));
                    }
                }
                // MessageType 4 = CALLERROR
                else if (messageType == 4)
                {
                    string errorCode = root.GetArrayLength() > 2 ? root[2].GetString() ?? "" : "";
                    string errorDesc = root.GetArrayLength() > 3 ? root[3].GetString() ?? "" : "";
                    Log.Warning($"[OCPP] [{chargePointId}] Received CallError for message {messageId}: {errorCode} - {errorDesc}");
                    if (_pendingCallResults.TryRemove(messageId, out var pendingError))
                    {
                        pendingError.TrySetResult(false);
                    }
                }
            }
            catch (Exception ex)
            {
                Log.Error($"[OCPP] [{chargePointId}] Error parsing message: {ex.Message}");
            }
        }

        /// <summary>
        /// Runs a CALL handler off the receive loop and swallows handler faults so one bad
        /// message cannot break the per-charge-point chain.
        /// </summary>
        private async Task RunCallHandlerAsync(string chargePointId, string messageId, string action, JsonElement payload)
        {
            try
            {
                await HandleOcppCallAsync(chargePointId, messageId, action, payload);
            }
            catch (Exception ex)
            {
                Log.Error($"[OCPP] [{chargePointId}] Failed to handle '{action}': {ex.Message}");
            }
        }

        /// <summary>
        /// Interprets a CALLRESULT payload. Smart Charging calls answer with a
        /// <c>status</c> field that may be <c>Rejected</c> even though the CALL itself
        /// succeeded, so a bare "response received" is not enough.
        /// </summary>
        public static bool IsCallResultAccepted(JsonElement root)
        {
            if (root.GetArrayLength() < 3 || root[2].ValueKind != JsonValueKind.Object)
                return true;

            if (!root[2].TryGetProperty("status", out var statusProp) &&
                !root[2].TryGetProperty("Status", out statusProp))
                return true;

            string? status = statusProp.ValueKind == JsonValueKind.String ? statusProp.GetString() : null;
            if (string.IsNullOrEmpty(status))
                return true;

            return status.Equals("Accepted", StringComparison.OrdinalIgnoreCase);
        }

        public async Task HandleOcppCallAsync(string chargePointId, string messageId, string action, JsonElement payload)
        {
            Log.Info($"[OCPP] [{chargePointId}] Action: {action}");

            object? responsePayload = null;

            switch (action)
            {
                case "BootNotification":
                    string vendor = payload.TryGetProperty("chargePointVendor", out var v) ? v.GetString() ?? "" : "";
                    string model = payload.TryGetProperty("chargePointModel", out var m) ? m.GetString() ?? "" : "";
                    string fw = payload.TryGetProperty("firmwareVersion", out var f) ? f.GetString() ?? "" : "";
                    Log.Info($"[OCPP] [{chargePointId}] BootNotification: Vendor='{vendor}', Model='{model}', Firmware='{fw}'");
                    UpdateTelemetryValue(chargePointId, "status", "Available");
                    responsePayload = new
                    {
                        status = "Accepted",
                        currentTime = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"),
                        interval = 60
                    };
                    _ = Task.Run(async () =>
                    {
                        await Task.Delay(500);
                        await ConfigureChargerTelemetryAsync(chargePointId);
                    });
                    break;

                case "Heartbeat":
                    responsePayload = new
                    {
                        currentTime = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")
                    };
                    break;

                case "StatusNotification":
                    int statusConnectorId = 1;
                    if (payload.TryGetProperty("connectorId", out var scProp) || payload.TryGetProperty("ConnectorId", out scProp))
                    {
                        if (scProp.ValueKind == JsonValueKind.Number) statusConnectorId = scProp.GetInt32();
                        else if (int.TryParse(scProp.GetString(), out int scid)) statusConnectorId = scid;
                    }

                    string status = "Available";
                    if (payload.TryGetProperty("status", out var stProp) || payload.TryGetProperty("Status", out stProp))
                    {
                        status = stProp.GetString() ?? "Available";
                    }

                    string errorCode = "";
                    if (payload.TryGetProperty("errorCode", out var errProp) || payload.TryGetProperty("ErrorCode", out errProp))
                    {
                        errorCode = errProp.GetString() ?? "";
                    }

                    Log.Info($"[OCPP] [{chargePointId}] StatusNotification: connector={statusConnectorId}, status='{status}'" +
                             (string.IsNullOrEmpty(errorCode) || errorCode.Equals("NoError", StringComparison.OrdinalIgnoreCase)
                                 ? ""
                                 : $", errorCode='{errorCode}'"));

                    // Connector 0 reports the overall charge point availability, which stays
                    // "Available" even while connector 1 is Preparing/Charging/SuspendedEVSE.
                    // Never let connector 0 overwrite an active connector status.
                    if (statusConnectorId != 0)
                    {
                        UpdateTelemetryValue(chargePointId, "status", status);
                        if (status.Equals("Available", StringComparison.OrdinalIgnoreCase) ||
                            status.Equals("Faulted", StringComparison.OrdinalIgnoreCase) ||
                            status.Equals("Unavailable", StringComparison.OrdinalIgnoreCase) ||
                            status.Equals("SuspendedEV", StringComparison.OrdinalIgnoreCase) ||
                            status.Equals("SuspendedEVSE", StringComparison.OrdinalIgnoreCase))
                        {
                            UpdateTelemetryValue(chargePointId, "power", 0.0);
                            UpdateTelemetryValue(chargePointId, "current", 0.0);
                        }

                        // If the charger reports an active/suspended session after a server restart
                        // and we don't yet know its transactionId, request MeterValues to recover it.
                        if ((status.Equals("Charging", StringComparison.OrdinalIgnoreCase) ||
                             status.Equals("SuspendedEVSE", StringComparison.OrdinalIgnoreCase) ||
                             status.Equals("SuspendedEV", StringComparison.OrdinalIgnoreCase)) &&
                            !_chargePointTransactionIds.ContainsKey(chargePointId))
                        {
                            int recoveryConnector = statusConnectorId;
                            _ = Task.Run(async () =>
                            {
                                await Task.Delay(500);
                                await TriggerMessageAsync(chargePointId, "MeterValues", recoveryConnector);
                            });
                        }
                    }
                    responsePayload = new { };
                    break;

                case "Authorize":
                    string idTag = payload.GetProperty("idTag").GetString() ?? "";
                    bool isAuthorized = _billingStore == null || _billingStore.IsRfidValid(idTag);
                    Log.Info($"[OCPP] [{chargePointId}] Authorize tag '{idTag}': {(isAuthorized ? "Accepted" : "Blocked")}");
                    responsePayload = new
                    {
                        idTagInfo = new
                        {
                            status = isAuthorized ? "Accepted" : "Blocked",
                            expiryDate = DateTime.UtcNow.AddDays(365).ToString("yyyy-MM-ddTHH:mm:ssZ")
                        }
                    };
                    break;

                case "StartTransaction":
                    int connectorId = 1;
                    if (payload.TryGetProperty("connectorId", out var cProp) || payload.TryGetProperty("ConnectorId", out cProp))
                    {
                        if (cProp.ValueKind == JsonValueKind.Number) connectorId = cProp.GetInt32();
                        else if (int.TryParse(cProp.GetString(), out int cid)) connectorId = cid;
                    }

                    string startIdTag = "Guest";
                    if (payload.TryGetProperty("idTag", out var idProp) || payload.TryGetProperty("IdTag", out idProp))
                    {
                        startIdTag = idProp.GetString() ?? "Guest";
                    }

                    double startMeter = 0.0;
                    if (payload.TryGetProperty("meterStart", out var msProp) || payload.TryGetProperty("MeterStart", out msProp))
                    {
                        if (msProp.ValueKind == JsonValueKind.Number) startMeter = msProp.GetDouble();
                        else if (double.TryParse(msProp.GetString(), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double sm))
                            startMeter = sm;
                    }

                    int transId = Interlocked.Increment(ref _transactionIdCounter);
                    _activeTransactions[transId] = new ActiveTransactionInfo(chargePointId, connectorId, startIdTag, startMeter, DateTime.UtcNow);
                    _chargePointTransactionIds[chargePointId] = transId;
                    _chargePointConnectorIds[chargePointId] = connectorId;

                    Log.Info($"[OCPP] [{chargePointId}] StartTransaction {transId} on connector {connectorId} by '{startIdTag}' (meterStart: {startMeter} Wh)");
                    SaveBillingOcppMessage(transId, chargePointId, connectorId, "StartTransaction", messageId, payload);
                    UpdateTelemetryValue(chargePointId, "status", "Charging");
                    UpdateTelemetryValue(chargePointId, "active_user", startIdTag);
                    UpdateTelemetryValue(chargePointId, "energy_import", Math.Round(startMeter / 1000.0, 3));
                    PublishServerTelemetry();

                    _ = Task.Run(async () =>
                    {
                        await ConfigureChargerTelemetryAsync(chargePointId);
                        await Task.Delay(1000);
                        await TriggerMessageAsync(chargePointId, "MeterValues", connectorId);
                    });

                    responsePayload = new
                    {
                        transactionId = transId,
                        idTagInfo = new
                        {
                            status = "Accepted"
                        }
                    };
                    break;

                case "StopTransaction":
                    double stopMeter = 0.0;
                    if (payload.TryGetProperty("meterStop", out var stpProp) || payload.TryGetProperty("MeterStop", out stpProp))
                    {
                        if (stpProp.ValueKind == JsonValueKind.Number) stopMeter = stpProp.GetDouble();
                        else if (double.TryParse(stpProp.GetString(), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double sm))
                            stopMeter = sm;
                    }

                    int stopTransId = 0;
                    if (payload.TryGetProperty("transactionId", out var tidProp) || payload.TryGetProperty("TransactionId", out tidProp))
                    {
                        if (tidProp.ValueKind == JsonValueKind.Number) stopTransId = tidProp.GetInt32();
                        else if (int.TryParse(tidProp.GetString(), out int tid)) stopTransId = tid;
                    }

                    string stopReason = "";
                    if (payload.TryGetProperty("reason", out var reasonProp) || payload.TryGetProperty("Reason", out reasonProp))
                    {
                        stopReason = reasonProp.GetString() ?? "";
                    }

                    int stopConnectorId = _chargePointConnectorIds.TryGetValue(chargePointId, out var knownConnId) ? knownConnId : 1;
                    bool hasTxData = payload.TryGetProperty("transactionData", out var txData) || payload.TryGetProperty("TransactionData", out txData);
                    var (stopSignedData, stopHasSig) = ExtractSignedData(payload);

                    Log.Info($"[OCPP] [{chargePointId}] StopTransaction {stopTransId}: meterStop={stopMeter} Wh" +
                             (string.IsNullOrEmpty(stopReason) ? "" : $", reason='{stopReason}'") +
                             $", transactionData={hasTxData}, signedData={stopHasSig}");

                    SaveBillingOcppMessage(
                        stopTransId > 0 ? stopTransId : null,
                        chargePointId,
                        stopConnectorId,
                        "StopTransaction",
                        messageId,
                        payload,
                        stopSignedData,
                        stopHasSig);

                    if (hasTxData)
                    {
                        // Respond first, then process: the transaction data path may send
                        // Smart Charging calls and wait for their CALLRESULT.
                        var txDataCopy = txData.Clone();
                        _ = Task.Run(async () =>
                        {
                            try { await ProcessMeterValuesAsync(chargePointId, txDataCopy); }
                            catch (Exception ex) { Log.Error($"[OCPP] [{chargePointId}] Failed to process StopTransaction data: {ex.Message}"); }
                        });
                    }

                    string stopIdTag = "Guest";
                    if (_activeTransactions.TryRemove(stopTransId, out var info))
                    {
                        stopIdTag = info.IdTag;
                        double consumedKwh = Math.Round((stopMeter - info.StartMeterValue) / 1000.0, 3);
                        if (consumedKwh < 0) consumedKwh = 0;

                        // Save transaction to DB
                        if (_billingStore != null)
                        {
                            _billingStore.RecordTransaction(stopTransId, info.ChargePointId, info.ConnectorId, info.IdTag, consumedKwh);
                        }
                        Log.Info($"[OCPP] [{chargePointId}] Transaction {stopTransId} completed. Consumed: {consumedKwh} kWh by {info.IdTag}");
                    }
                    else if (stopTransId > 0)
                    {
                        Log.Warning($"[OCPP] [{chargePointId}] StopTransaction {stopTransId} had no matching active StartTransaction in memory (meterStop={stopMeter} Wh); raw message saved for billing audit.");
                    }
                    _chargePointTransactionIds.TryRemove(chargePointId, out _);
                    _chargePointConnectorIds.TryRemove(chargePointId, out _);

                    UpdateTelemetryValue(chargePointId, "status", "Available");
                    UpdateTelemetryValue(chargePointId, "active_user", "None");
                    UpdateTelemetryValue(chargePointId, "power", 0.0);
                    UpdateTelemetryValue(chargePointId, "current", 0.0);
                    if (stopMeter > 0)
                    {
                        UpdateTelemetryValue(chargePointId, "energy_import", Math.Round(stopMeter / 1000.0, 3));
                    }
                    PublishServerTelemetry();

                    responsePayload = new
                    {
                        idTagInfo = new
                        {
                            status = "Accepted"
                        }
                    };
                    break;

                case "MeterValues":
                    await ProcessMeterValuesAsync(chargePointId, payload, messageId);
                    responsePayload = new { };
                    break;

                case "SecurityEventNotification":
                    // OCPP 1.6 security extension: informational only, no data to act on.
                    string securityType = payload.TryGetProperty("type", out var secType) ? secType.GetString() ?? "" : "";
                    string securityTech = payload.TryGetProperty("techInfo", out var secTech) ? secTech.GetString() ?? "" : "";
                    Log.Info($"[OCPP] [{chargePointId}] SecurityEventNotification: type='{securityType}'" +
                             (string.IsNullOrEmpty(securityTech) ? "" : $", techInfo='{securityTech}'"));
                    responsePayload = new { };
                    break;

                case "DataTransfer":
                    // Vendor-specific payloads (some chargers send Eichrecht/OCMF signed receipts via DataTransfer).
                    string dataVendorId = payload.TryGetProperty("vendorId", out var vendorProp) ? vendorProp.GetString() ?? "" : "";
                    string dataMessageId = payload.TryGetProperty("messageId", out var msgIdProp) ? msgIdProp.GetString() ?? "" : "";
                    var (dtSignedData, dtHasSig) = ExtractSignedData(payload);
                    int? dtTxId = _chargePointTransactionIds.TryGetValue(chargePointId, out var activeDtTx) && activeDtTx > 0
                        ? activeDtTx
                        : null;
                    int dtConnector = _chargePointConnectorIds.TryGetValue(chargePointId, out var activeDtConn) ? activeDtConn : 1;
                    SaveBillingOcppMessage(dtTxId, chargePointId, dtConnector, "DataTransfer", messageId, payload, dtSignedData, dtHasSig);
                    Log.Info($"[OCPP] [{chargePointId}] DataTransfer from vendor '{dataVendorId}'" +
                             (string.IsNullOrEmpty(dataMessageId) ? "" : $" (messageId='{dataMessageId}')") +
                             (dtHasSig ? " [SignedData captured]" : "") + " acknowledged.");
                    responsePayload = new { status = "Accepted" };
                    break;

                default:
                    Log.Warning($"[OCPP] [{chargePointId}] Unhandled action: {action}");
                    responsePayload = new { };
                    break;
            }

            if (responsePayload != null)
            {
                // Send response: [3, messageId, payload]
                string responseStr = $"[3,\"{messageId}\",{JsonSerializer.Serialize(responsePayload)}]";
                await SendMessageAsync(chargePointId, responseStr);
            }
        }

        public void ProcessMeterValues(string chargePointId, JsonElement payload)
            => ProcessMeterValuesAsync(chargePointId, payload).GetAwaiter().GetResult();

        public async Task ProcessMeterValuesAsync(string chargePointId, JsonElement payload, string? messageId = null)
        {
            try
            {
                int? meterTransactionId = null;
                int meterConnectorId = 1;
                if (payload.ValueKind == JsonValueKind.Object)
                {
                    if (payload.TryGetProperty("transactionId", out var transactionProp) ||
                        payload.TryGetProperty("TransactionId", out transactionProp))
                    {
                        if (transactionProp.ValueKind == JsonValueKind.Number)
                            meterTransactionId = transactionProp.GetInt32();
                        else if (int.TryParse(transactionProp.GetString(), out var parsedTransactionId))
                            meterTransactionId = parsedTransactionId;
                    }

                    if (payload.TryGetProperty("connectorId", out var connectorProp) ||
                        payload.TryGetProperty("ConnectorId", out connectorProp))
                    {
                        if (connectorProp.ValueKind == JsonValueKind.Number)
                            meterConnectorId = connectorProp.GetInt32();
                        else if (int.TryParse(connectorProp.GetString(), out var parsedConnectorId))
                            meterConnectorId = parsedConnectorId;
                    }
                }

                // OCPP 1.6 transaction IDs are positive integers. Chargers often send
                // transactionId=0 on connector-level MeterValues (e.g. in response to
                // TriggerMessage) and must never overwrite or trigger recovery for an active session.
                if (meterTransactionId is int recoveredTransactionId &&
                    recoveredTransactionId > 0 &&
                    (!_chargePointTransactionIds.TryGetValue(chargePointId, out var knownTransactionId) ||
                     knownTransactionId != recoveredTransactionId))
                {
                    if (knownTransactionId > 0)
                        _activeTransactions.TryRemove(knownTransactionId, out _);

                    _activeTransactions.TryAdd(recoveredTransactionId, new ActiveTransactionInfo(
                        chargePointId, meterConnectorId, "Recovered", 0.0, DateTime.UtcNow));
                    _chargePointTransactionIds[chargePointId] = recoveredTransactionId;
                    _chargePointConnectorIds[chargePointId] = meterConnectorId;
                    Log.Info($"[OCPP] [{chargePointId}] Recovered active transaction {recoveredTransactionId} from MeterValues.");

                    var telemetry = GetTelemetry(chargePointId);
                    if (telemetry.TryGetValue("force_power", out var forcePowerObj) &&
                        forcePowerObj is double forcePowerKw && forcePowerKw >= 0.0)
                    {
                        var (amps, phases) = ResolveForcePower(forcePowerKw);
                        await SetChargingLimitAsync(
                            chargePointId, meterConnectorId, amps, phases, forcePowerKw);
                    }
                }

                // Persist MeterValues containing SignedData / OCMF digital signatures for billing audit.
                var (mvSignedData, mvHasSig) = ExtractSignedData(payload);
                if (mvHasSig)
                {
                    int? signedTxId = (meterTransactionId is int mt && mt > 0)
                        ? mt
                        : (_chargePointTransactionIds.TryGetValue(chargePointId, out var activeMvTx) && activeMvTx > 0 ? activeMvTx : null);
                    Log.Info($"[OCPP] [{chargePointId}] Captured SignedData in MeterValues (connector={meterConnectorId}, txId={signedTxId?.ToString() ?? "none"}).");
                    SaveBillingOcppMessage(signedTxId, chargePointId, meterConnectorId, "MeterValues", messageId, payload, mvSignedData, true);
                }

                // 1. Locate the array of meter values
                JsonElement meterValuesArray = default;
                if (payload.ValueKind == JsonValueKind.Array)
                {
                    meterValuesArray = payload;
                }
                else if (payload.ValueKind == JsonValueKind.Object)
                {
                    if (!payload.TryGetProperty("meterValue", out meterValuesArray) &&
                        !payload.TryGetProperty("MeterValue", out meterValuesArray) &&
                        !payload.TryGetProperty("transactionData", out meterValuesArray) &&
                        !payload.TryGetProperty("TransactionData", out meterValuesArray))
                    {
                        foreach (var prop in payload.EnumerateObject())
                        {
                            if (string.Equals(prop.Name, "meterValue", StringComparison.OrdinalIgnoreCase) ||
                                string.Equals(prop.Name, "transactionData", StringComparison.OrdinalIgnoreCase))
                            {
                                meterValuesArray = prop.Value;
                                break;
                            }
                        }
                    }
                }

                if (meterValuesArray.ValueKind != JsonValueKind.Array)
                {
                    Log.Debug($"[OCPP] [{chargePointId}] No meterValue array found in payload.");
                    return;
                }

                double? explicitTotalPowerKw = null;
                var phasePowersKw = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
                double? explicitTotalEnergyKwh = null;
                var phaseCurrents = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
                double? maxCurrent = null;
                var phaseVoltages = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
                double? maxVoltage = null;
                var activePhases = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                foreach (var valueItem in meterValuesArray.EnumerateArray())
                {
                    JsonElement sampledValueArray = default;
                    if (valueItem.ValueKind == JsonValueKind.Object)
                    {
                        if (!valueItem.TryGetProperty("sampledValue", out sampledValueArray) &&
                            !valueItem.TryGetProperty("SampledValue", out sampledValueArray))
                        {
                            foreach (var prop in valueItem.EnumerateObject())
                            {
                                if (string.Equals(prop.Name, "sampledValue", StringComparison.OrdinalIgnoreCase))
                                {
                                    sampledValueArray = prop.Value;
                                    break;
                                }
                            }
                        }
                    }

                    if (sampledValueArray.ValueKind != JsonValueKind.Array)
                        continue;

                    foreach (var sample in sampledValueArray.EnumerateArray())
                    {
                        if (sample.ValueKind != JsonValueKind.Object)
                            continue;

                        // Value extraction (handles string and number)
                        string valStr = "0";
                        if (sample.TryGetProperty("value", out var vProp) || sample.TryGetProperty("Value", out vProp))
                        {
                            valStr = vProp.ValueKind switch
                            {
                                JsonValueKind.String => vProp.GetString() ?? "0",
                                JsonValueKind.Number => vProp.GetRawText(),
                                _ => vProp.ToString()
                            };
                        }

                        // If comma-separated (e.g. "0.000,0.000"), take first token
                        if (valStr.Contains(','))
                        {
                            if (valStr.Contains('.') || valStr.IndexOf(',') != valStr.LastIndexOf(','))
                            {
                                valStr = valStr.Split(',')[0].Trim();
                            }
                            else
                            {
                                // German decimal comma: "230,30" -> "230.30"
                                valStr = valStr.Replace(',', '.').Trim();
                            }
                        }

                        if (!double.TryParse(valStr, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double val))
                        {
                            continue;
                        }

                        // Measurand extraction (case-insensitive)
                        string measurand = "Energy.Active.Import.Register";
                        if (sample.TryGetProperty("measurand", out var mProp) || sample.TryGetProperty("Measurand", out mProp))
                        {
                            measurand = mProp.GetString() ?? measurand;
                        }

                        // Unit extraction
                        string unit = "";
                        if (sample.TryGetProperty("unit", out var uProp) || sample.TryGetProperty("Unit", out uProp))
                        {
                            unit = uProp.GetString() ?? "";
                        }

                        // Phase extraction
                        string? phase = null;
                        if (sample.TryGetProperty("phase", out var pProp) || sample.TryGetProperty("Phase", out pProp))
                        {
                            phase = pProp.GetString()?.Trim();
                        }

                        if (measurand.Equals("Power.Active.Import", StringComparison.OrdinalIgnoreCase) ||
                            measurand.Equals("Power.Active.Import.Register", StringComparison.OrdinalIgnoreCase))
                        {
                            double powerKw = unit.Equals("kW", StringComparison.OrdinalIgnoreCase) ? val : val / 1000.0;
                            if (string.IsNullOrEmpty(phase))
                            {
                                explicitTotalPowerKw = powerKw;
                            }
                            else
                            {
                                phasePowersKw[phase] = powerKw;
                            }
                        }
                        else if (measurand.Equals("Energy.Active.Import.Register", StringComparison.OrdinalIgnoreCase) ||
                                 measurand.Equals("Energy.Active.Import", StringComparison.OrdinalIgnoreCase))
                        {
                            double energyKwh = unit.Equals("kWh", StringComparison.OrdinalIgnoreCase) ? val : val / 1000.0;
                            if (string.IsNullOrEmpty(phase) || !explicitTotalEnergyKwh.HasValue)
                            {
                                explicitTotalEnergyKwh = energyKwh;
                            }
                        }
                        else if (measurand.Equals("Current.Import", StringComparison.OrdinalIgnoreCase) ||
                                 measurand.Equals("Current.Offered", StringComparison.OrdinalIgnoreCase))
                        {
                            // Current in Amps
                            double curAmps = unit.Equals("mA", StringComparison.OrdinalIgnoreCase) ? val / 1000.0 : val;
                            maxCurrent = maxCurrent.HasValue ? Math.Max(maxCurrent.Value, curAmps) : curAmps;

                            if (!string.IsNullOrEmpty(phase))
                            {
                                phaseCurrents[phase] = curAmps;
                                if (curAmps > 0.2 && (phase.StartsWith("L", StringComparison.OrdinalIgnoreCase) ||
                                                      phase.Contains("1") || phase.Contains("2") || phase.Contains("3")))
                                {
                                    activePhases.Add(phase);
                                }
                            }
                        }
                        else if (measurand.Equals("Voltage", StringComparison.OrdinalIgnoreCase))
                        {
                            maxVoltage = maxVoltage.HasValue ? Math.Max(maxVoltage.Value, val) : val;
                            if (!string.IsNullOrEmpty(phase))
                            {
                                phaseVoltages[phase] = val;
                            }
                        }
                    }
                }

                // Calculate total power
                double? resolvedPowerKw = null;
                if (phasePowersKw.Count > 0)
                {
                    resolvedPowerKw = phasePowersKw.Values.Sum();
                }
                else if (phaseCurrents.Count > 0 && phaseVoltages.Count >= phaseCurrents.Count &&
                         maxCurrent.HasValue && maxCurrent.Value > 0)
                {
                    double defaultV = (maxVoltage.HasValue && maxVoltage.Value > 50.0) ? maxVoltage.Value : 230.0;
                    double totalW = 0.0;
                    foreach (var (ph, cur) in phaseCurrents)
                    {
                        double v = phaseVoltages.GetValueOrDefault(ph, defaultV);
                        totalW += cur * v;
                    }
                    resolvedPowerKw = totalW / 1000.0;
                }
                else if (explicitTotalPowerKw.HasValue)
                {
                    resolvedPowerKw = explicitTotalPowerKw.Value;
                }
                else if (maxCurrent.HasValue && maxCurrent.Value > 0)
                {
                    int phCount = activePhases.Count > 0 ? activePhases.Count : 1;
                    double defaultV = (maxVoltage.HasValue && maxVoltage.Value > 50.0) ? maxVoltage.Value : 230.0;
                    resolvedPowerKw = (maxCurrent.Value * defaultV * phCount) / 1000.0;
                }

                // Commit telemetry updates
                if (resolvedPowerKw.HasValue)
                {
                    UpdateTelemetryValue(chargePointId, "power", Math.Round(resolvedPowerKw.Value, 3));
                }

                if (explicitTotalEnergyKwh.HasValue)
                {
                    UpdateTelemetryValue(chargePointId, "energy_import", Math.Round(explicitTotalEnergyKwh.Value, 3));
                }

                if (maxCurrent.HasValue)
                {
                    UpdateTelemetryValue(chargePointId, "current", Math.Round(maxCurrent.Value, 2));
                }

                if (maxVoltage.HasValue)
                {
                    UpdateTelemetryValue(chargePointId, "voltage", Math.Round(maxVoltage.Value, 1));
                }

                if (activePhases.Count > 0)
                {
                    UpdateTelemetryValue(chargePointId, "charging_phases", (double)Math.Min(activePhases.Count, MaxPhases));
                }

                // If actively drawing power, ensure status is "Charging"
                if ((resolvedPowerKw.HasValue && resolvedPowerKw.Value > 0.1) || (maxCurrent.HasValue && maxCurrent.Value > 0.5))
                {
                    var curTelemetry = GetTelemetry(chargePointId);
                    string curStatus = curTelemetry.GetValueOrDefault("status", "")?.ToString() ?? "";
                    if (!curStatus.Equals("Charging", StringComparison.OrdinalIgnoreCase))
                    {
                        UpdateTelemetryValue(chargePointId, "status", "Charging");
                    }
                }

                Log.Debug($"[OCPP] [{chargePointId}] MeterValues parsed: connector={meterConnectorId}, txId={meterTransactionId?.ToString() ?? "none"}, " +
                          $"power={(resolvedPowerKw.HasValue ? $"{resolvedPowerKw.Value:F3} kW" : "n/a")}, " +
                          $"energy={(explicitTotalEnergyKwh.HasValue ? $"{explicitTotalEnergyKwh.Value:F3} kWh" : "n/a")}, " +
                          $"maxI={(maxCurrent.HasValue ? $"{maxCurrent.Value:F2} A" : "n/a")}, " +
                          $"maxV={(maxVoltage.HasValue ? $"{maxVoltage.Value:F1} V" : "n/a")}, activePhases={activePhases.Count}");

                PublishServerTelemetry();
            }
            catch (Exception ex)
            {
                Log.Error($"[OCPP] [{chargePointId}] Failed to process meter values: {ex.Message}");
            }
        }

        public async Task<bool> SendMessageAsync(string chargePointId, string message)
        {
            if (!_activeSockets.TryGetValue(chargePointId, out var socket) || socket.State != WebSocketState.Open)
                return false;

            // Sends now come from the receive loop (CALL responses) and from background
            // CALL handlers (Smart Charging), so they must be serialized per socket.
            var sendLock = _sendLocks.GetOrAdd(chargePointId, _ => new SemaphoreSlim(1, 1));
            await sendLock.WaitAsync();
            try
            {
                if (socket.State != WebSocketState.Open)
                    return false;

                Log.Debug($"[OCPP] [{chargePointId}] >>> {message}");
                var bytes = Encoding.UTF8.GetBytes(message);
                using var sendCts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                await socket.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, sendCts.Token);
                return true;
            }
            catch (Exception ex)
            {
                Log.Warning($"[OCPP] [{chargePointId}] Failed to send message: {ex.Message}");
                return false;
            }
            finally
            {
                sendLock.Release();
            }
        }

        /// <summary>
        /// Resolves the maximum per-phase charge current (in Amperes) for the given
        /// charge point. Falls back to the fixed <see cref="DefaultMaxCurrentAmps"/>
        /// (16A) when no other value is available.
        /// </summary>
        public double GetMaxCurrentAmps(string chargePointId) => DefaultMaxCurrentAmps;

        /// <summary>
        /// Resolves a requested force_power (kW) into per-phase charge current (A) and phase count (1 or 3):
        ///  - Negative (< 0): Unrestricted mode (16A, 3 phases = 11.04 kW).
        ///  - Sub-minimum (< 1.38 kW or <= 0): Charging paused/shut off (0A, 1 phase).
        ///  - 1.38 kW .. 4.14 kW: 1-phase charging (6A to 16A @ 230V).
        ///  - >= 4.14 kW: 3-phase charging (6A to 16A @ 3x230V).
        /// </summary>
        public static (double Amps, int Phases) ResolveForcePower(double valueKw, int? preferredPhases = null)
        {
            if (valueKw < 0.0)
            {
                // Unrestricted mode
                return (DefaultMaxCurrentAmps, MaxPhases);
            }

            const double minPower1p = 1.38; // 1 * 230V * 6A = 1380 W
            const double minPower3p = 4.14; // 3 * 230V * 6A = 4140 W

            if (valueKw < minPower1p)
            {
                // Sub-minimum: cannot charge even at 6A 1-phase -> shut off / pause
                return (0.0, 1);
            }

            if (preferredPhases.HasValue && preferredPhases.Value == 1)
            {
                // Explicit 1-phase requested
                double rawAmps = valueKw / 0.23;
                if (Math.Abs(rawAmps - DefaultMaxCurrentAmps) < 0.2) rawAmps = DefaultMaxCurrentAmps;
                double amps = Math.Clamp(Math.Round(rawAmps, 1), MinCurrentAmps, DefaultMaxCurrentAmps);
                return (amps, 1);
            }

            if (preferredPhases.HasValue && preferredPhases.Value == 3)
            {
                if (valueKw >= minPower3p)
                {
                    double rawAmps = valueKw / 0.69;
                    if (Math.Abs(rawAmps - DefaultMaxCurrentAmps) < 0.2) rawAmps = DefaultMaxCurrentAmps;
                    double amps = Math.Clamp(Math.Round(rawAmps, 1), MinCurrentAmps, DefaultMaxCurrentAmps);
                    return (amps, 3);
                }
                // If power is below 3-phase minimum (4.14 kW), drop to 1-phase to maintain >= 6A
                double fallbackAmps = valueKw / 0.23;
                if (Math.Abs(fallbackAmps - DefaultMaxCurrentAmps) < 0.2) fallbackAmps = DefaultMaxCurrentAmps;
                double clampedFallback = Math.Clamp(Math.Round(fallbackAmps, 1), MinCurrentAmps, DefaultMaxCurrentAmps);
                return (clampedFallback, 1);
            }

            // Automatic phase selection based on power
            if (valueKw >= minPower3p)
            {
                double rawAmps = valueKw / 0.69;
                if (Math.Abs(rawAmps - DefaultMaxCurrentAmps) < 0.2) rawAmps = DefaultMaxCurrentAmps;
                double amps = Math.Clamp(Math.Round(rawAmps, 1), MinCurrentAmps, DefaultMaxCurrentAmps);
                return (amps, 3);
            }
            else
            {
                double rawAmps = valueKw / 0.23;
                if (Math.Abs(rawAmps - DefaultMaxCurrentAmps) < 0.2) rawAmps = DefaultMaxCurrentAmps;
                double amps = Math.Clamp(Math.Round(rawAmps, 1), MinCurrentAmps, DefaultMaxCurrentAmps);
                return (amps, 1);
            }
        }

        // Dynamic charging curtailment (Smart Charging)
        public async Task<bool> SetChargingLimitAsync(
            string chargePointId,
            int connectorId,
            double maxCurrentAmps,
            int? numPhases = null,
            double? explicitForcePowerKw = null)
        {
            var profileLock = _chargingProfileLocks.GetOrAdd(chargePointId, _ => new SemaphoreSlim(1, 1));
            await profileLock.WaitAsync();
            try
            {
                if (numPhases.HasValue)
                {
                    UpdateTelemetryValue(chargePointId, "charging_phases", (double)numPhases.Value);
                }
                else
                {
                    var dict = GetTelemetry(chargePointId);
                    if (dict.TryGetValue("charging_phases", out var phVal) && phVal is double ph)
                    {
                        numPhases = (int)ph;
                    }
                }

                int phases = maxCurrentAmps <= 0.0 ? 1 : (numPhases ?? MaxPhases);
                double forcePowerKw = explicitForcePowerKw ?? (maxCurrentAmps <= 0.0
                    ? 0.0
                    : Math.Round(maxCurrentAmps * 230.0 * phases / 1000.0, 2));

                Log.Info($"[OCPP] [{chargePointId}] Setting charge limit to {maxCurrentAmps}A ({forcePowerKw:F1} kW), Phases: {phases}");

                UpdateTelemetryValue(chargePointId, "charging_phases", (double)phases);
                UpdateTelemetryValue(chargePointId, "force_power", forcePowerKw);
                UpdateTelemetryValue(chargePointId, TelemetryKeys.ForcePowerKw, forcePowerKw);

                int? activeTxId = null;
                if (_chargePointTransactionIds.TryGetValue(chargePointId, out var mappedTransactionId) &&
                    mappedTransactionId > 0)
                {
                    activeTxId = mappedTransactionId;
                    if (connectorId == 0 && _chargePointConnectorIds.TryGetValue(chargePointId, out var mappedConnectorId))
                    {
                        connectorId = mappedConnectorId;
                    }
                }

                int targetConnector = connectorId > 0 ? connectorId : 1;

                // OCPP 1.6 replaces any existing profile with the same chargingProfileId /
                // stackLevel / purpose atomically on SetChargingProfile, so we do not send
                // redundant ClearChargingProfile calls before overwriting the same slots.
                // If the charger times out or disconnects on any call, abort immediately
                // rather than stacking multiple 10-second timeouts.

                // 1. Send ChargePointMaxProfile on connectorId: 0 (takes effect immediately across the hardware)
                var maxResult = await SendChargingProfileMessageAsync(
                    chargePointId,
                    connectorId: 0,
                    profileId: 1,
                    stackLevel: 0,
                    purpose: "ChargePointMaxProfile",
                    kind: "Absolute",
                    limitAmps: maxCurrentAmps,
                    phases: phases);
                if (maxResult is ChargingProfileCallOutcome.TimedOut or ChargingProfileCallOutcome.Disconnected)
                    return false;

                // 2. Send TxDefaultProfile on connectorId (serves as default for upcoming transactions)
                var defaultResult = await SendChargingProfileMessageAsync(
                    chargePointId,
                    connectorId: targetConnector,
                    profileId: 2,
                    stackLevel: 0,
                    purpose: "TxDefaultProfile",
                    kind: "Absolute",
                    limitAmps: maxCurrentAmps,
                    phases: phases);
                if (defaultResult is ChargingProfileCallOutcome.TimedOut or ChargingProfileCallOutcome.Disconnected)
                    return false;

                // 3. If a transaction is actively ongoing, send TxProfile (required by OCPP 1.6 for live sessions)
                // Use stackLevel 1 (not 10) so chargers with low ChargeProfileMaxStackLevel (e.g. 1..3) apply it.
                var txResult = ChargingProfileCallOutcome.Accepted;
                if (activeTxId.HasValue)
                {
                    txResult = await SendChargingProfileMessageAsync(
                        chargePointId,
                        connectorId: targetConnector,
                        profileId: 3,
                        stackLevel: 1,
                        purpose: "TxProfile",
                        kind: "Relative",
                        limitAmps: maxCurrentAmps,
                        phases: phases,
                        transactionId: activeTxId.Value);
                }

                return maxResult == ChargingProfileCallOutcome.Accepted &&
                       defaultResult == ChargingProfileCallOutcome.Accepted &&
                       txResult == ChargingProfileCallOutcome.Accepted;
            }
            finally
            {
                profileLock.Release();
            }
        }

        private enum ChargingProfileCallOutcome
        {
            Accepted,
            Rejected,
            TimedOut,
            Disconnected
        }

        /// <summary>
        /// Builds an OCPP 1.6-J <c>SetChargingProfile</c> payload object.
        /// Includes <c>numberPhases</c> so 1-phase limits (e.g. 16A 1ph = 3.68 kW) are not
        /// interpreted as 3-phase (11 kW), and includes <c>startSchedule</c> on <c>Absolute</c>
        /// profiles as expected by strict OCPP 1.6 charge points.
        /// </summary>
        public static object BuildChargingProfilePayload(
            int connectorId,
            int profileId,
            int stackLevel,
            string purpose,
            string kind,
            double limitAmps,
            int phases,
            int? transactionId = null,
            DateTime? nowUtc = null)
        {
            var period = new[]
            {
                new
                {
                    startPeriod = 0,
                    limit = Math.Round(limitAmps, 1),
                    numberPhases = Math.Clamp(phases, 1, MaxPhases)
                }
            };

            // Backdate Absolute startSchedule slightly so minor clock skew on the charger
            // (e.g. charger clock 1-2 s behind server UTC) never puts startSchedule in the future.
            object schedule = string.Equals(kind, "Absolute", StringComparison.OrdinalIgnoreCase)
                ? new
                {
                    startSchedule = (nowUtc ?? DateTime.UtcNow).AddMinutes(-5).ToString("yyyy-MM-ddTHH:mm:ssZ"),
                    chargingRateUnit = "A",
                    chargingSchedulePeriod = period
                }
                : new
                {
                    chargingRateUnit = "A",
                    chargingSchedulePeriod = period
                };

            if (transactionId.HasValue)
            {
                return new
                {
                    connectorId = connectorId,
                    csChargingProfiles = new
                    {
                        chargingProfileId = profileId,
                        stackLevel = stackLevel,
                        chargingProfilePurpose = purpose,
                        chargingProfileKind = kind,
                        transactionId = transactionId.Value,
                        chargingSchedule = schedule
                    }
                };
            }

            return new
            {
                connectorId = connectorId,
                csChargingProfiles = new
                {
                    chargingProfileId = profileId,
                    stackLevel = stackLevel,
                    chargingProfilePurpose = purpose,
                    chargingProfileKind = kind,
                    chargingSchedule = schedule
                }
            };
        }

        /// <summary>
        /// Sends ClearChargingProfile. When <paramref name="purpose"/> is given the request is
        /// scoped to that profile purpose and stack level, so chargers do not clear unrelated
        /// profiles (or reject the request as too broad).
        /// </summary>
        public async Task<bool> ClearChargingProfileAsync(
            string chargePointId,
            int connectorId = 0,
            string? purpose = null,
            int? stackLevel = null)
        {
            string messageId = Guid.NewGuid().ToString("N")[..8];
            var payload = new Dictionary<string, object> { ["connectorId"] = connectorId };
            if (purpose != null) payload["chargingProfilePurpose"] = purpose;
            if (stackLevel.HasValue) payload["stackLevel"] = stackLevel.Value;
            string ocppMsg = $"[2,\"{messageId}\",\"ClearChargingProfile\",{JsonSerializer.Serialize(payload)}]";
            Log.Debug($"[OCPP] [{chargePointId}] Sending ClearChargingProfile on connector {connectorId}" +
                      (purpose != null ? $" (purpose={purpose}, stackLevel={stackLevel})" : ""));
            var pendingResult = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            _pendingCallResults[messageId] = pendingResult;

            if (!await SendMessageAsync(chargePointId, ocppMsg))
            {
                _pendingCallResults.TryRemove(messageId, out _);
                return false;
            }

            try
            {
                return await pendingResult.Task.WaitAsync(CallResultTimeout);
            }
            catch (TimeoutException)
            {
                _pendingCallResults.TryRemove(messageId, out _);
                Log.Warning($"[OCPP] [{chargePointId}] Timed out waiting for ClearChargingProfile response.");
                return false;
            }
        }

        private async Task<ChargingProfileCallOutcome> SendChargingProfileMessageAsync(
            string chargePointId,
            int connectorId,
            int profileId,
            int stackLevel,
            string purpose,
            string kind,
            double limitAmps,
            int phases,
            int? transactionId = null)
        {
            string messageId = Guid.NewGuid().ToString("N")[..8];
            object profile = BuildChargingProfilePayload(
                connectorId,
                profileId,
                stackLevel,
                purpose,
                kind,
                limitAmps,
                phases,
                transactionId);

            string ocppMsg = $"[2,\"{messageId}\",\"SetChargingProfile\",{JsonSerializer.Serialize(profile)}]";
            Log.Debug($"[OCPP] [{chargePointId}] Sending SetChargingProfile ({purpose}): {limitAmps}A, {phases}ph on connector {connectorId}" + (transactionId.HasValue ? $", txId={transactionId.Value}" : ""));

            var pendingResult = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
            _pendingCallResults[messageId] = pendingResult;

            if (!await SendMessageAsync(chargePointId, ocppMsg))
            {
                _pendingCallResults.TryRemove(messageId, out _);
                Log.Warning($"[OCPP] [{chargePointId}] SetChargingProfile ({purpose}) not sent: charge point is not connected.");
                return ChargingProfileCallOutcome.Disconnected;
            }

            try
            {
                bool accepted = await pendingResult.Task.WaitAsync(CallResultTimeout);
                if (!accepted)
                {
                    Log.Warning($"[OCPP] [{chargePointId}] SetChargingProfile ({purpose}) was rejected by the charge point.");
                    return ChargingProfileCallOutcome.Rejected;
                }
                return ChargingProfileCallOutcome.Accepted;
            }
            catch (TimeoutException)
            {
                _pendingCallResults.TryRemove(messageId, out _);
                Log.Warning($"[OCPP] [{chargePointId}] Timed out waiting for SetChargingProfile ({purpose}) response.");
                return ChargingProfileCallOutcome.TimedOut;
            }
        }

        public async Task<bool> RemoteStartTransactionAsync(string chargePointId, int connectorId, string idTag)
        {
            string messageId = Guid.NewGuid().ToString("N")[..8];
            var payload = new
            {
                connectorId = connectorId,
                idTag = idTag
            };
            string ocppMsg = $"[2,\"{messageId}\",\"RemoteStartTransaction\",{JsonSerializer.Serialize(payload)}]";
            return await SendMessageAsync(chargePointId, ocppMsg);
        }

        public async Task<bool> RemoteStopTransactionAsync(string chargePointId, int transactionId)
        {
            string messageId = Guid.NewGuid().ToString("N")[..8];
            var payload = new
            {
                transactionId = transactionId
            };
            string ocppMsg = $"[2,\"{messageId}\",\"RemoteStopTransaction\",{JsonSerializer.Serialize(payload)}]";
            return await SendMessageAsync(chargePointId, ocppMsg);
        }

        public async Task<bool> ChangeConfigurationAsync(string chargePointId, string key, string value)
        {
            string messageId = Guid.NewGuid().ToString("N")[..8];
            var payload = new { key = key, value = value };
            string ocppMsg = $"[2,\"{messageId}\",\"ChangeConfiguration\",{JsonSerializer.Serialize(payload)}]";
            Log.Debug($"[OCPP] [{chargePointId}] Sending ChangeConfiguration: {key}={value}");
            return await SendMessageAsync(chargePointId, ocppMsg);
        }

        public async Task<bool> GetConfigurationAsync(string chargePointId, string[] keys)
        {
            string messageId = Guid.NewGuid().ToString("N")[..8];
            var payload = new { key = keys };
            string ocppMsg = $"[2,\"{messageId}\",\"GetConfiguration\",{JsonSerializer.Serialize(payload)}]";
            Log.Debug($"[OCPP] [{chargePointId}] Sending GetConfiguration: {string.Join(",", keys)}");
            return await SendMessageAsync(chargePointId, ocppMsg);
        }

        public async Task<bool> TriggerMessageAsync(string chargePointId, string requestedMessage, int connectorId = 1)
        {
            string messageId = Guid.NewGuid().ToString("N")[..8];
            var payload = new { requestedMessage = requestedMessage, connectorId = connectorId };
            string ocppMsg = $"[2,\"{messageId}\",\"TriggerMessage\",{JsonSerializer.Serialize(payload)}]";
            Log.Debug($"[OCPP] [{chargePointId}] Sending TriggerMessage: {requestedMessage} on connector {connectorId}");
            return await SendMessageAsync(chargePointId, ocppMsg);
        }

        public async Task ConfigureChargerTelemetryAsync(string chargePointId)
        {
            // Both the connect hook and the BootNotification handler request configuration.
            // Apply it once per connection generation so a reconnect does not send the whole
            // ChangeConfiguration batch twice.
            var configLock = _configLocks.GetOrAdd(chargePointId, _ => new SemaphoreSlim(1, 1));
            await configLock.WaitAsync();
            try
            {
                int generation = _connectionGenerations.GetOrAdd(chargePointId, 1);
                if (_configuredGenerations.TryGetValue(chargePointId, out int configured) && configured == generation)
                {
                    Log.Debug($"[OCPP] [{chargePointId}] Telemetry already configured for this connection.");
                    return;
                }

                Log.Info($"[OCPP] [{chargePointId}] Configuring meter value sample interval and sampled measurands...");
                // 1. Set sample interval to 10s (standard for responsive monitoring)
                await ChangeConfigurationAsync(chargePointId, "MeterValueSampleInterval", "10");
                // 2. Request essential measurands for real-time telemetry
                await ChangeConfigurationAsync(chargePointId, "MeterValuesSampledData", "Energy.Active.Import.Register,Power.Active.Import,Current.Import,Voltage");
                // 3. Ensure stop transaction message also carries these measurands
                await ChangeConfigurationAsync(chargePointId, "StopTxnSampledData", "Energy.Active.Import.Register,Power.Active.Import,Current.Import,Voltage");
                // 4. Clock-aligned measurands
                await ChangeConfigurationAsync(chargePointId, "MeterValuesAlignedData", "Energy.Active.Import.Register,Power.Active.Import,Current.Import,Voltage");
                // 5. Query smart-charging capabilities for diagnostics (logged in CallResult)
                await GetConfigurationAsync(chargePointId, new[]
                {
                    "ChargeProfileMaxStackLevel",
                    "ChargingScheduleAllowedChargingRateUnit",
                    "ChargingScheduleMaxPeriods"
                });

                _configuredGenerations[chargePointId] = generation;
            }
            catch (Exception ex)
            {
                Log.Warning($"[OCPP] [{chargePointId}] Error configuring telemetry: {ex.Message}");
            }
            finally
            {
                configLock.Release();
            }
        }

        public Dictionary<string, object> GetServerTelemetry()
        {
            double totalPower = 0.0;
            double totalEnergy = 0.0;

            foreach (var kvp in _liveTelemetry)
            {
                var dict = kvp.Value;
                lock (dict)
                {
                    if (dict.TryGetValue("power", out var p) && p is double pd)
                        totalPower += pd;
                    if (dict.TryGetValue("energy_import", out var e) && e is double ed)
                        totalEnergy += ed;
                }
            }

            int activeSessions = _activeTransactions.Count;
            return new Dictionary<string, object>
            {
                [TelemetryKeys.PowerKw] = Math.Round(totalPower, 3),
                [TelemetryKeys.EnergyImportKwh] = Math.Round(totalEnergy, 3),
                [TelemetryKeys.ActiveSessions] = activeSessions
            };
        }

        public void PublishServerTelemetry()
        {
            var telemetry = GetServerTelemetry();
            foreach (var kvp in telemetry)
            {
                OnServerTelemetryUpdated?.Invoke(kvp.Key, kvp.Value);
            }
        }

        private void CheckWatchdog(object? state)
        {
            try
            {
                // Periodic trigger for active charging sessions: request live MeterValues
                foreach (var cpId in _activeSockets.Keys)
                {
                    var telem = GetTelemetry(cpId);
                    string currentStatus = telem.GetValueOrDefault("status", "")?.ToString() ?? "";
                    bool hasActiveSession = _activeTransactions.Values.Any(t => string.Equals(t.ChargePointId, cpId, StringComparison.OrdinalIgnoreCase));
                    if (hasActiveSession || currentStatus.Equals("Charging", StringComparison.OrdinalIgnoreCase))
                    {
                        _ = TriggerMessageAsync(cpId, "MeterValues");
                    }
                }
            }
            catch (Exception ex)
            {
                // An exception escaping a Timer callback would terminate the process.
                Log.Warning($"[OCPP] Watchdog iteration failed: {ex.Message}");
            }
        }

        private void SaveBillingOcppMessage(
            int? transactionId,
            string chargePointId,
            int connectorId,
            string action,
            string? messageId,
            JsonElement payload,
            string? signedData = null,
            bool hasSignature = false)
        {
            if (_billingStore == null) return;
            try
            {
                string rawPayload = payload.GetRawText();
                _billingStore.RecordOcppBillingMessage(
                    transactionId,
                    chargePointId,
                    connectorId,
                    action,
                    messageId,
                    rawPayload,
                    signedData,
                    hasSignature);
            }
            catch (Exception ex)
            {
                Log.Warning($"[OCPP] [{chargePointId}] Failed to persist billing message '{action}': {ex.Message}");
            }
        }

        /// <summary>
        /// Extracts signed meter values (OCPP 1.6 <c>format: "SignedData"</c>, OCMF payloads,
        /// or DataTransfer signature payloads) from an OCPP JSON payload.
        /// </summary>
        public static (string? SignedData, bool HasSignature) ExtractSignedData(JsonElement payload)
        {
            var signedEntries = new List<string>();
            CollectSignedData(payload, signedEntries);
            if (signedEntries.Count == 0)
                return (null, false);
            return (string.Join("\n\n", signedEntries), true);
        }

        private static void CollectSignedData(JsonElement element, List<string> results)
        {
            if (element.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in element.EnumerateArray())
                    CollectSignedData(item, results);
                return;
            }

            if (element.ValueKind != JsonValueKind.Object)
                return;

            // OCPP 1.6 SampledValue: { "format": "SignedData", "value": "OCMF|..." }
            bool isSignedFormat = false;
            if ((element.TryGetProperty("format", out var fmtProp) || element.TryGetProperty("Format", out fmtProp)) &&
                fmtProp.ValueKind == JsonValueKind.String &&
                string.Equals(fmtProp.GetString(), "SignedData", StringComparison.OrdinalIgnoreCase))
            {
                isSignedFormat = true;
            }

            if (isSignedFormat &&
                (element.TryGetProperty("value", out var valProp) || element.TryGetProperty("Value", out valProp)) &&
                valProp.ValueKind == JsonValueKind.String)
            {
                var v = valProp.GetString();
                if (!string.IsNullOrWhiteSpace(v))
                {
                    results.Add(v);
                    return;
                }
            }

            // DataTransfer or arbitrary string property containing OCMF / signed receipt data
            foreach (var prop in element.EnumerateObject())
            {
                if (prop.Value.ValueKind == JsonValueKind.String)
                {
                    var str = prop.Value.GetString();
                    if (!string.IsNullOrWhiteSpace(str) &&
                        (str.StartsWith("OCMF|", StringComparison.OrdinalIgnoreCase) ||
                         str.Contains("\"SD\"", StringComparison.Ordinal) && str.Contains("\"SA\"", StringComparison.Ordinal)))
                    {
                        results.Add(str);
                    }
                }
                else if (prop.Value.ValueKind == JsonValueKind.Object || prop.Value.ValueKind == JsonValueKind.Array)
                {
                    CollectSignedData(prop.Value, results);
                }
            }
        }

        // ── Test helpers ─────────────────────────────────────────────────────

        public void RegisterTransactionForTest(int transId, ActiveTransactionInfo info)
        {
            _activeTransactions[transId] = info;
            _chargePointTransactionIds[info.ChargePointId] = transId;
            _chargePointConnectorIds[info.ChargePointId] = info.ConnectorId;
        }

        public void ClearTransactionsForTest()
        {
            _activeTransactions.Clear();
            _chargePointTransactionIds.Clear();
            _chargePointConnectorIds.Clear();
            _liveTelemetry.Clear();
        }

        public void SetLiveTelemetryForTest(string chargePointId, string key, object value)
        {
            UpdateTelemetryValue(chargePointId, key, value);
        }
    }

    public record ActiveTransactionInfo(
        string ChargePointId,
        int ConnectorId,
        string IdTag,
        double StartMeterValue,
        DateTime StartedAtUtc = default)
    {
        public DateTime StartedAtUtc { get; init; } = StartedAtUtc == default ? DateTime.UtcNow : StartedAtUtc;
    }

    public record SessionAllocation(
        string ChargePointId,
        int ConnectorId,
        double Amps,
        int Phases,
        double TargetPowerKw);
}
