using System;
using System.Collections.Generic;
using System.Linq;

namespace Pulswerk.Core
{
    /// <summary>
    /// Validates the AppConfig structure and logical consistency.
    /// Throws an exception if any critical validation rule is violated.
    /// </summary>
    public static class ConfigValidator
    {
        public static void Validate(AppConfig cfg)
        {
            if (cfg == null) throw new ArgumentNullException(nameof(cfg), "Configuration cannot be null.");

            var errors = new List<string>();

            // 1. Validate Connections
            if (cfg.Connections == null || cfg.Connections.Count == 0)
            {
                errors.Add("At least one connection must be defined.");
            }
            else
            {
                var connIds = new HashSet<string>();
                foreach (var conn in cfg.Connections)
                {
                    if (string.IsNullOrWhiteSpace(conn.Id))
                        errors.Add("Connection ID cannot be empty.");
                    else if (!connIds.Add(conn.Id))
                        errors.Add($"Duplicate connection ID found: '{conn.Id}'.");

                    if (conn.Type != "modbus-tcp" && conn.Type != "bacnet-ip" && conn.Type != "ocpp-ws" && conn.Type != "knx-ip" && conn.Type != "smgw-http" && conn.Type != "weather-http")
                        errors.Add($"Connection '{conn.Id}' has unsupported type '{conn.Type}'. Supported: 'modbus-tcp', 'bacnet-ip', 'ocpp-ws', 'knx-ip', 'smgw-http', 'weather-http'.");

                    if (conn.Type == "bacnet-ip")
                    {
                        if (conn.LocalPort == null)
                            errors.Add($"BACnet connection '{conn.Id}' is missing 'localPort'.");
                    }
                    else if (conn.Type == "modbus-tcp")
                    {
                        if (string.IsNullOrWhiteSpace(conn.Address) && !(cfg.Devices?.Any(d => d.ConnectionId == conn.Id && !string.IsNullOrWhiteSpace(d.Address)) ?? false))
                            errors.Add($"Modbus connection '{conn.Id}' has no address and no devices provide one.");
                    }
                    else if (conn.Type == "ocpp-ws")
                    {
                        if (conn.LocalPort == null)
                            errors.Add($"OCPP connection '{conn.Id}' is missing 'localPort'.");
                        if (string.IsNullOrWhiteSpace(conn.LocalAddress))
                            errors.Add($"OCPP connection '{conn.Id}' is missing 'localAddress' (path).");
                        else if (!conn.LocalAddress.StartsWith('/') || !conn.LocalAddress.EndsWith('/'))
                            errors.Add($"OCPP connection '{conn.Id}' has invalid 'localAddress' '{conn.LocalAddress}'. It must start and end with a '/' (e.g., '/plswk/ocpp/').");

                        if (cfg.Devices == null || !cfg.Devices.Any(d => d.DeviceType.Equals("ocpp-master", StringComparison.OrdinalIgnoreCase) && d.ConnectionId == conn.Id))
                            errors.Add($"OCPP connection '{conn.Id}' is missing a required 'ocpp-master' device (a device with deviceType 'ocpp-master' and connectionId '{conn.Id}').");
                    }
                    else if (conn.Type == "knx-ip")
                    {
                        // KNX is always tunnelling over TCP.
                        if (string.IsNullOrWhiteSpace(conn.Address))
                            errors.Add($"KNX connection '{conn.Id}' is missing 'address' (IP of the KNX IP Gateway).");

                        if (conn.KnxSecureEnabled && string.IsNullOrWhiteSpace(conn.KnxCommissioningPassword))
                            errors.Add($"KNX connection '{conn.Id}' has secure enabled but is missing 'knxCommissioningPassword' (the code printed on the IP bridge).");
                    }
                    else if (conn.Type == "smgw-http")
                    {
                        if (string.IsNullOrWhiteSpace(conn.Address))
                            errors.Add($"SMGW connection '{conn.Id}' is missing 'address' (IP of the Smart Meter Gateway).");

                        if (string.IsNullOrWhiteSpace(conn.Username))
                            errors.Add($"SMGW connection '{conn.Id}' is missing 'username'.");

                        if (string.IsNullOrWhiteSpace(conn.Password))
                            errors.Add($"SMGW connection '{conn.Id}' is missing 'password'.");
                    }
                }
            }

            // 2. Validate Devices
            if (cfg.Devices == null || cfg.Devices.Count == 0)
            {
                errors.Add("At least one device must be defined.");
            }
            else
            {
                var deviceIds = new HashSet<string>();
                var connections = cfg.Connections?.ToDictionary(c => c.Id) ?? new Dictionary<string, ConnectionConfig>();

                foreach (var dev in cfg.Devices)
                {
                    if (string.IsNullOrWhiteSpace(dev.Id))
                        errors.Add("Device ID cannot be empty.");
                    else if (!deviceIds.Add(dev.Id))
                        errors.Add($"Duplicate device ID found: '{dev.Id}'.");

                    if (string.IsNullOrWhiteSpace(dev.Name))
                        errors.Add($"Device '{dev.Id}' is missing a name.");

                    if (dev.DeviceType != "virtual" && dev.DeviceType != "ems" && dev.DeviceType != "ocpp" && dev.DeviceType != "ocpp-master" && dev.DeviceType != "knx" && dev.DeviceType != "smgw" && dev.DeviceType != "open-meteo")
                    {
                        if (string.IsNullOrWhiteSpace(dev.ConnectionId))
                            errors.Add($"Device '{dev.Id}' is missing a 'connectionId'.");
                        else if (!connections.ContainsKey(dev.ConnectionId))
                            errors.Add($"Device '{dev.Id}' references unknown connectionId '{dev.ConnectionId}'.");

                        if (dev.DeviceId == null)
                            errors.Add($"Device '{dev.Id}' is missing 'deviceId' (Slave ID or Instance ID).");
                    }
                    else if (dev.DeviceType == "ocpp" || dev.DeviceType == "ocpp-master" || dev.DeviceType == "knx" || dev.DeviceType == "smgw" || dev.DeviceType == "open-meteo")
                    {
                        if (string.IsNullOrWhiteSpace(dev.ConnectionId))
                            errors.Add($"Device '{dev.Id}' is missing a 'connectionId'.");
                        else if (!connections.ContainsKey(dev.ConnectionId))
                            errors.Add($"Device '{dev.Id}' references unknown connectionId '{dev.ConnectionId}'.");
                    }

                    if (dev.DeviceType == "knx")
                    {
                        if (string.IsNullOrWhiteSpace(dev.KnxGroupAddressXml) && (dev.KnxPoints == null || dev.KnxPoints.Count == 0))
                        {
                            errors.Add($"KNX Device '{dev.Id}' must define 'knxGroupAddressXml' or at least one datapoint in 'knxPoints'.");
                        }

                        if (!string.IsNullOrWhiteSpace(dev.KnxGroupAddressXml))
                        {
                            string? resolved = ResolveConfigRelativePath(dev.KnxGroupAddressXml);
                            if (resolved == null || !System.IO.File.Exists(resolved))
                            {
                                errors.Add($"KNX Device '{dev.Id}' has 'knxGroupAddressXml' path '{dev.KnxGroupAddressXml}' but the file could not be found.");
                            }
                        }

                        if (dev.KnxPoints != null && dev.KnxPoints.Count > 0)
                        {
                            var pointKeys = new HashSet<string>();
                            foreach (var dp in dev.KnxPoints)
                            {
                                string context = $"Device '{dev.Id}' KNX datapoint '{dp.Key}'";
                                if (string.IsNullOrWhiteSpace(dp.Key))
                                    errors.Add($"Device '{dev.Id}' KNX datapoint has missing or empty 'key'.");
                                else if (!pointKeys.Add(dp.Key))
                                    errors.Add($"Device '{dev.Id}' has duplicate KNX datapoint key '{dp.Key}'.");

                                if (string.IsNullOrWhiteSpace(dp.GroupAddress))
                                    errors.Add($"{context}: Missing 'groupAddress'.");
                                else if (!System.Text.RegularExpressions.Regex.IsMatch(dp.GroupAddress, @"^\d+(/\d+){0,2}$"))
                                    errors.Add($"{context}: Invalid group address format '{dp.GroupAddress}'. Expected formats: 'X/Y/Z', 'X/Y', or 'X'.");
                                else
                                {
                                    try
                                    {
                                        var parts = dp.GroupAddress.Split('/');
                                        if (parts.Length == 3)
                                        {
                                            uint main = uint.Parse(parts[0]);
                                            uint middle = uint.Parse(parts[1]);
                                            uint sub = uint.Parse(parts[2]);
                                            if (main > 31 || middle > 7 || sub > 255)
                                                errors.Add($"{context}: KNX group address parts out of range (main <= 31, middle <= 7, sub <= 255).");
                                        }
                                        else if (parts.Length == 2)
                                        {
                                            uint main = uint.Parse(parts[0]);
                                            uint sub = uint.Parse(parts[1]);
                                            if (main > 31 || sub > 2047)
                                                errors.Add($"{context}: KNX group address parts out of range (main <= 31, sub <= 2047).");
                                        }
                                        else if (parts.Length == 1)
                                        {
                                            uint val = uint.Parse(parts[0]);
                                            if (val > 65535)
                                                errors.Add($"{context}: KNX group address out of range (value <= 65535).");
                                        }
                                    }
                                    catch
                                    {
                                        errors.Add($"{context}: Failed to parse group address '{dp.GroupAddress}'.");
                                    }
                                }

                                if (string.IsNullOrWhiteSpace(dp.Dpt))
                                    errors.Add($"{context}: Missing 'dpt' (Datapoint Type).");
                                else
                                {
                                    bool dptOk = dp.Dpt.StartsWith("1.") || dp.Dpt.StartsWith("5.") || dp.Dpt.StartsWith("9.") ||
                                                 dp.Dpt.StartsWith("12.") || dp.Dpt.StartsWith("13.") || dp.Dpt.StartsWith("14.");
                                    if (!dptOk)
                                        errors.Add($"{context}: Unsupported DPT '{dp.Dpt}'. Supported: DPT 1 (boolean), 5 (scaling), 9 (2-byte float), 12 (4-byte uint), 13 (4-byte int), 14 (4-byte float).");
                                }
                            }
                        }
                    }
                    if (dev.Telemetries != null)
                    {
                        foreach (var dp in dev.Telemetries)
                        {
                            string context = $"Device '{dev.Id}' virtual data point '{dp.Id}'";
                            if (string.IsNullOrWhiteSpace(dp.Id))
                                errors.Add($"{context}: Missing 'id'.");
                            if (string.IsNullOrWhiteSpace(dp.Formula))
                                errors.Add($"{context}: Missing 'formula'.");
                            else
                                ValidateFormula(dp.Formula, cfg, dev, context, errors);
                        }
                    }

                    if (dev.TelemetryKeys != null)
                    {
                        for (int i = 0; i < dev.TelemetryKeys.Count; i++)
                        {
                            if (string.IsNullOrWhiteSpace(dev.TelemetryKeys[i]))
                                errors.Add($"Device '{dev.Id}' telemetryKeys[{i}]: Key cannot be empty.");
                        }
                    }
                }
            }

            // 3. Validate Polling
            if (cfg.Polling != null && cfg.Polling.IntervalSeconds < 1)
                errors.Add("Polling interval must be at least 1 second.");

            ValidateControls(cfg, errors);
            ValidateMobilithek(cfg, errors);

            if (errors.Any())
            {
                var msg = "Configuration validation failed:\n" + string.Join("\n", errors.Select(e => $"  • {e}"));
                throw new Exception(msg);
            }
        }

        /// <summary>
        /// Validates the optional Mobilithek/AFIR reporting block. The block is
        /// inert when absent or disabled; once enabled it must be complete
        /// enough to actually send (publication ids, certificate, sane
        /// intervals and alert thresholds — FA-1, FA-6, FA-8.1).
        /// </summary>
        private static void ValidateMobilithek(AppConfig cfg, List<string> errors)
        {
            var mob = cfg.Mobilithek;
            if (mob == null || !mob.Enabled) return;

            if (string.IsNullOrWhiteSpace(mob.BaseUrl)
                || !Uri.TryCreate(mob.BaseUrl, UriKind.Absolute, out var baseUri)
                || (baseUri.Scheme != Uri.UriSchemeHttps && baseUri.Scheme != Uri.UriSchemeHttp))
                errors.Add($"Mobilithek: 'baseUrl' must be a valid http(s) URL, got '{mob.BaseUrl}'.");

            if (string.IsNullOrWhiteSpace(mob.StaticPublicationId))
                errors.Add("Mobilithek: 'staticPublicationId' is required when the module is enabled.");
            if (string.IsNullOrWhiteSpace(mob.DynamicPublicationId))
                errors.Add("Mobilithek: 'dynamicPublicationId' is required when the module is enabled.");

            var syntax = mob.Syntax?.Trim().ToLowerInvariant();
            if (syntax != "json" && syntax != "xml")
                errors.Add($"Mobilithek: 'syntax' must be 'json' or 'xml', got '{mob.Syntax}'.");

            if (mob.TimeoutSeconds < 1)
                errors.Add("Mobilithek: 'timeoutSeconds' must be at least 1.");

            var retry = mob.Retry ?? new MobilithekRetryConfig();
            if (retry.MaxAttempts < 1)
                errors.Add("Mobilithek: 'retry.maxAttempts' must be at least 1.");
            if (retry.BaseDelaySeconds <= 0)
                errors.Add("Mobilithek: 'retry.baseDelaySeconds' must be greater than 0.");
            if (retry.MaxDelaySeconds < retry.BaseDelaySeconds)
                errors.Add("Mobilithek: 'retry.maxDelaySeconds' must be >= 'retry.baseDelaySeconds'.");

            var cert = mob.Certificate;
            if (cert == null || string.IsNullOrWhiteSpace(cert.Path))
                errors.Add("Mobilithek: 'certificate.path' (PKCS#12/PEM client certificate) is required when the module is enabled.");
            else if (!string.IsNullOrWhiteSpace(cert.PasswordEnvVar) && cert.PasswordEnvVar.Any(char.IsWhiteSpace))
                errors.Add("Mobilithek: 'certificate.passwordEnvVar' must be the NAME of an environment variable, not a password (FA-6.2).");

            var schedule = mob.Schedule ?? new MobilithekScheduleConfig();
            if (schedule.StaticDeadlineHours <= 0)
                errors.Add("Mobilithek: 'schedule.staticDeadlineHours' must be greater than 0.");
            if (schedule.DynamicFullPackageIntervalHours <= 0)
                errors.Add("Mobilithek: 'schedule.dynamicFullPackageIntervalHours' must be greater than 0.");
            if (schedule.DynamicMaxLatencySeconds < 1)
                errors.Add("Mobilithek: 'schedule.dynamicMaxLatencySeconds' must be at least 1.");

            var alerting = mob.Alerting ?? new MobilithekAlertingConfig();
            if (alerting.StaleDynamicHours <= schedule.DynamicFullPackageIntervalHours)
                errors.Add($"Mobilithek: 'alerting.staleDynamicHours' ({alerting.StaleDynamicHours}) must be ABOVE the dynamic send interval ({schedule.DynamicFullPackageIntervalHours}h) — FA-8.1.");

            var reporting = mob.Reporting ?? new MobilithekReportingConfig();
            if (string.IsNullOrWhiteSpace(reporting.OperatorId))
                errors.Add("Mobilithek: 'reporting.operatorId' must not be empty.");
            if (reporting.ArchiveRetentionDays < 1)
                errors.Add("Mobilithek: 'reporting.archiveRetentionDays' must be at least 1.");
            var marker = reporting.DynamicPackageMarker?.Trim().ToLowerInvariant();
            if (marker != "snapshot" && marker != "delta")
                errors.Add($"Mobilithek: 'reporting.dynamicPackageMarker' must be 'snapshot' or 'delta', got '{reporting.DynamicPackageMarker}' (open point O8).");
        }

        private static void ValidateControls(AppConfig cfg, List<string> errors)
        {
            if (cfg.Controls == null) return;

            var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var deviceIds = (cfg.Devices ?? new()).Select(device => device.Id).ToList();
            foreach (var control in cfg.Controls)
            {
                if (string.IsNullOrWhiteSpace(control.Id) || !ids.Add(control.Id))
                    errors.Add($"Control rule ID '{control.Id}' is missing or duplicated.");
                if (control.IntervalSeconds < 1)
                    errors.Add($"Control '{control.Id}' intervalSeconds must be at least 1.");
                if (control.SourceStaleSeconds < 1)
                    errors.Add($"Control '{control.Id}' sourceStaleSeconds must be at least 1.");
                if (control.Actions == null || control.Actions.Count == 0)
                    errors.Add($"Control '{control.Id}' must define at least one action.");

                if (control.When != null)
                    ValidateCondition(control.When, $"Control '{control.Id}' condition", errors);
                foreach (var action in control.Actions ?? new())
                {
                    if (string.IsNullOrWhiteSpace(action.Target))
                        errors.Add($"Control '{control.Id}' has an action with no target.");
                    else if (!deviceIds.Any(id => action.Target.StartsWith(id + "_", StringComparison.OrdinalIgnoreCase)))
                        errors.Add($"Control '{control.Id}' action target '{action.Target}' must start with a configured device ID and underscore.");
                    if (string.IsNullOrWhiteSpace(action.ValueSource) && action.Value == null)
                        errors.Add($"Control '{control.Id}' action '{action.Target}' needs value or valueSource.");
                    if (!string.IsNullOrWhiteSpace(action.ValueSource) && action.Value != null)
                        errors.Add($"Control '{control.Id}' action '{action.Target}' cannot define both value and valueSource.");
                }
            }
        }

        private static void ValidateCondition(ControlConditionConfig? condition, string context, List<string> errors)
        {
            if (condition == null)
            {
                errors.Add($"{context} is missing.");
                return;
            }

            bool compound = condition.All is { Count: > 0 } || condition.Any is { Count: > 0 };
            bool leaf = !string.IsNullOrWhiteSpace(condition.Source) ||
                        !string.IsNullOrWhiteSpace(condition.Operator) || condition.Value != null;
            if (compound == leaf)
                errors.Add($"{context} must define either source/operator/value or all/any.");

            foreach (var child in condition.All ?? new())
                ValidateCondition(child, context + ".all", errors);
            foreach (var child in condition.Any ?? new())
                ValidateCondition(child, context + ".any", errors);
        }

        private static void ValidateFormula(string formula, AppConfig cfg, DeviceConfig? currentDevice, string context, List<string> errors)
        {
            // 1. Validate pathsum syntax
            if (formula.Contains("pathsum", StringComparison.OrdinalIgnoreCase))
            {
                if (!System.Text.RegularExpressions.Regex.IsMatch(formula, @"pathsum\s*\(\s*['""](.+?)['""]\s*,\s*['""](.+?)['""]\s*\)", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                {
                    errors.Add($"{context}: Invalid pathsum syntax. Expected pathsum(\"path\", \"filter\").");
                }
            }

            // 2. Validate consumption modifiers
            if (formula.Contains(":consumption:"))
            {
                var parts = formula.Split(":consumption:");
                if (parts.Length != 2 || (parts[1] != "1h" && parts[1] != "1d" && parts[1] != "1m" && parts[1] != "1y"))
                {
                    errors.Add($"{context}: Invalid consumption interval '{parts.LastOrDefault()}'. Supported: :1h, :1d, :1m, :1y.");
                }
            }

            // 3. Validate point references (external to strings)
            var allDeviceIds = cfg.Devices.Select(d => d.Id).ToHashSet();

            // Remove strings and consumption modifiers from formula before checking for variable references
            string cleanFormula = System.Text.RegularExpressions.Regex.Replace(formula, @"(['""])(?:(?=(\\?))\2.)*?\1", "");
            cleanFormula = System.Text.RegularExpressions.Regex.Replace(cleanFormula, @":consumption:[a-z0-9]+", "");

            var segments = System.Text.RegularExpressions.Regex.Matches(cleanFormula, @"([a-zA-Z0-9\-_]+)")
                .Cast<System.Text.RegularExpressions.Match>()
                .Select(m => m.Value)
                .ToList();

            foreach (var segment in segments)
            {
                if (double.TryParse(segment, out _) ||
                    segment.Equals("pathsum", StringComparison.OrdinalIgnoreCase))
                    continue;

                // Check if segment refers to a known device
                bool hasKnownDevice = false;
                foreach (var devId in allDeviceIds)
                {
                    if (segment.StartsWith(devId + "_") || segment == devId)
                    {
                        hasKnownDevice = true;
                        break;
                    }
                }

                // If it's not an external device reference, and it contains underscores,
                // it might be a local key (allowed) or a broken device prefix.
                if (!hasKnownDevice && segment.Contains("_"))
                {
                    // Check if it's potentially a local key of the current device.
                    // If the segment doesn't start with *any* known device ID, we assume it's local.
                    bool startsWithOtherDevice = allDeviceIds.Any(id => segment.StartsWith(id + "_"));

                    if (startsWithOtherDevice)
                    {
                        errors.Add($"{context}: Formula references unknown device in point '{segment}'.");
                    }
                }
            }
        }

        private static string? ResolveConfigRelativePath(string relativeOrAbsolutePath)
        {
            if (string.IsNullOrWhiteSpace(relativeOrAbsolutePath)) return null;
            if (System.IO.Path.IsPathRooted(relativeOrAbsolutePath))
            {
                return System.IO.File.Exists(relativeOrAbsolutePath) ? relativeOrAbsolutePath : null;
            }

            var dir = new System.IO.DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null)
            {
                var targetFile = System.IO.Path.Combine(dir.FullName, relativeOrAbsolutePath);
                if (System.IO.File.Exists(targetFile)) return targetFile;

                var configJson = System.IO.Path.Combine(dir.FullName, "pulswerk.json");
                if (System.IO.File.Exists(configJson))
                {
                    var targetNearJson = System.IO.Path.Combine(dir.FullName, relativeOrAbsolutePath);
                    if (System.IO.File.Exists(targetNearJson)) return targetNearJson;
                }

                dir = dir.Parent;
            }

            return null;
        }
    }
}
