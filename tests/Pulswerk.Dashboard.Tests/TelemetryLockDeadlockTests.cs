using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using Pulswerk.Core;
using Pulswerk.Dashboard;
using Pulswerk.Drivers;
using Pulswerk.Storage;
using Xunit;

namespace Pulswerk.Dashboard.Tests
{
    public class TelemetryLockDeadlockTests
    {
        [Fact]
        public async Task ConcurrentCacheRebuild_UpdateTelemetries_And_GetCurrentValues_NeverDeadlocks()
        {
            var logBuffer = new LogBuffer(100);
            var devices = new List<DeviceConfig>
            {
                new DeviceConfig(
                    Id: "virt",
                    Name: "Virtual Totals",
                    DeviceType: "virtual",
                    Path: new List<string> { "Building" },
                    Telemetries: new List<TelemetryConfig>
                    {
                        new TelemetryConfig(
                            Id: "total_power",
                            Name: "Total Power",
                            Formula: "pathsum('Building/*', 'W')",
                            Units: "W"
                        ),
                        new TelemetryConfig(
                            Id: "uncached_sum",
                            Name: "Uncached Sum",
                            Formula: "pathsum('Building/*', 'W')",
                            Units: "W"
                        )
                    }
                )
            };

            var config = new AppConfig(null, null, null, new(), devices, new());
            using var dataStore = new FakeTelemetryStore();
            using var alarmStore = new AlarmStore(
                Path.Combine(Path.GetTempPath(), $"test_deadlock_alarms_{Guid.NewGuid():N}.db"));

            var service = new DashboardDataService(
                logBuffer, config, dataStore, alarmStore,
                new ConcurrentDictionary<string, byte>(),
                new ConcurrentDictionary<string, DateTime>(),
                new Dictionary<string, IDeviceDriver>()
            );

            var cacheTsField = typeof(DashboardDataService).GetField(
                "_cacheTimestamp", BindingFlags.NonPublic | BindingFlags.Instance)!;

            const int iterations = 400;

            var t1 = Task.Run(() =>
            {
                for (int i = 0; i < iterations; i++)
                {
                    // Force 10s metadata cache expiry on every iteration to maximize contention
                    cacheTsField.SetValue(service, DateTime.MinValue);
                    var list = service.GetAvailableTelemetries(includeLiveValues: true);
                    Assert.NotEmpty(list);
                }
            });

            var t2 = Task.Run(() =>
            {
                for (int i = 0; i < iterations; i++)
                {
                    service.UpdateTelemetries(new Dictionary<string, object>
                    {
                        ["meter1_power"] = 100.0 + i,
                        ["meter2_power"] = 200.0 + i
                    });
                }
            });

            var t3 = Task.Run(() =>
            {
                for (int i = 0; i < iterations; i++)
                {
                    // Request both a virtual key and an uncached consumption expression
                    var values = service.GetCurrentValues(new List<string>
                    {
                        "virt_uncached_sum",
                        $"meter{i % 5}:consumption:1h"
                    });
                    Assert.Equal(2, values.Count);
                }
            });

            var t4 = Task.Run(() =>
            {
                for (int i = 0; i < iterations; i++)
                {
                    var list = service.GetAvailableTelemetries(includeLiveValues: false);
                    Assert.NotEmpty(list);
                }
            });

            var allDone = Task.WhenAll(t1, t2, t3, t4);
            var completed = await Task.WhenAny(allDone, Task.Delay(TimeSpan.FromSeconds(10)));
            Assert.True(completed == allDone,
                "Deadlock detected between _cacheLock (GetAvailableTelemetries) and LatestValues (UpdateTelemetries/GetCurrentValues)!");
            await allDone;
        }
    }
}
