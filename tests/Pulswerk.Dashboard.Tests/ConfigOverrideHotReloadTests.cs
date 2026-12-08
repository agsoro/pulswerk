using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Pulswerk.Core;
using Pulswerk.Dashboard;
using Pulswerk.Drivers;
using Pulswerk.Drivers.Ocpp;
using Pulswerk.Storage;
using Xunit;

namespace Pulswerk.Dashboard.Tests
{
    public class ConfigOverrideHotReloadTests
    {
        [Fact]
        public void ApplyConfigOverride_NewOcppWallbox_IsImmediatelyVisibleWithoutRestart()
        {
            var baseConfig = new AppConfig(
                null, null, null,
                new List<ConnectionConfig>(),
                new List<DeviceConfig>
                {
                    new DeviceConfig(
                        Id: "wb-1",
                        Name: "Wallbox 1",
                        DeviceType: "ocpp",
                        Path: new List<string> { "Garage" }
                    )
                },
                null
            );

            var drivers = new Dictionary<string, IDeviceDriver>
            {
                ["Wallbox 1"] = new OcppDriver()
            };

            using var dataStore = new FakeTelemetryStore();
            using var alarmStore = new AlarmStore(
                Path.Combine(Path.GetTempPath(), $"test_wb_override_{Guid.NewGuid():N}.db"));

            var service = new DashboardDataService(
                new LogBuffer(100), baseConfig, dataStore, alarmStore,
                new ConcurrentDictionary<string, byte>(),
                new ConcurrentDictionary<string, DateTime>(),
                drivers
            );

            // Warm metadata cache before adding wallbox 2
            var initialTelemetries = service.GetAvailableTelemetries();
            Assert.Contains(initialTelemetries, t => t.Key == "wb-1_power");
            Assert.DoesNotContain(initialTelemetries, t => t.Key == "wb-2_power");

            // Add a new wallbox via config override
            var overrideCfg = new AppConfig(
                null, null, null,
                new List<ConnectionConfig>(),
                new List<DeviceConfig>
                {
                    new DeviceConfig(
                        Id: "wb-2",
                        Name: "Wallbox 2",
                        DeviceType: "ocpp",
                        Path: new List<string> { "Garage" }
                    )
                },
                null
            );

            service.ApplyConfigOverride(overrideCfg, baseConfig);

            // Newly added wallbox is immediately present in Config.Devices, Drivers, and telemetry metadata
            Assert.Contains(service.Config.Devices, d => d.Id == "wb-2" && d.DeviceType == "ocpp");
            Assert.True(service.Drivers.ContainsKey("Wallbox 2"));
            Assert.IsType<OcppDriver>(service.Drivers["Wallbox 2"]);

            var updatedTelemetries = service.GetAvailableTelemetries();
            Assert.Contains(updatedTelemetries, t => t.Key == "wb-2_power");
            Assert.Contains(updatedTelemetries, t => t.Key == "wb-2_status");

            // Removing the wallbox from the override removes it immediately as well
            var emptyOverride = new AppConfig(null, null, null, new(), new(), null);
            service.ApplyConfigOverride(emptyOverride, baseConfig);
            Assert.DoesNotContain(service.Config.Devices, d => d.Id == "wb-2");
            Assert.Contains(service.Config.Devices, d => d.Id == "wb-1");
        }
    }
}
