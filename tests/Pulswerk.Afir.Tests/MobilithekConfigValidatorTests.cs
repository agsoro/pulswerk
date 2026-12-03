// MobilithekConfigValidatorTests.cs – ConfigValidator checks for Mobilithek/AFIR block.
using System;
using System.Collections.Generic;
using Pulswerk.Core;
using Xunit;

namespace Pulswerk.Afir.Tests
{
    public class MobilithekConfigValidatorTests
    {
        private static AppConfig MakeConfig(MobilithekConfig? mob) => new(
            InfluxDb: null,
            Database: null,
            Polling: new PollingConfig(10),
            Connections: new List<ConnectionConfig>
            {
                new("conn1", "modbus-tcp", Address: "127.0.0.1", Port: 502)
            },
            Devices: new List<DeviceConfig>
            {
                new("dev1", "Test Device", "modbus", "conn1", DeviceId: 1)
            },
            Server: null,
            Mobilithek: mob);

        private static MobilithekConfig ValidEnabled() => new(
            Enabled: true,
            StaticPublicationId: "pub-static",
            DynamicPublicationId: "pub-dynamic",
            Certificate: new MobilithekCertificateConfig(Path: "/etc/pulswerk/client.p12", PasswordEnvVar: "MOBILITHEK_CERT_PWD"));

        [Fact]
        public void Validate_DisabledMobilithek_PassesEvenWithoutIdsOrCert()
        {
            var cfg = MakeConfig(new MobilithekConfig(Enabled: false));
            ConfigValidator.Validate(cfg);
        }

        [Fact]
        public void Validate_ValidEnabledMobilithek_Passes()
        {
            var cfg = MakeConfig(ValidEnabled());
            ConfigValidator.Validate(cfg);
        }

        [Fact]
        public void Validate_InvalidBaseUrl_Throws()
        {
            var cfg = MakeConfig(ValidEnabled() with { BaseUrl = "not-a-url" });
            var ex = Assert.Throws<Exception>(() => ConfigValidator.Validate(cfg));
            Assert.Contains("baseUrl", ex.Message);
        }

        [Fact]
        public void Validate_EmptyOperatorId_Throws()
        {
            var cfg = MakeConfig(ValidEnabled() with
            {
                Reporting = new MobilithekReportingConfig(OperatorId: "  ")
            });
            var ex = Assert.Throws<Exception>(() => ConfigValidator.Validate(cfg));
            Assert.Contains("operatorId", ex.Message);
        }

        [Fact]
        public void Validate_StaleThresholdBelowDynamicInterval_Throws()
        {
            var cfg = MakeConfig(ValidEnabled() with
            {
                Schedule = new MobilithekScheduleConfig(DynamicFullPackageIntervalHours: 6),
                Alerting = new MobilithekAlertingConfig(StaleDynamicHours: 6)
            });
            var ex = Assert.Throws<Exception>(() => ConfigValidator.Validate(cfg));
            Assert.Contains("staleDynamicHours", ex.Message);
        }
    }
}
