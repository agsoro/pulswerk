// Config.cs – JSON model, mirrors pulswerk.json
using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace Pulswerk.Core
{
    public record AppConfig(
        [property: JsonPropertyName("influxdb")] InfluxConfig? InfluxDb,
        [property: JsonPropertyName("database")] DatabaseConfig? Database,
        [property: JsonPropertyName("polling")] PollingConfig? Polling,
        [property: JsonPropertyName("connections")] List<ConnectionConfig> Connections,
        [property: JsonPropertyName("devices")] List<DeviceConfig> Devices,
        [property: JsonPropertyName("server")] ServerConfig? Server,
        [property: JsonPropertyName("modules")] ModulesConfig? Modules = null,
        [property: JsonPropertyName("latitude")] double? Latitude = null,
        [property: JsonPropertyName("longitude")] double? Longitude = null,
        [property: JsonPropertyName("controls")] List<ControlRuleConfig>? Controls = null,
        [property: JsonPropertyName("mobilithek")] MobilithekConfig? Mobilithek = null
    );

    // ── Mobilithek / AFIR reporting ──────────────────────────────────────────
    //
    //  Configuration for the AFIR charging-point reporting client
    //  (src/Pulswerk.Afir). The module is disabled by default: nothing is
    //  sent anywhere unless "enabled" is explicitly set to true together
    //  with publication IDs and a client certificate.

    /// <summary>
    /// Root configuration block for reporting charging-station data
    /// (statische + dynamische Daten) to the German Mobilithek NAP per AFIR.
    /// </summary>
    public record MobilithekConfig(
        /// <summary>Master switch. The reporting module is completely inert when false (default).</summary>
        [property: JsonPropertyName("enabled")] bool Enabled = false,

        /// <summary>Base URL of the publication endpoint. Defaults to the production broker.</summary>
        [property: JsonPropertyName("baseUrl")] string BaseUrl = "https://mobilithek.info:8443/mobilithek/api/v1.0/publication",

        /// <summary>Publication id of the static (snapshot) data offering. Required when enabled.</summary>
        [property: JsonPropertyName("staticPublicationId")] string? StaticPublicationId = null,

        /// <summary>Publication id of the dynamic (full-package) data offering. Required when enabled.</summary>
        [property: JsonPropertyName("dynamicPublicationId")] string? DynamicPublicationId = null,

        /// <summary>
        /// Wire syntax of the DATEX II payload at the offering: "json" or "xml".
        /// Format DATEX II v3 is fixed; the syntax per offering is still an open
        /// point (O1) and therefore configurable. The Content-Type header follows
        /// this value (FA-4.4).
        /// </summary>
        [property: JsonPropertyName("syntax")] string Syntax = "json",

        /// <summary>Optional explicit Content-Type override; when set it wins over the syntax-derived value.</summary>
        [property: JsonPropertyName("contentType")] string? ContentType = null,

        /// <summary>HTTP timeout per send attempt, in seconds.</summary>
        [property: JsonPropertyName("timeoutSeconds")] int TimeoutSeconds = 30,

        /// <summary>Retry policy for network errors and 5xx answers (FA-5.1).</summary>
        [property: JsonPropertyName("retry")] MobilithekRetryConfig? Retry = null,

        /// <summary>Client certificate used for mutual TLS (FA-6.1/6.2).</summary>
        [property: JsonPropertyName("certificate")] MobilithekCertificateConfig? Certificate = null,

        /// <summary>Send cadence per data type (FA-4.1/4.2, deviation D4).</summary>
        [property: JsonPropertyName("schedule")] MobilithekScheduleConfig? Schedule = null,

        /// <summary>Alerting thresholds (FA-8).</summary>
        [property: JsonPropertyName("alerting")] MobilithekAlertingConfig? Alerting = null,

        /// <summary>Validation, archival and message-shape settings (FA-2.4, FA-3, FA-7).</summary>
        [property: JsonPropertyName("reporting")] MobilithekReportingConfig? Reporting = null
    );

    public record MobilithekRetryConfig(
        /// <summary>Maximum send attempts per package (first attempt counts as 1).</summary>
        [property: JsonPropertyName("maxAttempts")] int MaxAttempts = 5,

        /// <summary>Base delay for exponential backoff, in seconds.</summary>
        [property: JsonPropertyName("baseDelaySeconds")] double BaseDelaySeconds = 2.0,

        /// <summary>Upper bound for any single backoff delay, in seconds.</summary>
        [property: JsonPropertyName("maxDelaySeconds")] double MaxDelaySeconds = 3600
    );

    public record MobilithekCertificateConfig(
        /// <summary>
        /// Path to the client certificate file (PKCS#12 .p12/.pfx, or PEM with
        /// combined key+cert). The certificate itself must live outside the
        /// repository (FA-6.1); only the path is configured here.
        /// </summary>
        [property: JsonPropertyName("path")] string? Path = null,

        /// <summary>
        /// Name of an ENVIRONMENT VARIABLE holding the certificate password
        /// (FA-6.2 — the password is never stored in configuration files or
        /// logs). A null/blank password means "no password"; any other literal
        /// value is rejected by the config validator.
        /// </summary>
        [property: JsonPropertyName("passwordEnvVar")] string? PasswordEnvVar = null
    );

    public record MobilithekScheduleConfig(
        /// <summary>
        /// Static data must reach the NAP within this many hours after a change
        /// (D3, deadline; confirm against the original regulation text — O10).
        /// </summary>
        [property: JsonPropertyName("staticDeadlineHours")] double StaticDeadlineHours = 24,

        /// <summary>
        /// Interval for dynamic full packages (Version 1, conscious deviation
        /// D4 — the ≤60 s target is knowingly missed until delta support lands).
        /// </summary>
        [property: JsonPropertyName("dynamicFullPackageIntervalHours")] double DynamicFullPackageIntervalHours = 6,

        /// <summary>
        /// Target latency for dynamic data (NF-3, 95th percentile). Not
        /// achievable in Version 1; kept for measurement and the later
        /// delta-mode switch-over.
        /// </summary>
        [property: JsonPropertyName("dynamicMaxLatencySeconds")] int DynamicMaxLatencySeconds = 60
    );

    public record MobilithekAlertingConfig(
        /// <summary>
        /// Alarm when the last successful dynamic send is older than this.
        /// Must be ABOVE the send interval (FA-8.1, D4); the validator rejects
        /// values at or below the configured dynamic interval.
        /// </summary>
        [property: JsonPropertyName("staleDynamicHours")] double StaleDynamicHours = 8
    );

    public record MobilithekReportingConfig(
        /// <summary>
        /// Profile version identifier embedded in the DATEX II messages
        /// (NF-7). "01-00-00" per the Nationale Leitstelle (unverified — O6).
        /// </summary>
        [property: JsonPropertyName("profileVersion")] string ProfileVersion = "01-00-00",

        /// <summary>
        /// snapshot/delta marker in the MessageContainer. Version 1 sends
        /// full packages only; "snapshot" is used for dynamic full packages
        /// until the Leitstelle clarifies the value (O8).
        /// </summary>
        [property: JsonPropertyName("dynamicPackageMarker")] string DynamicPackageMarker = "snapshot",

        /// <summary>
        /// Days that sent messages and send logs are archived (FA-7.2,
        /// retention period is an open decision — kept configurable).
        /// </summary>
        [property: JsonPropertyName("archiveRetentionDays")] int ArchiveRetentionDays = 90,

        /// <summary>
        /// When true, charge points with missing AFIR mandatory attributes are
        /// dropped from the publication and reported as validation errors
        /// (FA-2.4/AK-5). When false they are sent with a warning instead.
        /// </summary>
        [property: JsonPropertyName("strictValidation")] bool StrictValidation = true,

        /// <summary>Directory (relative to the base directory) holding the outbox SQLite database.</summary>
        [property: JsonPropertyName("dataDir")] string? DataDir = null,

        /// <summary>
        /// Operator/company id ("Herausgeber") embedded as the DATEX II publisher.
        /// Placeholder value until the real registration id is known (A2).
        /// </summary>
        [property: JsonPropertyName("operatorId")] string OperatorId = "DE-PULSWERK-CPO"
    );

    /// <summary>Content type for a DATEX II v3 wire syntax (FA-4.4, open point O1).</summary>
    public static class DatexContentTypes
    {
        /// <summary>DATEX II v3 XML syntax.</summary>
        public const string Xml = "application/vnd-dateXII-Exchange-3.0.0-xml";

        /// <summary>DATEX II v3 JSON syntax.</summary>
        public const string Json = "application/vnd-dateXII-Exchange-3.0.0-json";

        /// <summary>
        /// Maps a syntax name ("xml"/"json", case-insensitive) to its content
        /// type. Unknown values fall back to JSON (the Version 1 default).
        /// </summary>
        public static string ForSyntax(string? syntax) =>
            string.Equals(syntax?.Trim(), "xml", StringComparison.OrdinalIgnoreCase) ? Xml : Json;
    }

    public record ControlRuleConfig(
        [property: JsonPropertyName("id")] string Id,
        [property: JsonPropertyName("when")] ControlConditionConfig? When,
        [property: JsonPropertyName("actions")] List<ControlActionConfig> Actions,
        [property: JsonPropertyName("intervalSeconds")] int IntervalSeconds = 60,
        [property: JsonPropertyName("onChangeOnly")] bool OnChangeOnly = false,
        [property: JsonPropertyName("sourceStaleSeconds")] int SourceStaleSeconds = 600,
        [property: JsonPropertyName("enabled")] bool Enabled = true
    );

    public record ControlConditionConfig(
        [property: JsonPropertyName("source")] string? Source = null,
        [property: JsonPropertyName("operator")] string? Operator = null,
        [property: JsonPropertyName("value")] object? Value = null,
        [property: JsonPropertyName("all")] List<ControlConditionConfig>? All = null,
        [property: JsonPropertyName("any")] List<ControlConditionConfig>? Any = null
    );

    public record ControlActionConfig(
        [property: JsonPropertyName("target")] string Target,
        [property: JsonPropertyName("value")] object? Value = null,
        [property: JsonPropertyName("valueSource")] string? ValueSource = null
    );

    public record TelemetryConfig(
        [property: JsonPropertyName("id")] string Id,
        [property: JsonPropertyName("name")] string Name,
        [property: JsonPropertyName("formula")] string Formula,
        [property: JsonPropertyName("units")] string? Units = null,
        [property: JsonPropertyName("path")] List<string>? Path = null
    );

    public record KnxPointConfig(
        [property: JsonPropertyName("key")] string Key,
        [property: JsonPropertyName("groupAddress")] string GroupAddress,
        [property: JsonPropertyName("dpt")] string Dpt,
        [property: JsonPropertyName("units")] string? Units = null,
        [property: JsonPropertyName("writable")] bool Writable = false,
        [property: JsonPropertyName("name")] string? Name = null,
        [property: JsonPropertyName("description")] string? Description = null
    );

    // ── InfluxDB ───────────────────────────────────────────────────────────────

    public record InfluxConfig(
        [property: JsonPropertyName("url")] string Url = "http://localhost:8086",
        [property: JsonPropertyName("token")] string Token = "connector-token",
        [property: JsonPropertyName("org")] string Org = "pulswerk",
        [property: JsonPropertyName("bucket")] string Bucket = "telemetries"
    );

    // ── Database / retention ──────────────────────────────────────────────────

    public record DatabaseConfig(
        /// <summary>Days of full-resolution data to keep in InfluxDB (default 730 = 2 years).</summary>
        [property: JsonPropertyName("retentionDays")] int RetentionDays = 730,
        /// <summary>After this many days, data is downsampled to 15-min intervals (default 700).</summary>
        [property: JsonPropertyName("compactionAfterDays")] int CompactionAfterDays = 700,
        /// <summary>Days to keep cleared alarms in SQLite before purging (default 30).</summary>
        [property: JsonPropertyName("alarmRetentionDays")] int AlarmRetentionDays = 30
    );

    public record PollingConfig(
        [property: JsonPropertyName("intervalSeconds")] int IntervalSeconds
    );

    // ── Connections ────────────────────────────────────────────────────────────

    public record ConnectionConfig(
        [property: JsonPropertyName("id")] string Id,
        [property: JsonPropertyName("type")] string Type,   // "modbus-tcp" | "bacnet-ip"

        /// <summary>Remote address (for Modbus Gateway). For BACnet, prefer address on device level.</summary>
        [property: JsonPropertyName("address")] string? Address = null,

        /// <summary>Remote port (for Modbus Gateway).</summary>
        [property: JsonPropertyName("port")] int? Port = null,

        /// <summary>Local bind address (for BACnet).</summary>
        [property: JsonPropertyName("localAddress")] string? LocalAddress = null,

        /// <summary>Local bind port (for BACnet).</summary>
        [property: JsonPropertyName("localPort")] int? LocalPort = null,

        /// <summary>Optional local BACnet Device ID for this connection (default 1234).</summary>
        [property: JsonPropertyName("localDeviceId")] uint? LocalDeviceId = null,

        /// <summary>Human-readable display name for this connection in the dashboard.</summary>
        [property: JsonPropertyName("name")] string? Name = null,

        /// <summary>Whether KNX IP Secure is enabled.</summary>
        [property: JsonPropertyName("knxSecureEnabled")] bool KnxSecureEnabled = false,

        /// <summary>
        /// The commissioning password / device authentication code (FDSK) printed on the
        /// KNX IP Secure device. This is the <b>only</b> credential required for secure mode:
        /// it is used both as the device authentication code and as the tunnel user password
        /// (management slot).
        /// <para>
        /// <b>Format:</b> the code is printed on the device label (or the sticker shipped with
        /// the bridge) as several groups of characters separated by hyphens, usually spread
        /// over a few lines, e.g.:
        /// <code>
        ///   ABCDE-ABCDE
        ///   ABCDE-ABCDE
        /// </code>
        /// The recommended form is a <b>single line keeping the hyphens</b> between every group,
        /// e.g. <c>"ABCDE-ABCDE-ABCDE-ABCDE"</c>. Note that a line break on the label stands in
        /// for a hyphen, so the two lines above mean <c>ABCDE-ABCDE-ABCDE-ABCDE</c> (four groups,
        /// three hyphens). Letter case must match exactly as printed. The driver normalises the
        /// value before use: leading/trailing whitespace is trimmed and any line breaks/spaces
        /// between groups are converted to a single hyphen, so you may also paste the code
        /// exactly as it appears on the multi-line label and it will still work. Do not omit the
        /// hyphens between groups (they are part of the code).
        /// </para>
        /// </summary>
        [property: JsonPropertyName("knxCommissioningPassword")] string? KnxCommissioningPassword = null,

        /// <summary>
        /// Maximum number of KNX tunnel handshakes that may run concurrently across
        /// the whole process. KNXnet/IP gateways accept only a limited number of
        /// simultaneous tunnel connections, and bursts of connect attempts can cause
        /// handshakes to time out, so this caps how many connections establish their
        /// tunnel at the same time. The limit is process-wide; when set on multiple
        /// connections the value from the first started KNX connection wins. Values
        /// &lt;= 0 are treated as 1. Defaults to 2 when not set.
        /// </summary>
        [property: JsonPropertyName("knxMaxConcurrentConnects")] int? KnxMaxConcurrentConnects = null,

        /// <summary>
        /// Maximum age, in seconds, for which a cached KNX group value is considered
        /// "live". Values that have not been refreshed (via an unsolicited bus write,
        /// a read response, or the periodic read sweep) within this window are treated
        /// as stale and are <b>not</b> emitted as telemetry, so the dashboard shows a
        /// gap rather than a silently outdated value. Values &lt;= 0 disable staleness
        /// checking (cached values are always returned). Defaults to 180 seconds
        /// (3× the 60s read-sweep interval) when not set.
        /// </summary>
        [property: JsonPropertyName("knxStaleSeconds")] int? KnxStaleSeconds = null,

        /// <summary>Username for HTTP / Digest authentication (e.g. for Smart Meter Gateways).</summary>
        [property: JsonPropertyName("username")] string? Username = null,

        /// <summary>Password for HTTP / Digest authentication (e.g. for Smart Meter Gateways).</summary>
        [property: JsonPropertyName("password")] string? Password = null,

        /// <summary>Whether to bypass SSL/TLS certificate validation (e.g. for self-signed SMGW certificates).</summary>
        [property: JsonPropertyName("ignoreSslErrors")] bool IgnoreSslErrors = true
    )
    {
        /// <summary>Effective device name — explicit or derived from Id.</summary>
        public string EffectiveName => Name
            ?? System.Globalization.CultureInfo.InvariantCulture.TextInfo
                     .ToTitleCase(Id.Replace('-', ' ').Replace('_', ' '));
    }

    // ── Devices ───────────────────────────────────────────────────────────────
    //
    //  deviceType:
    //    "janitza"  → JanitzaReader  (needs slaveId)
    //    "glueck"   → GlueckReader   (needs slaveId)
    //    "bacnet"   → BacnetReader   (needs bacnetDeviceId; all bacnet options are at device level)
    //    "deziko"   → BacnetReader   (Deziko BACnet; hierarchy on by default)

    public record DeviceConfig(
        [property: JsonPropertyName("id")] string Id,
        [property: JsonPropertyName("name")] string Name,
        [property: JsonPropertyName("deviceType")] string DeviceType,
        [property: JsonPropertyName("connectionId")] string? ConnectionId = null,

        /// <summary>Target address. For Modbus, this is the gateway; for BACnet, this is the device IP (optional fallback for Who-Is).</summary>
        [property: JsonPropertyName("address")] string? Address = null,

        /// <summary>Device identifier (Slave ID for Modbus, Device Instance for BACnet).</summary>
        [property: JsonPropertyName("deviceId")] uint? DeviceId = null,

        // Modbus manual hierarchy path
        [property: JsonPropertyName("path")] List<string>? Path = null,

        // BACnet / general config (all optional; code defaults apply when omitted)
        [property: JsonPropertyName("whoIsTimeoutMs")] int WhoIsTimeoutMs = 2000,
        [property: JsonPropertyName("filter")] BacnetFilterConfig? Filter = null,
        [property: JsonPropertyName("properties")] BacnetPropsConfig? Properties = null,
        [property: JsonPropertyName("discovery")] BacnetDiscoveryConfig? Discovery = null,
        [property: JsonPropertyName("cov")] BacnetCovConfig? Cov = null,

        /// <summary>
        /// Asset type label used for hierarchy provisioning.
        /// Setting this enables hierarchy for the device (no separate "enabled" flag needed).
        /// For Deziko devices this also triggers Structured View tree extraction.
        /// Example: "HVAC Node", "BACnet Node", "Meter".
        /// </summary>
        [property: JsonPropertyName("assetType")] string? AssetType = null,

        // Write-back (BACnet only – direct via dashboard or API)
        [property: JsonPropertyName("writeback")] bool Writeback = false,

        /// <summary>
        /// Per-device poll interval in seconds. Overrides the global polling.intervalSeconds.
        /// Controls how often non-COV / fallback-polled values are read from the device.
        /// Defaults: 3600s (1h) for BACnet to avoid overloading controllers, global interval for others.
        /// </summary>
        [property: JsonPropertyName("pollIntervalSeconds")] int? PollIntervalSeconds = null,

        /// <summary>
        /// Formula-based points for 'virtual' device types.
        /// </summary>
        [property: JsonPropertyName("telemetries")] List<TelemetryConfig>? Telemetries = null,

        /// <summary>
        /// Optional path to an ETS XML Group Address export file.
        /// If provided, metadata (name, description, DPT, hierarchy paths) is loaded dynamically.
        /// </summary>
        [property: JsonPropertyName("knxGroupAddressXml")] string? KnxGroupAddressXml = null,

        /// <summary>
        /// KNX group address datapoints mapped to telemetry keys.
        /// </summary>
        [property: JsonPropertyName("knxPoints")] List<KnxPointConfig>? KnxPoints = null,

        /// <summary>
        /// Meter identification string (e.g. "1 EFR 24 75081296" for German Smart Meter Gateway).
        /// </summary>
        [property: JsonPropertyName("meterId")] string? MeterId = null,

        /// <summary>
        /// Optional explicit list of telemetry keys to poll/expose for this device (e.g. ["energy_export"]).
        /// When omitted, the driver dynamically determines/exposes available points.
        /// </summary>
        [property: JsonPropertyName("telemetryKeys")] List<string>? TelemetryKeys = null
    )
    {
        private static readonly string[] _bacnetTypes = { "bacnet", "deziko" };

        public string AccessToken =>
            "device_" + Id.ToLowerInvariant()
                          .Replace(' ', '_')
                          .Replace('-', '_')
                          .Replace('/', '_')
                          .Replace('\\', '_');

        /// <summary>True when hierarchy provisioning is active (AssetType set).</summary>
        public bool HierarchyEnabled => AssetType != null;

        /// <summary>
        /// Returns the effective COV config. For BACnet/Deziko devices, COV is
        /// enabled by default (no need to specify it in the config file).
        /// </summary>
        public BacnetCovConfig? EffectiveCov =>
            Cov ?? (_bacnetTypes.Contains(DeviceType, StringComparer.OrdinalIgnoreCase)
                        ? new BacnetCovConfig()   // Enabled=true by default
                        : null);
    }

    // ── BACnet COV subscription config ────────────────────────────────────────

    /// <summary>
    /// Configures BACnet Change-of-Value subscriptions for a device.
    /// When <see cref="Enabled"/> is true the connector maintains a long-lived
    /// BACnet client and receives push notifications instead of polling data points.
    /// </summary>
    public record BacnetCovConfig(
        /// <summary>Activate COV for this device. False = unchanged polling behaviour.</summary>
        [property: JsonPropertyName("enabled")] bool Enabled = true,

        /// <summary>Subscription lifetime sent to the device in seconds (default 300).</summary>
        [property: JsonPropertyName("lifetimeSeconds")] uint LifetimeSeconds = 60,

        /// <summary>Minimum value change to trigger a notification (0 = any change).</summary>
        [property: JsonPropertyName("covIncrement")] float CovIncrement = 0f,

        /// <summary>True = device sends ConfirmedCOVNotification (requires ACK); false = unconfirmed.</summary>
        [property: JsonPropertyName("confirmedNotifications")] bool ConfirmedNotifications = false,

        /// <summary>
        /// How many attribute property reads to perform per minute across all objects.
        /// Attributes (PROP_UNITS, PROP_DESCRIPTION, …) are drip-polled continuously
        /// in a round-robin at this rate. Default: 5 reads/min.
        /// </summary>
        [property: JsonPropertyName("attributePollRatePerMinute")] int AttributePollRatePerMinute = 5
    );

    // ── Deziko hierarchy config (now unified as HierarchyConfig above) ─────────
    // Kept as alias for backward compatibility, but HierarchyConfig is preferred.

    /// <summary>
    /// Controls which BACnet objects are included after discovery.
    /// All fields are optional – omitting a field falls back to the built-in defaults.
    /// </summary>
    public record BacnetFilterConfig(
        /// <summary>
        /// Allowlist of BACnet object types to include. Each entry may be:
        ///   • Full enum name  – "OBJECT_ANALOG_INPUT"
        ///   • Short alias     – "AI", "AO", "AV", "BI", "BO", "BV", "MI", "MO", "MV"
        ///   • Numeric type ID – "0" … "1023"  (covers proprietary/vendor types ≥ 128)
        /// Null or empty → all object types are included.
        /// Default: AI, AO, AV, BI, BO, BV, MI, MV, OBJECT_MULTI_STATE_OUTPUT, 128.
        /// </summary>
        [property: JsonPropertyName("objectTypes")] List<string>? ObjectTypes = null,

        /// <summary>Inclusive instance number range filter. Default: 0–9999.</summary>
        [property: JsonPropertyName("instanceRange")] InstanceRange? InstanceRange = null,

        /// <summary>Regex applied to PROP_OBJECT_NAME (include). Default: "." (match all).</summary>
        [property: JsonPropertyName("namePattern")] string? NamePattern = null,

        /// <summary>
        /// Regex applied to PROP_OBJECT_NAME. Objects whose name matches are excluded.
        /// Applied after namePattern. Null = nothing excluded.
        /// </summary>
        [property: JsonPropertyName("excludeNamePattern")] string? ExcludeNamePattern = null,

        /// <summary>
        /// Regex applied to PROP_DESCRIPTION (include). Default: "" (no filter).
        /// </summary>
        [property: JsonPropertyName("descriptionPattern")] string? DescriptionPattern = null,

        /// <summary>Maximum number of objects to keep. 0 or null = unlimited.</summary>
        [property: JsonPropertyName("maxObjects")] int? MaxObjects = null
    )
    {
        // ── Built-in defaults (match Deziko common object types) ────────
        public static readonly List<string> DefaultObjectTypes = new()
            { "AI", "AO", "AV", "BI", "BO", "BV", "MI", "MO", "MV", "SV" };
        public static readonly InstanceRange DefaultInstanceRange = new(0, 9999);
        public const string DefaultNamePattern = ".";

        /// <summary>Default filter instance used when no "filter" block is present in config.</summary>
        public static readonly BacnetFilterConfig Default = new();

        public List<string> EffectiveObjectTypes => ObjectTypes?.Count > 0 ? ObjectTypes : DefaultObjectTypes;
        public InstanceRange EffectiveInstanceRange => InstanceRange ?? DefaultInstanceRange;
        public string EffectiveNamePattern => NamePattern ?? DefaultNamePattern;
    }

    public record InstanceRange(
        [property: JsonPropertyName("min")] uint Min,
        [property: JsonPropertyName("max")] uint Max
    );

    /// <summary>
    /// Which BACnet properties to read on every poll cycle and how to categorize them.
    /// Property names use BacnetPropertyIds enum names, e.g. "PROP_PRESENT_VALUE".
    /// Omitting either list falls back to built-in defaults.
    /// </summary>
    public record BacnetPropsConfig(
        /// <summary>Published as timeseries on every poll.</summary>
        [property: JsonPropertyName("telemetries")] List<string>? Telemetries = null,

        /// <summary>Published as attributes once on startup (and after rediscovery).</summary>
        [property: JsonPropertyName("attributes")] List<string>? Attributes = null
    )
    {
        public static readonly List<string> DefaultTelemetries = new() { "PROP_PRESENT_VALUE", "PROP_STATUS_FLAGS", "PROP_RELIABILITY" };
        public static readonly List<string> DefaultAttributes = new()
            { "PROP_OBJECT_NAME", "PROP_DESCRIPTION", "PROP_UNITS" };

        /// <summary>Default properties instance used when no "properties" block is present in config.</summary>
        public static readonly BacnetPropsConfig Default = new();

        public List<string> EffectiveTelemetries => Telemetries?.Count > 0 ? Telemetries : DefaultTelemetries;
        public List<string> EffectiveAttributes => Attributes?.Count > 0 ? Attributes : DefaultAttributes;
    }

    /// <summary>Controls how and when the full object list is (re-)fetched from the device.</summary>
    public record BacnetDiscoveryConfig(
        /// <summary>Run object discovery immediately on first poll.</summary>
        [property: JsonPropertyName("onStartup")] bool OnStartup = true,

        /// <summary>Re-discover after this many minutes (0 = never refresh).</summary>
        [property: JsonPropertyName("refreshIntervalMinutes")] int RefreshIntervalMinutes = 60,

        /// <summary>
        /// Delay in milliseconds between individual BACnet ReadProperty requests
        /// during full reads and discovery. Prevents overloading field controllers
        /// with large object counts. Default: 50 ms. Set to 0 to disable.
        /// </summary>
        [property: JsonPropertyName("readDelayMs")] int ReadDelayMs = 50
    )
    {
        public static readonly BacnetDiscoveryConfig Default = new();
    };

    // ── Modbus hierarchy config (superseded by DeviceConfig.AssetType) ─────────
    // Kept only for backward compatibility. New configs use "assetType" at device level.
    [Obsolete("Use DeviceConfig.AssetType instead.")]
    public record ModbusHierarchyConfig(
        [property: JsonPropertyName("enabled")] bool Enabled,
        [property: JsonPropertyName("assetType")] string? AssetType = null
    );

    // ── Monitoring Dashboard ──────────────────────────────────────────────────

    /// <summary>
    /// Configuration for the embedded read-only monitoring dashboard.
    /// When enabled, a Kestrel HTTP server serves a dashboard on the configured port.
    /// </summary>
    public record ServerConfig(
        [property: JsonPropertyName("port")] int Port = 5000,
        [property: JsonPropertyName("logBufferSize")] int LogBufferSize = 5000,
        [property: JsonPropertyName("language")] string Language = "en",

        /// <summary>
        /// Authentication settings (e.g. Authelia/Reverse Proxy headers).
        /// </summary>
        [property: JsonPropertyName("auth")] AuthConfig? Auth = null,

        /// <summary>
        /// Role-based access control for write operations.
        /// When null or disabled, all writes are permitted (backward compatible).
        /// </summary>
        [property: JsonPropertyName("rights")] RightsConfig? Rights = null
    );

    /// <summary>
    /// Configuration for header-based authentication (e.g. from Authelia via Nginx).
    /// </summary>
    public record AuthConfig(
        /// <summary>
        /// Enable header-based authentication. If false, Remote-* headers are ignored.
        /// </summary>
        [property: JsonPropertyName("enabled")] bool Enabled = false,

        /// <summary>
        /// List of trusted reverse-proxy IPs or CIDR ranges (e.g. "10.192.30.1", "172.16.0.0/12").
        /// Remote-User/Groups/Name/Email headers are ONLY trusted from these sources.
        /// When empty/null, auth headers are stripped from ALL requests (safe default).
        /// </summary>
        [property: JsonPropertyName("trustedProxies")] List<string>? TrustedProxies = null,

        /// <summary>
        /// Fallback username used when no user is authenticated via headers.
        /// Useful for local development or providing a "public" identity with specific groups.
        /// </summary>
        [property: JsonPropertyName("defaultUser")] string? DefaultUser = null,

        /// <summary>
        /// Fallback groups assigned to the defaultUser.
        /// </summary>
        [property: JsonPropertyName("defaultGroups")] List<string>? DefaultGroups = null
    );

    /// <summary>
    /// Controls which authenticated user groups may perform write operations.
    /// </summary>
    public record RightsConfig(
        /// <summary>Enable rights enforcement. When false, all writes are allowed.</summary>
        [property: JsonPropertyName("enabled")] bool Enabled = false,

        /// <summary>
        /// Groups that are allowed to edit data point values (write-back).
        /// Matched case-insensitively against the Authelia Remote-Groups header.
        /// </summary>
        [property: JsonPropertyName("allowAssetValueEdit")] List<string>? AllowAssetValueEdit = null,

        /// <summary>
        /// Groups that are allowed to acknowledge alarms.
        /// Falls back to AllowAssetValueEdit when null.
        /// </summary>
        [property: JsonPropertyName("allowAlarmAck")] List<string>? AllowAlarmAck = null,

        /// <summary>
        /// Groups that are allowed to edit dashboards (create, save, delete).
        /// Falls back to AllowAssetValueEdit when null.
        /// </summary>
        [property: JsonPropertyName("allowDashboardEdit")] List<string>? AllowDashboardEdit = null,

        /// <summary>
        /// Groups that are allowed to pin/unpin favorites.
        /// Falls back to AllowAssetValueEdit when null.
        /// </summary>
        [property: JsonPropertyName("allowFavoriteEdit")] List<string>? AllowFavoriteEdit = null,

        /// <summary>
        /// Groups that are allowed to view and edit system configuration.
        /// Defaults to ["admins"] if not specified.
        /// </summary>
        [property: JsonPropertyName("allowConfigEdit")] List<string>? AllowConfigEdit = null,

        /// <summary>Groups allowed to access EMS/Trajectory module.</summary>
        [property: JsonPropertyName("allowEms")] List<string>? AllowEms = null,

        /// <summary>Groups allowed to access Billing module.</summary>
        [property: JsonPropertyName("allowBilling")] List<string>? AllowBilling = null,

        /// <summary>Groups allowed to access Wallbox/OCPP module.</summary>
        [property: JsonPropertyName("allowWallbox")] List<string>? AllowWallbox = null,

        /// <summary>Groups allowed to access Historical Data CRUD module.</summary>
        [property: JsonPropertyName("allowHistoricalData")] List<string>? AllowHistoricalData = null,

        /// <summary>Groups allowed to access Alarms module.</summary>
        [property: JsonPropertyName("allowAlarms")] List<string>? AllowAlarms = null,

        /// <summary>Groups allowed to access Logs module.</summary>
        [property: JsonPropertyName("allowLogs")] List<string>? AllowLogs = null,

        /// <summary>Groups allowed to access Heartbeat module.</summary>
        [property: JsonPropertyName("allowHeartbeat")] List<string>? AllowHeartbeat = null,

        /// <summary>Groups allowed to access Dashboards module.</summary>
        [property: JsonPropertyName("allowDashboards")] List<string>? AllowDashboards = null,

        /// <summary>Groups allowed to access Assets module.</summary>
        [property: JsonPropertyName("allowAssets")] List<string>? AllowAssets = null,

        /// <summary>Groups allowed to access Telemetry module.</summary>
        [property: JsonPropertyName("allowTelemetry")] List<string>? AllowTelemetry = null,

        /// <summary>Groups allowed to access Connections module.</summary>
        [property: JsonPropertyName("allowConnections")] List<string>? AllowConnections = null
    );

    public record ModulesConfig(
        [property: JsonPropertyName("ems")] bool Ems = true,
        [property: JsonPropertyName("billing")] bool Billing = true,
        [property: JsonPropertyName("wallbox")] bool Wallbox = true,
        [property: JsonPropertyName("historicalData")] bool HistoricalData = true,
        [property: JsonPropertyName("alarms")] bool Alarms = true,
        [property: JsonPropertyName("logs")] bool Logs = true,
        [property: JsonPropertyName("heartbeat")] bool Heartbeat = true,
        [property: JsonPropertyName("dashboards")] bool Dashboards = true,
        [property: JsonPropertyName("assets")] bool Assets = true,
        [property: JsonPropertyName("telemetry")] bool Telemetry = true,
        [property: JsonPropertyName("connections")] bool Connections = true
    );
}
