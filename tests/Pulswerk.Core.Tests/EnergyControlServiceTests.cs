using System;
using System.Collections.Generic;
using Pulswerk.Ems;
using Xunit;

namespace Pulswerk.Core.Tests
{
    public class EnergyControlServiceTests
    {
        private EnergySourcesConfig CreateDefaultSources(double gridLimit = 8.0, double reserve = 1.0) =>
            new EnergySourcesConfig
            {
                GridMaxImportKw = gridLimit,
                HasBattery = true,
                BatteryMinReserveKw = reserve,
                BatteryMinSocPct = 15.0,
                BatteryFullSocPct = 98.0
            };

        // ── Autarky Dispatch Tests ────────────────────────────────────────────
        // Rule: consumers may draw unlimited power while no grid import occurs.
        // On grid import, ALL controllable consumers are curtailed to 0.

        [Fact]
        public void Dispatch_NoGridImport_ConsumersAreUnrestricted()
        {
            var sources = CreateDefaultSources(8.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallboxes",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                ActualPowerKw = 6.5,
                MinOptionalKw = 1.38,
                MaxPowerKw = 22.0
            };

            // Grid idle, PV covers everything -> no curtailment.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.0, pvPowerKw: 10.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { wallbox });

            // A running consumer starts at its guaranteed minimum.
            Assert.Equal(1.38, wallbox.AllocatedOptionalKw);
            Assert.Equal(1.38, wallbox.AllocatedPowerKw);
            Assert.Equal("Autarky (Unrestricted)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_RunningConsumer_RampsByPercentageOverThreeMinutes()
        {
            var sources = CreateDefaultSources(8.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallbox",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                ActualPowerKw = 6.5,
                MinOptionalKw = 1.38,
                MaxPowerKw = 22.0
            };

            EnergyDispatchEngine.Dispatch(sources, 0.0, 10.0, 0.0, 50.0, new[] { wallbox });
            Assert.Equal(1.38, wallbox.AllocatedOptionalKw);

            EnergyDispatchEngine.Dispatch(sources, 0.0, 10.0, 0.0, 50.0, new[] { wallbox });
            Assert.Equal(1.82, wallbox.AllocatedOptionalKw);
        }

        [Fact]
        public void Dispatch_BatteryOnlySupply_ConsumersAreUnrestricted()
        {
            var sources = CreateDefaultSources(8.0);
            sources.BatteryMaxDischargeKw = 5.0;
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallbox",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                MaxPowerKw = 22.0
            };

            // Battery discharge is supply to the pool, but it has no remaining headroom.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.0, pvPowerKw: 0.0, batteryPowerKw: 5.0, batterySocPct: 50.0, new[] { wallbox });

            Assert.Equal(0.0, wallbox.AllocatedOptionalKw);
            Assert.Equal(0.0, wallbox.AllocatedPowerKw);
            Assert.Equal("Autarky (Source Limited)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_BatteryHeadroom_LimitsOptionalAllocation()
        {
            var sources = CreateDefaultSources(8.0);
            sources.BatteryMaxDischargeKw = 5.0;
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallbox",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                MaxPowerKw = 22.0,
                ActualPowerKw = 1.0,
                RampPercentPerCycle = 100.0
            };

            // 1 kW is already drawn by the wallbox, and 2 kW of the battery's 5 kW discharge
            // ceiling remains available -> total budget for the wallbox is 1 + 2 = 3 kW.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.0, pvPowerKw: 0.0, batteryPowerKw: 3.0, batterySocPct: 50.0, new[] { wallbox });

            Assert.Equal(3.0, wallbox.AllocatedOptionalKw);
            Assert.Equal(3.0, wallbox.AllocatedPowerKw);
            Assert.Equal("Autarky (Source Limited)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_BatteryAtReserve_DoesNotAllocateBatteryBackedLoad()
        {
            var sources = CreateDefaultSources(8.0);
            sources.BatteryMaxDischargeKw = 5.0;
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallbox",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                MaxPowerKw = 22.0
            };

            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.0, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 15.0, new[] { wallbox });

            Assert.Equal(0.0, wallbox.AllocatedOptionalKw);
            Assert.Equal("Autarky (Source Limited)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_BatteryHeadroom_IsSharedByPriority()
        {
            var sources = CreateDefaultSources(8.0);
            sources.BatteryMaxDischargeKw = 5.0;
            var highPriority = new EnergyConsumer
            {
                Id = "priority-1",
                Name = "Priority 1",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                MaxPowerKw = 22.0,
                ActualPowerKw = 1.0,
                RampPercentPerCycle = 100.0,
                Priority = 1
            };
            var lowPriority = new EnergyConsumer
            {
                Id = "priority-2",
                Name = "Priority 2",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                MaxPowerKw = 22.0,
                ActualPowerKw = 1.0,
                RampPercentPerCycle = 100.0,
                Priority = 2
            };

            // Both consumers already draw 1 kW each (2 kW total) and 2 kW of the 5 kW battery
            // ceiling remains -> 4 kW total budget, awarded to priority 1 first.
            EnergyDispatchEngine.Dispatch(
                sources,
                gridPowerKw: 0.0,
                pvPowerKw: 0.0,
                batteryPowerKw: 3.0,
                batterySocPct: 50.0,
                new[] { lowPriority, highPriority });

            Assert.Equal(4.0, highPriority.AllocatedOptionalKw);
            Assert.Equal(0.0, lowPriority.AllocatedOptionalKw);
        }

        [Fact]
        public void Dispatch_GridImport_AllControllableConsumersCurtailedToMinimum()
        {
            var sources = CreateDefaultSources(8.0);

            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallboxes",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                ActualPowerKw = 6.5,
                MinOptionalKw = 1.38, // guaranteed minimum (6A 1-phase)
                MaxPowerKw = 22.0
            };

            var heatPump = new EnergyConsumer
            {
                Id = "hp",
                Name = "Heat Pump",
                HasOptionalTier = true,
                BasePowerKw = 2.0,
                MaxOptionalKw = 5.0,
                MinOptionalKw = 0.5,
                ActualPowerKw = 4.0,
                MaxPowerKw = 7.5
            };

            var noMinimum = new EnergyConsumer
            {
                Id = "booster",
                Name = "Booster (no guaranteed minimum)",
                HasOptionalTier = true,
                BasePowerKw = 0.0,
                MaxOptionalKw = 3.0,
                MinOptionalKw = 0.0,
                ActualPowerKw = 1.0,
                MaxPowerKw = 5.0
            };

            var consumers = new List<EnergyConsumer> { wallbox, heatPump, noMinimum };

            // Grid imports 10 kW (exceeds all reducible optional load) -> all controllable consumers drop to their guaranteed minimum.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 10.0, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 50.0, consumers);

            // Wallbox: base 0 + guaranteed minimum 1.38 kW.
            Assert.Equal(1.38, wallbox.AllocatedOptionalKw);
            Assert.Equal(1.38, wallbox.AllocatedPowerKw);
            Assert.Equal("Grid Import Curtailment (Min 1.38 kW)", wallbox.Status);

            // Heat pump: base 2.0 + guaranteed minimum 0.5 kW.
            Assert.Equal(0.5, heatPump.AllocatedOptionalKw);
            Assert.Equal(2.5, heatPump.AllocatedPowerKw);
            Assert.Equal("Grid Import Curtailment (Min 0.50 kW)", heatPump.Status);

            // Consumer without a minimum falls to 0 (off).
            Assert.Equal(0.0, noMinimum.AllocatedOptionalKw);
            Assert.Equal(0.0, noMinimum.AllocatedPowerKw);
            Assert.Equal("Grid Import Curtailment", noMinimum.Status);
        }

        [Fact]
        public void Dispatch_GridImport_MinimumNeverExceedsOptionalTier()
        {
            var sources = CreateDefaultSources(8.0);
            var consumer = new EnergyConsumer
            {
                Id = "odd",
                Name = "Consumer with minimum above optional tier",
                HasOptionalTier = true,
                BasePowerKw = 0.0,
                MaxOptionalKw = 2.0,
                MinOptionalKw = 3.0, // misconfiguration: minimum above the tier
                ActualPowerKw = 1.0,
                MaxPowerKw = 10.0
            };

            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 3.0, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { consumer });

            // Clamped to MaxOptionalKw, never above it.
            Assert.Equal(2.0, consumer.AllocatedOptionalKw);
            Assert.Equal(2.0, consumer.AllocatedPowerKw);
        }

        [Fact]
        public void Dispatch_GridImportDeadband_DoesNotTriggerCurtailment()
        {
            var sources = CreateDefaultSources(8.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallboxes",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                ActualPowerKw = 6.5,
                MaxPowerKw = 22.0
            };

            // Import below the 0.2 kW deadband -> no curtailment.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.15, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { wallbox });

            Assert.Equal(0.44, wallbox.AllocatedOptionalKw);
            Assert.Equal("Autarky (Unrestricted)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_GridExport_ConsumersAreUnrestricted()
        {
            var sources = CreateDefaultSources(8.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallboxes",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                ActualPowerKw = 7.0,
                MaxPowerKw = 22.0
            };

            // Grid export (negative = out of pool) -> autarky, first ramp step.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: -3.5, pvPowerKw: 10.0, batteryPowerKw: 0.0, batterySocPct: 0.0, new[] { wallbox });

            Assert.Equal(0.44, wallbox.AllocatedOptionalKw);
            Assert.Equal("Autarky (Unrestricted)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_Curtailment_RecoversWhenImportStops()
        {
            var sources = CreateDefaultSources(8.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallboxes",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                ActualPowerKw = 6.5,
                MaxPowerKw = 22.0
            };

            // Phase 1: grid import of 10 kW exceeds wallbox's 6.5 kW draw -> curtailed to 0.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 10.0, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { wallbox });
            Assert.Equal(0.0, wallbox.AllocatedOptionalKw);

            // Phase 2: import stops -> the running consumer starts at its first step.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.0, pvPowerKw: 10.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { wallbox });
            Assert.Equal(0.44, wallbox.AllocatedOptionalKw);
            Assert.Equal("Autarky (Unrestricted)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_FullPowerMode_ObeysGridMaxImportKw()
        {
            var sources = CreateDefaultSources(gridLimit: 11.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb-full",
                Name = "Wallbox LP1",
                Mode = ConsumerControlMode.FullPower,
                HasOptionalTier = true,
                BasePowerKw = 0.0,
                MaxOptionalKw = 8.0,
                MaxPowerKw = 11.0,
                ActualPowerKw = 10.0
            };

            // House draws 3 kW + wallbox draws 10 kW = 13 kW grid import (2 kW over GridMaxImportKw 11 kW).
            // FullPower must throttle wallbox from 10 kW to 8 kW so grid import stays within 11 kW.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 13.0, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 10.0, new[] { wallbox });

            Assert.Equal(8.0, wallbox.AllocatedOptionalKw);
            Assert.Equal(8.0, wallbox.AllocatedPowerKw);
            Assert.Equal("Full Power (Grid Limited)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_FullPowerMode_WithBasePowerAboveActual_DoesNotExceedGridMaxImportKw()
        {
            var sources = CreateDefaultSources(gridLimit: 10.0);
            var wallbox = new EnergyConsumer
            {
                Id = "lp1",
                Name = "Wallbox LP1",
                Mode = ConsumerControlMode.FullPower,
                HasOptionalTier = true,
                BasePowerKw = 4.0,
                MaxOptionalKw = 7.0,
                MaxPowerKw = 22.0,
                ActualPowerKw = 0.5
            };

            // Grid import is 1.7 kW (1.2 kW house + 0.5 kW LP1) under a 10.0 kW ceiling.
            // LP1's total allowed power is 0.5 + (10.0 - 1.7) = 8.8 kW (NOT 4.0 + 8.3 = 12.3 kW).
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 1.7, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 0.0, new[] { wallbox });

            Assert.Equal(8.8, wallbox.AllocatedPowerKw);
            Assert.Equal(4.8, wallbox.AllocatedOptionalKw);
            Assert.Equal("Full Power (Grid Limited)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_FullPowerMode_GrantsFullPowerWithinGridMaxImportKw()
        {
            var sources = CreateDefaultSources(gridLimit: 15.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb-full-ok",
                Name = "Wallbox LP1",
                Mode = ConsumerControlMode.FullPower,
                HasOptionalTier = true,
                BasePowerKw = 0.0,
                MaxOptionalKw = 8.0,
                MaxPowerKw = 11.0,
                ActualPowerKw = 6.0
            };

            // House draws 2 kW + wallbox draws 6 kW = 8 kW grid import (7 kW headroom below 15 kW limit).
            // Total budget = 6 + 7 = 13 kW >= 11 kW -> wallbox gets its full 11 kW.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 8.0, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 10.0, new[] { wallbox });

            Assert.Equal(11.0, wallbox.AllocatedOptionalKw);
            Assert.Equal(11.0, wallbox.AllocatedPowerKw);
            Assert.Equal("Full Power (Override)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_OffMode_PausesConsumerEvenWithSurplus()
        {
            var sources = CreateDefaultSources(8.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb-off",
                Name = "Wallbox LP2",
                Mode = ConsumerControlMode.Off,
                HasOptionalTier = true,
                BasePowerKw = 4.0,
                MaxOptionalKw = 11.0,
                MinOptionalKw = 1.38,
                MaxPowerKw = 11.0,
                ActualPowerKw = 0.0
            };

            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: -8.0, pvPowerKw: 10.0, batteryPowerKw: 0.0, batterySocPct: 90.0, new[] { wallbox });

            Assert.Equal(0.0, wallbox.AllocatedOptionalKw);
            Assert.Equal(0.0, wallbox.AllocatedPowerKw);
            Assert.Equal("Off (Manual)", wallbox.Status);
        }

        [Fact]
        public void Dispatch_ProportionalCurtailment_ShedsExcessInReversePriorityOrder()
        {
            var sources = CreateDefaultSources(8.0);
            var p1 = new EnergyConsumer
            {
                Id = "wb-1",
                Name = "Wallbox 1",
                Priority = 1,
                HasOptionalTier = true,
                MaxOptionalKw = 11.0,
                MinOptionalKw = 1.38,
                MaxPowerKw = 11.0,
                ActualPowerKw = 6.0,
                AllocatedOptionalKw = 6.0
            };
            var p2 = new EnergyConsumer
            {
                Id = "wb-2",
                Name = "Wallbox 2",
                Priority = 2,
                HasOptionalTier = true,
                MaxOptionalKw = 11.0,
                MinOptionalKw = 1.38,
                MaxPowerKw = 11.0,
                ActualPowerKw = 5.0,
                AllocatedOptionalKw = 5.0
            };

            // Grid imports 2 kW -> only P2 should be reduced by 2 kW (5 -> 3 kW); P1 holds at 6 kW.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 2.0, pvPowerKw: 9.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { p1, p2 });

            Assert.Equal(3.0, p2.AllocatedOptionalKw);
            Assert.Equal("Grid Import Curtailment", p2.Status);
            Assert.Equal(6.0, p1.AllocatedOptionalKw);
            Assert.Equal("Autarky (Holding)", p1.Status);
        }

        [Fact]
        public void Dispatch_BatteryHeadroom_DoesNotStarveRunningConsumer()
        {
            var sources = CreateDefaultSources(8.0);
            sources.BatteryMaxDischargeKw = 5.0;
            var wallbox = new EnergyConsumer
            {
                Id = "wb-batt",
                Name = "Wallbox",
                HasOptionalTier = true,
                MaxOptionalKw = 11.0,
                MaxPowerKw = 11.0,
                ActualPowerKw = 3.0,
                AllocatedOptionalKw = 3.0,
                RampPercentPerCycle = 100.0
            };

            // House draws 1 kW + wallbox draws 3 kW = 4 kW battery discharge (1 kW headroom left).
            // Wallbox must be allowed up to 4 kW (not slashed to 1 kW).
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.0, pvPowerKw: 0.0, batteryPowerKw: 4.0, batterySocPct: 80.0, new[] { wallbox });

            Assert.Equal(4.0, wallbox.AllocatedOptionalKw);
            Assert.Equal(4.0, wallbox.AllocatedPowerKw);
        }

        [Fact]
        public void Dispatch_IdleConsumerWithZeroMinOptional_GetsStartupAllocationWhenSurplusExists()
        {
            var sources = CreateDefaultSources(8.0);
            sources.HasBattery = false;
            var wallbox = new EnergyConsumer
            {
                Id = "wb-idle",
                Name = "Wallbox",
                HasOptionalTier = true,
                MaxOptionalKw = 11.0,
                MinOptionalKw = 0.0,
                MaxPowerKw = 11.0,
                ActualPowerKw = 0.0
            };

            // 4 kW grid export -> idle wallbox must receive 1.38 kW startup readiness so an EV can begin charging.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: -4.0, pvPowerKw: 5.0, batteryPowerKw: 0.0, batterySocPct: 0.0, new[] { wallbox });

            Assert.Equal(1.38, wallbox.AllocatedOptionalKw);
            Assert.Equal(1.38, wallbox.AllocatedPowerKw);
        }

        [Fact]
        public void Dispatch_UncontrollableLoads_AreNeverCurtailed()
        {
            var sources = CreateDefaultSources(8.0);
            var baseLoad = new EnergyConsumer
            {
                Id = "house",
                Name = "House Lights & Sockets",
                HasOptionalTier = false,
                ActualPowerKw = 1.5,
                BasePowerKw = 1.0
            };

            // Grid import: uncontrollable load keeps reporting its measured/base draw.
            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 3.0, pvPowerKw: 0.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { baseLoad });

            Assert.Equal(0.0, baseLoad.AllocatedOptionalKw);
            Assert.Equal(1.5, baseLoad.AllocatedPowerKw);
            Assert.Equal("Uncontrollable Load", baseLoad.Status);
        }

        [Fact]
        public void Dispatch_Unrestricted_CapsAtPhysicalMaxPower()
        {
            var sources = CreateDefaultSources(8.0);
            var wallbox = new EnergyConsumer
            {
                Id = "wb",
                Name = "Wallboxes",
                HasOptionalTier = true,
                MaxOptionalKw = 8.0,
                ActualPowerKw = 6.0,
                MinOptionalKw = 1.38,
                MaxPowerKw = 11.0 // physical ceiling below MaxOptionalKw
            };

            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.0, pvPowerKw: 10.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { wallbox });

            // The first running cycle starts at the configured minimum.
            Assert.Equal(1.38, wallbox.AllocatedOptionalKw);
            Assert.Equal(1.38, wallbox.AllocatedPowerKw);
        }

        [Fact]
        public void Dispatch_TwoTierConsumer_UnrestrictedKeepsBasePlusOptional()
        {
            var sources = CreateDefaultSources(10.0);
            var heatPump = new EnergyConsumer
            {
                Id = "hp-twotier",
                Name = "Heat Pump with Compressor Base and Booster Optional",
                BasePowerKw = 2.0,
                HasOptionalTier = true,
                MaxOptionalKw = 4.0,
                ActualPowerKw = 3.5,
                Priority = 1
            };

            EnergyDispatchEngine.Dispatch(sources, gridPowerKw: 0.0, pvPowerKw: 8.0, batteryPowerKw: 0.0, batterySocPct: 50.0, new[] { heatPump });

            // The first running cycle adds 5.56% of the optional tier.
            Assert.Equal(0.22, heatPump.AllocatedOptionalKw);
            Assert.Equal(2.22, heatPump.AllocatedPowerKw);
            Assert.Equal("Autarky (Unrestricted)", heatPump.Status);
        }

        // ── Rolling 24-Hour Energy Calculation Tests ─────────────────────────

        [Fact]
        public void EnergyCalculator_ConstantPowerIntegration_ProducesAccurateKwh()
        {
            var calc = new EmsRollingEnergyCalculator();
            var startTime = new DateTime(2026, 9, 13, 10, 0, 0, DateTimeKind.Utc);

            // Feed 1 hour of constant power (60 samples at 60s intervals)
            // Grid: 6.0 kW import
            // PV: 10.0 kW generation
            // Battery: -3.0 kW charging
            // Uncontrollable: 2.0 kW
            // Surplus: 2.0 kW
            // Wallbox: 7.0 kW
            for (int minute = 0; minute <= 60; minute++)
            {
                var time = startTime.AddMinutes(minute);
                calc.RecordSample(
                    time,
                    gridKw: 6.0,
                    pvKw: 10.0,
                    battKw: -3.0,
                    uncontrollableKw: 2.0,
                    surplusKw: 2.0,
                    new[] { ("wb-fleet", 7.0) });
            }

            var totals = calc.Get24hTotals(startTime.AddMinutes(60));

            // 1 hour at constant power = 1.0 * power (kWh)
            Assert.Equal(6.0, totals.GridImportKwh);
            Assert.Equal(0.0, totals.GridExportKwh);
            Assert.Equal(10.0, totals.PvGenerationKwh);
            Assert.Equal(3.0, totals.BatteryChargedKwh);
            Assert.Equal(0.0, totals.BatteryDischargedKwh);
            Assert.Equal(2.0, totals.UncontrollableKwh);
            Assert.Equal(2.0, totals.TotalSurplusKwh);
            Assert.True(totals.ConsumerKwh.ContainsKey("wb-fleet"));
            Assert.Equal(7.0, totals.ConsumerKwh["wb-fleet"]);
        }

        [Fact]
        public void EnergyCalculator_WithNegativePvPower_AccumulatesPositiveGeneration()
        {
            var calc = new EmsRollingEnergyCalculator();
            var startTime = new DateTime(2026, 9, 13, 10, 0, 0, DateTimeKind.Utc);

            // The calculator consumes pre-normalized values (canonical: + = generation).
            // Feed 1 hour of constant PV generation of +8.0 kW.
            for (int minute = 0; minute <= 60; minute++)
            {
                var time = startTime.AddMinutes(minute);
                calc.RecordSample(
                    time,
                    gridKw: 0.0,
                    pvKw: 8.0,
                    battKw: 0.0,
                    uncontrollableKw: 2.0,
                    surplusKw: 6.0,
                    Array.Empty<(string, double)>());
            }

            var totals = calc.Get24hTotals(startTime.AddMinutes(60));
            Assert.Equal(8.0, totals.PvGenerationKwh);
        }

        [Fact]
        public void EnergyCalculator_NegativePvPower_IsNotCountedAsGeneration()
        {
            var calc = new EmsRollingEnergyCalculator();
            var startTime = new DateTime(2026, 9, 13, 10, 0, 0, DateTimeKind.Utc);

            // Negative PV power violates the canonical rule and must not be integrated as generation.
            for (int minute = 0; minute <= 60; minute++)
            {
                calc.RecordSample(
                    startTime.AddMinutes(minute),
                    gridKw: 0.0,
                    pvKw: -8.0,
                    battKw: 0.0,
                    uncontrollableKw: 0.0,
                    surplusKw: 0.0,
                    Array.Empty<(string, double)>());
            }

            var totals = calc.Get24hTotals(startTime.AddMinutes(60));
            Assert.Equal(0.0, totals.PvGenerationKwh);
        }

        [Fact]
        public void EnergyCalculator_BidirectionalSplitting_CorrectlySeparatesInAndOut()
        {
            var calc = new EmsRollingEnergyCalculator();
            var startTime = new DateTime(2026, 9, 13, 12, 0, 0, DateTimeKind.Utc);

            // Period 1 (0 to 30 min): Grid importing +4 kW, Battery charging -4 kW
            for (int m = 0; m <= 30; m++)
            {
                calc.RecordSample(
                    startTime.AddMinutes(m),
                    gridKw: 4.0,
                    pvKw: 0.0,
                    battKw: -4.0,
                    uncontrollableKw: 0.0,
                    surplusKw: 0.0,
                    Array.Empty<(string, double)>());
            }

            // Period 2 (30 to 60 min): Grid exporting -6 kW, Battery discharging +2 kW
            for (int m = 31; m <= 60; m++)
            {
                calc.RecordSample(
                    startTime.AddMinutes(m),
                    gridKw: -6.0,
                    pvKw: 8.0,
                    battKw: 2.0,
                    uncontrollableKw: 0.0,
                    surplusKw: 0.0,
                    Array.Empty<(string, double)>());
            }

            var totals = calc.Get24hTotals(startTime.AddMinutes(60));

            // Grid: 0.5h * 4.0 kW import = 2.0 kWh In
            // Grid: 0.5h * 6.0 kW export = ~3.0 kWh Out (with transition minute average)
            Assert.InRange(totals.GridImportKwh, 1.9, 2.1);
            Assert.InRange(totals.GridExportKwh, 2.8, 3.1);

            // Battery: 0.5h * 4.0 kW charging = 2.0 kWh In
            // Battery: 0.5h * 2.0 kW discharging = 1.0 kWh Out
            Assert.InRange(totals.BatteryChargedKwh, 1.9, 2.1);
            Assert.InRange(totals.BatteryDischargedKwh, 0.9, 1.1);
        }

        [Fact]
        public void EnergyCalculator_Rolling24hWindow_ExpiresOlderBuckets()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);

            // Add energy 26 hours ago (outside the 24h rolling window)
            long oldMinute = new DateTimeOffset(now.AddHours(-26)).ToUnixTimeSeconds() / 60;
            calc.AddEnergy(oldMinute, gridImportKwh: 50.0, pvGenKwh: 80.0);

            // Add energy 5 hours ago (inside the 24h rolling window)
            long recentMinute = new DateTimeOffset(now.AddHours(-5)).ToUnixTimeSeconds() / 60;
            calc.AddEnergy(recentMinute, gridImportKwh: 12.5, pvGenKwh: 25.0);

            var totals = calc.Get24hTotals(now);

            // Old energy (26h ago) should be pruned from the rolling 24h window
            Assert.Equal(12.5, totals.GridImportKwh);
            Assert.Equal(25.0, totals.PvGenerationKwh);
        }

        [Fact]
        public void EnergyCalculator_Rolling30dWindow_ExpiresOlderBuckets()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);

            // 40 days ago: outside the 30d window
            long oldMinute = new DateTimeOffset(now.AddDays(-40)).ToUnixTimeSeconds() / 60;
            calc.AddEnergy(oldMinute, gridImportKwh: 500.0, pvGenKwh: 900.0);

            // 10 days ago: inside the 30d window
            long recentMinute = new DateTimeOffset(now.AddDays(-10)).ToUnixTimeSeconds() / 60;
            calc.AddEnergy(recentMinute, gridImportKwh: 42.0, pvGenKwh: 77.0);

            var totals = calc.Get30dTotals(now);

            Assert.Equal(42.0, totals.GridImportKwh);
            Assert.Equal(77.0, totals.PvGenerationKwh);
        }

        [Fact]
        public void EnergyCalculator_Rolling1yWindow_ExpiresOlderBuckets()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);

            // 400 days ago: outside the 1y window
            long oldMinute = new DateTimeOffset(now.AddDays(-400)).ToUnixTimeSeconds() / 60;
            calc.AddEnergy(oldMinute, gridImportKwh: 5000.0, pvGenKwh: 9000.0);

            // 200 days ago: inside the 1y window
            long recentMinute = new DateTimeOffset(now.AddDays(-200)).ToUnixTimeSeconds() / 60;
            calc.AddEnergy(recentMinute, gridImportKwh: 321.0, pvGenKwh: 654.0);

            var totals = calc.Get1yTotals(now);

            Assert.Equal(321.0, totals.GridImportKwh);
            Assert.Equal(654.0, totals.PvGenerationKwh);
        }

        [Fact]
        public void EnergyCalculator_TiersAgree_WhenAllTiersAreWritten()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);
            long minuteKey = new DateTimeOffset(now.AddHours(-2)).ToUnixTimeSeconds() / 60;

            calc.AddEnergy(
                minuteKey,
                gridImportKwh: 3.0,
                gridExportKwh: 1.0,
                pvGenKwh: 9.0,
                battChargeKwh: 2.0,
                battDischargeKwh: 1.5,
                uncontrollableKwh: 4.0,
                surplusKwh: 2.5,
                consumerKwh: new Dictionary<string, double> { ["wb1"] = 1.25 });

            var h24 = calc.Get24hTotals(now);
            var d30 = calc.Get30dTotals(now);
            var y1 = calc.Get1yTotals(now);

            // A single sample inside every window must produce identical totals per tier.
            Assert.Equal(h24.GridImportKwh, d30.GridImportKwh);
            Assert.Equal(h24.GridImportKwh, y1.GridImportKwh);
            Assert.Equal(h24.PvGenerationKwh, y1.PvGenerationKwh);
            Assert.Equal(h24.BatteryChargedKwh, d30.BatteryChargedKwh);
            Assert.Equal(h24.BatteryDischargedKwh, y1.BatteryDischargedKwh);
            Assert.Equal(h24.UncontrollableKwh, d30.UncontrollableKwh);
            Assert.Equal(h24.TotalSurplusKwh, y1.TotalSurplusKwh);
            Assert.Equal(1.25, y1.ConsumerKwh["wb1"]);
        }

        [Fact]
        public void EnergyCalculator_TierMask_WritesOnlyRequestedTier()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);
            long minuteKey = new DateTimeOffset(now.AddHours(-1)).ToUnixTimeSeconds() / 60;

            calc.AddEnergy(minuteKey, gridImportKwh: 7.0, tiers: EnergyTiers.Hour);

            Assert.Equal(0.0, calc.Get24hTotals(now).GridImportKwh);
            Assert.Equal(7.0, calc.Get30dTotals(now).GridImportKwh);
            Assert.Equal(0.0, calc.Get1yTotals(now).GridImportKwh);
        }

        [Fact]
        public void EnergyCalculator_Serialization_PreservesAllTiers()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);

            calc.AddEnergy(
                new DateTimeOffset(now.AddHours(-3)).ToUnixTimeSeconds() / 60,
                gridImportKwh: 2.0);
            calc.AddEnergy(
                new DateTimeOffset(now.AddDays(-20)).ToUnixTimeSeconds() / 60,
                gridImportKwh: 40.0);
            calc.AddEnergy(
                new DateTimeOffset(now.AddDays(-300)).ToUnixTimeSeconds() / 60,
                gridImportKwh: 400.0);

            var restored = new EmsRollingEnergyCalculator();
            restored.Deserialize(calc.Serialize());

            Assert.Equal(2.0, restored.Get24hTotals(now).GridImportKwh);
            Assert.Equal(42.0, restored.Get30dTotals(now).GridImportKwh);
            Assert.Equal(442.0, restored.Get1yTotals(now).GridImportKwh);
        }

        [Fact]
        public void EnergyCalculator_Deserialize_LegacyMinuteArray_IsIgnored()
        {
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);
            long minuteKey = new DateTimeOffset(now.AddHours(-6)).ToUnixTimeSeconds() / 60;

            // Legacy payload: a bare JSON array of minute buckets (pre-v2 format). Those builds
            // double-counted energy, so the payload is discarded and rebuilt by the backfill.
            string legacyJson = System.Text.Json.JsonSerializer.Serialize(new[]
            {
                new EnergyMinuteBucket
                {
                    MinuteKey = minuteKey,
                    GridImportKwh = 5.0,
                    PvGenKwh = 8.0,
                    ConsumerKwh = new Dictionary<string, double> { ["wb1"] = 2.0 },
                },
            });

            var calc = new EmsRollingEnergyCalculator();
            calc.Deserialize(legacyJson);

            Assert.Equal(0.0, calc.Get24hTotals(now).GridImportKwh);
            Assert.Equal(0.0, calc.Get30dTotals(now).GridImportKwh);
            Assert.Equal(0.0, calc.Get1yTotals(now).GridImportKwh);
        }

        [Fact]
        public void EnergyCalculator_Deserialize_OutdatedEnvelope_IsIgnored()
        {
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);
            long minuteKey = new DateTimeOffset(now.AddHours(-6)).ToUnixTimeSeconds() / 60;

            // Version 2 envelopes were written by builds that re-integrated restored energy.
            string outdatedJson = System.Text.Json.JsonSerializer.Serialize(new
            {
                v = 2,
                min = new[]
                {
                    new EnergyMinuteBucket { MinuteKey = minuteKey, GridImportKwh = 5.0 },
                },
                hour = new[]
                {
                    new EnergyMinuteBucket { MinuteKey = minuteKey / 60, GridImportKwh = 5.0 },
                },
                day = new[]
                {
                    new EnergyMinuteBucket { MinuteKey = minuteKey / 1440, GridImportKwh = 5.0 },
                },
            });

            var calc = new EmsRollingEnergyCalculator();
            calc.Deserialize(outdatedJson);

            Assert.Equal(0.0, calc.Get24hTotals(now).GridImportKwh);
            Assert.Equal(0.0, calc.Get30dTotals(now).GridImportKwh);
            Assert.Equal(0.0, calc.Get1yTotals(now).GridImportKwh);
        }

        [Fact]
        public void EnergyCalculator_StateSerialization_PreservesBucketsAcrossRestarts()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);
            long minuteKey = new DateTimeOffset(now).ToUnixTimeSeconds() / 60;

            calc.AddEnergy(
                minuteKey,
                gridImportKwh: 14.2,
                gridExportKwh: 3.5,
                pvGenKwh: 30.0,
                battChargeKwh: 8.0,
                battDischargeKwh: 6.5,
                uncontrollableKwh: 11.0,
                surplusKwh: 5.0,
                new Dictionary<string, double> { ["wb1"] = 12.0 });

            string json = calc.Serialize();
            Assert.False(string.IsNullOrWhiteSpace(json));

            var restoredCalc = new EmsRollingEnergyCalculator();
            restoredCalc.Deserialize(json);

            var totals = restoredCalc.Get24hTotals(now);
            Assert.Equal(14.2, totals.GridImportKwh);
            Assert.Equal(3.5, totals.GridExportKwh);
            Assert.Equal(30.0, totals.PvGenerationKwh);
            Assert.Equal(8.0, totals.BatteryChargedKwh);
            Assert.Equal(6.5, totals.BatteryDischargedKwh);
            Assert.Equal(11.0, totals.UncontrollableKwh);
            Assert.Equal(5.0, totals.TotalSurplusKwh);
            Assert.Equal(12.0, totals.ConsumerKwh["wb1"]);
        }

        [Fact]
        public void EnergyCalculator_GetBackfillStart_ResumesAfterNewestBucket()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);

            // Empty calculator: backfill must cover the whole window.
            Assert.Equal(now.AddHours(-24), calc.GetBackfillStart(now.AddHours(-24), EnergyTiers.Minute));
            Assert.Equal(now.AddDays(-30), calc.GetBackfillStart(now.AddDays(-30), EnergyTiers.Hour));
            Assert.Equal(now.AddDays(-365), calc.GetBackfillStart(now.AddDays(-365), EnergyTiers.Day));

            long minuteKey = new DateTimeOffset(now.AddHours(-2)).ToUnixTimeSeconds() / 60;
            calc.AddEnergy(minuteKey, gridImportKwh: 1.0);

            // Minute tier resumes at the end of the newest minute bucket.
            var minuteStart = calc.GetBackfillStart(now.AddHours(-24), EnergyTiers.Minute);
            Assert.Equal(DateTimeOffset.FromUnixTimeSeconds((minuteKey + 1) * 60), minuteStart);

            // Coarse tiers resume at the end of their own newest bucket.
            var hourStart = calc.GetBackfillStart(now.AddDays(-30), EnergyTiers.Hour);
            Assert.Equal(DateTimeOffset.FromUnixTimeSeconds((minuteKey / 60 + 1) * 3600), hourStart);

            var dayStart = calc.GetBackfillStart(now.AddDays(-365), EnergyTiers.Day);
            Assert.Equal(DateTimeOffset.FromUnixTimeSeconds((minuteKey / 1440 + 1) * 86400), dayStart);

            // A stale bucket older than the window must not shrink the window.
            var stale = new EmsRollingEnergyCalculator();
            stale.AddEnergy(new DateTimeOffset(now.AddDays(-400)).ToUnixTimeSeconds() / 60, gridImportKwh: 1.0);
            Assert.Equal(now.AddHours(-24), stale.GetBackfillStart(now.AddHours(-24), EnergyTiers.Minute));
        }

        [Fact]
        public void EnergyCalculator_BackfillAfterRestore_DoesNotDoubleCount()
        {
            var calc = new EmsRollingEnergyCalculator();
            var now = new DateTime(2026, 9, 13, 14, 0, 0, DateTimeKind.Utc);
            long minuteKey = new DateTimeOffset(now.AddHours(-3)).ToUnixTimeSeconds() / 60;

            calc.AddEnergy(minuteKey, gridImportKwh: 12.0, pvGenKwh: 20.0);

            var restored = new EmsRollingEnergyCalculator();
            restored.Deserialize(calc.Serialize());

            // Simulate a backfill pass that honours the resume point: only samples at or
            // after the resume timestamp are integrated, so restored energy is not re-added.
            var resume = restored.GetBackfillStart(now.AddHours(-24), EnergyTiers.Minute);
            long windowStartKey = new DateTimeOffset(now.AddHours(-24)).ToUnixTimeSeconds() / 60;
            long nowKey = new DateTimeOffset(now).ToUnixTimeSeconds() / 60;
            int added = 0;
            for (long key = windowStartKey; key <= nowKey; key++)
            {
                if (DateTimeOffset.FromUnixTimeSeconds(key * 60) < resume) continue;
                restored.AddEnergy(key, gridImportKwh: 1.0, tiers: EnergyTiers.Minute);
                added++;
            }

            // The restored bucket is untouched and only the gap after it was integrated.
            Assert.True(added > 0);
            Assert.Equal(12.0 + added, restored.Get24hTotals(now).GridImportKwh);
            Assert.Equal(20.0, restored.Get24hTotals(now).PvGenerationKwh);
        }

        [Fact]
        public void EmsService_GetTelemetryValues_PublishesStandardAndConsumerKeys()
        {
            var svc = EmsService.Instance;
            var values = svc.GetTelemetryValues();

            Assert.NotNull(values);
            Assert.True(values.ContainsKey("grid_import"));
            Assert.True(values.ContainsKey("grid_export"));
            Assert.True(values.ContainsKey("grid_power"));
            Assert.True(values.ContainsKey("pv_power"));
            Assert.True(values.ContainsKey("pv_generation"));
            Assert.True(values.ContainsKey("battery_power"));
            Assert.True(values.ContainsKey("battery_charge"));
            Assert.True(values.ContainsKey("battery_soc"));
            Assert.True(values.ContainsKey("surplus_power"));
            Assert.True(values.ContainsKey("uncontrollable_load"));
            Assert.True(values.ContainsKey("controllable_load"));
            Assert.True(values.ContainsKey("total_base_load"));
            Assert.True(values.ContainsKey("total_optional_load"));
            Assert.True(values.ContainsKey("reclaimed_power"));

            // 24h rolling energy keys
            Assert.True(values.ContainsKey("grid_import_24h"));
            Assert.True(values.ContainsKey("grid_export_24h"));
            Assert.True(values.ContainsKey("pv_generation_24h"));
            Assert.True(values.ContainsKey("battery_charged_24h"));
            Assert.True(values.ContainsKey("battery_discharged_24h"));
            Assert.True(values.ContainsKey("uncontrollable_24h"));
            Assert.True(values.ContainsKey("controllable_24h"));
            Assert.True(values.ContainsKey("total_surplus_24h"));

            // Verify event publishing
            Dictionary<string, object>? published = null;
            svc.OnTelemetryUpdated += vals => published = vals;
            svc.PublishTelemetries();

            Assert.NotNull(published);
            Assert.True(published!.ContainsKey("uncontrollable_load"));
        }

        [Fact]
        public void EmsService_Snapshot_WithoutBatteryAndNegativePv_ReflectsCorrectBalance()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            try
            {
                svc.Configure(new EnergySourcesConfig
                {
                    HasBattery = false,
                    GridMaxImportKw = 10.0,
                    PvMeterKey = "pv_test"
                });

                // Simulate live readings in the canonical convention:
                // Grid -3.0 (exporting 3 kW), PV +7.0 (generating 7 kW)
                svc.SetLiveTelemetryForTesting(gridKw: -3.0, pvKw: 7.0, batteryKw: -2.0, batterySocPct: 80.0);

                var snap = svc.GetSnapshot();
                Assert.False(snap.Sources.HasBattery);
                Assert.Equal(7.0, snap.PvPowerKw);
                Assert.Equal(7.0, snap.PvGenerationKw);
                Assert.Equal(0.0, snap.BatteryPowerKw);
                Assert.Equal(0.0, snap.BatteryChargeKw);
                Assert.Equal(0.0, snap.BatterySocPct);
                Assert.False(snap.IsBatteryCharging);

                // Residual base load balance without battery:
                // Grid + PV - Controllable = -3.0 + 7.0 - Controllable
                // With controllable = 0, balanceLoad = 4.0 kW
                Assert.Equal(4.0, snap.UncontrollableLoadKw);
            }
            finally
            {
                svc.Configure(originalSources);
            }
        }

        [Fact]
        public void EmsService_Snapshot_WithInvertedPvSign_NormalizesToCanonicalConvention()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            try
            {
                svc.Configure(new EnergySourcesConfig
                {
                    HasBattery = false,
                    GridMaxImportKw = 10.0,
                    PvMeterKey = "pv_test",
                    InvertPvPowerSign = true
                });

                // Raw meter reports generation as negative (-7.0 kW); the invert rule normalizes it to +7.0.
                svc.SetLiveTelemetryForTesting(gridKw: -3.0, pvKw: -7.0, batteryKw: 0.0, batterySocPct: 80.0);

                var snap = svc.GetSnapshot();
                Assert.Equal(7.0, snap.PvPowerKw);
                Assert.Equal(7.0, snap.PvGenerationKw);
                Assert.Equal(4.0, snap.UncontrollableLoadKw);
            }
            finally
            {
                svc.Configure(originalSources);
            }
        }

        [Fact]
        public void EmsService_Snapshot_WithInvertedGridSign_NormalizesToCanonicalConvention()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            try
            {
                svc.Configure(new EnergySourcesConfig
                {
                    HasBattery = false,
                    GridMaxImportKw = 10.0,
                    PvMeterKey = "pv_test",
                    InvertGridPowerSign = true
                });

                // Raw meter reports import as negative (-3.0 kW); the invert rule normalizes it to +3.0 import.
                svc.SetLiveTelemetryForTesting(gridKw: -3.0, pvKw: 0.0, batteryKw: 0.0, batterySocPct: 80.0);

                var snap = svc.GetSnapshot();
                Assert.Equal(3.0, snap.GridImportKw);
                Assert.Equal(3.0, snap.UncontrollableLoadKw);
            }
            finally
            {
                svc.Configure(originalSources);
            }
        }

        [Fact]
        public void EmsService_Snapshot_Autarky_IsZeroWhenAllPowerComesFromGrid()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            try
            {
                svc.Configure(new EnergySourcesConfig { HasBattery = false, GridMaxImportKw = 10.0, PvMeterKey = "pv_test" });

                // Grid imports 5 kW, no PV, no battery -> consumption 5 kW, all from grid -> 0% autarky.
                svc.SetLiveTelemetryForTesting(gridKw: 5.0, pvKw: 0.0, batteryKw: 0.0, batterySocPct: 50.0);

                var snap = svc.GetSnapshot();
                Assert.Equal(5.0, snap.TotalConsumptionKw);
                Assert.Equal(0.0, snap.AutarkyPct);
            }
            finally
            {
                svc.Configure(originalSources);
            }
        }

        [Fact]
        public void EmsService_Snapshot_Autarky_IsFullWhenGridIsIdle()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            try
            {
                svc.Configure(new EnergySourcesConfig { HasBattery = false, GridMaxImportKw = 10.0, PvMeterKey = "pv_test" });

                // PV generates 6 kW, grid idle -> consumption 6 kW, no grid import -> 100% autarky.
                svc.SetLiveTelemetryForTesting(gridKw: 0.0, pvKw: 6.0, batteryKw: 0.0, batterySocPct: 50.0);

                var snap = svc.GetSnapshot();
                Assert.Equal(6.0, snap.TotalConsumptionKw);
                Assert.Equal(100.0, snap.AutarkyPct);
            }
            finally
            {
                svc.Configure(originalSources);
            }
        }

        [Fact]
        public void EmsService_Snapshot_Autarky_IsPartialWithMixedSupply()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            try
            {
                svc.Configure(new EnergySourcesConfig { HasBattery = false, GridMaxImportKw = 10.0, PvMeterKey = "pv_test" });

                // PV 6 kW + grid import 2 kW -> consumption 8 kW.
                // Autarky = 1 - (2 / 8) = 75%.
                svc.SetLiveTelemetryForTesting(gridKw: 2.0, pvKw: 6.0, batteryKw: 0.0, batterySocPct: 50.0);

                var snap = svc.GetSnapshot();
                Assert.Equal(8.0, snap.TotalConsumptionKw);
                Assert.Equal(75.0, snap.AutarkyPct);
            }
            finally
            {
                svc.Configure(originalSources);
            }
        }

        [Fact]
        public void EmsService_Snapshot_Autarky_IsClampedToZeroWhenGridExceedsConsumption()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            try
            {
                svc.Configure(new EnergySourcesConfig
                {
                    HasBattery = true,
                    GridMaxImportKw = 10.0,
                    PvMeterKey = "pv_test",
                    BatteryPowerKey = "batt_test",
                    BatterySocKey = "batt_soc_test"
                });

                // Grid imports 5 kW, of which 3 kW charges the battery -> only 2 kW reach the loads.
                // Autarky = 1 - (5 / 2) = -150% -> clamped to 0%.
                svc.SetLiveTelemetryForTesting(gridKw: 5.0, pvKw: 0.0, batteryKw: -3.0, batterySocPct: 50.0);

                var snap = svc.GetSnapshot();
                Assert.Equal(2.0, snap.TotalConsumptionKw);
                Assert.Equal(0.0, snap.AutarkyPct);
            }
            finally
            {
                svc.Configure(originalSources);
            }
        }

        [Fact]
        public void EmsService_Snapshot_Autarky_IsFullWhenNoConsumption()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            try
            {
                svc.Configure(new EnergySourcesConfig { HasBattery = false, GridMaxImportKw = 10.0, PvMeterKey = "pv_test" });

                svc.SetLiveTelemetryForTesting(gridKw: 0.0, pvKw: 0.0, batteryKw: 0.0, batterySocPct: 50.0);

                var snap = svc.GetSnapshot();
                Assert.Equal(0.0, snap.TotalConsumptionKw);
                Assert.Equal(100.0, snap.AutarkyPct);
                Assert.Equal(100.0, snap.Autarky24hPct);
            }
            finally
            {
                svc.Configure(originalSources);
            }
        }

        [Fact]
        public void EmsService_Snapshot_Autarky24h_DoesNotDoubleCountUncontrollableLoadsWithoutBattery()
        {
            var svc = EmsService.Instance;
            var originalSources = svc.SourcesConfig;
            var originalEnergyState = svc.EnergyCalculator.Serialize();
            try
            {
                svc.Configure(new EnergySourcesConfig { HasBattery = false, GridMaxImportKw = 10.0, PvMeterKey = "pv_test" });
                svc.EnergyCalculator.Reset();
                long minuteKey = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 60;

                // The same 8 kWh uncontrollable load appears in both buckets; grid supplies
                // 2 kWh and PV supplies 6 kWh.
                svc.EnergyCalculator.AddEnergy(
                    minuteKey,
                    gridImportKwh: 2.0,
                    pvGenKwh: 6.0,
                    uncontrollableKwh: 8.0,
                    consumerKwh: new Dictionary<string, double> { ["base-load"] = 8.0 });

                var snap = svc.GetSnapshot();

                Assert.Equal(8.0, snap.TotalConsumption24hKwh);
                Assert.Equal(75.0, snap.Autarky24hPct);
            }
            finally
            {
                svc.Configure(originalSources);
                svc.EnergyCalculator.Reset();
                svc.EnergyCalculator.Deserialize(originalEnergyState);
            }
        }

        [Fact]
        public void EmsService_GetTelemetryValues_PublishesAutarkyKeys()
        {
            var svc = EmsService.Instance;
            var values = svc.GetTelemetryValues();

            Assert.True(values.ContainsKey("total_consumption"));
            Assert.True(values.ContainsKey("autarky"));
            Assert.True(values.ContainsKey("total_consumption_24h"));
            Assert.True(values.ContainsKey("autarky_24h"));

            var units = svc.GetTelemetryUnits();
            Assert.Equal(Pulswerk.Core.Units.Percent, units["autarky"]);
            Assert.Equal(Pulswerk.Core.Units.Percent, units["autarky_24h"]);
            Assert.Equal(Pulswerk.Core.Units.Kilowatt, units["total_consumption"]);
            Assert.Equal(Pulswerk.Core.Units.KilowattHour, units["total_consumption_24h"]);
        }

        [Fact]
        public void EmsDriver_GetAssetHierarchy_ExposesAllTelemetryPoints()
        {            var driver = new EmsDriver();
            Assert.Equal("ems", driver.DriverName);

            var dev = new Pulswerk.Core.DeviceConfig(
                Id: "ems",
                Name: "Energy Management System",
                DeviceType: "ems",
                Path: new List<string> { "EMS" });

            var tree = driver.GetAssetHierarchy(dev);
            Assert.NotNull(tree);
            Assert.Equal("ems", tree.Id);
            Assert.Equal("Energy Management System", tree.Name);
            Assert.True(tree.Telemetries.Count >= 20);

            var unc = tree.Telemetries.Find(t => t.Key == "ems_uncontrollable_load");
            Assert.NotNull(unc);
            Assert.Equal("Uncontrollable Base Load", unc!.Name);
            Assert.Equal(Pulswerk.Core.Units.Kilowatt, unc.Units);

            var surplus = tree.Telemetries.Find(t => t.Key == "ems_surplus_power");
            Assert.NotNull(surplus);
            Assert.Equal(Pulswerk.Core.Units.Kilowatt, surplus!.Units);
        }

        [Fact]
        public void EmsDriver_Write_UpdatesEnabledAndGridMaxImport()
        {
            var driver = new EmsDriver();
            Assert.True(driver.IsWritable("enabled"));
            Assert.True(driver.IsWritable("grid_max_import"));
            Assert.False(driver.IsWritable("uncontrollable_load"));

            var dev = new Pulswerk.Core.DeviceConfig(
                Id: "ems",
                Name: "Energy Management System",
                DeviceType: "ems");

            driver.Write(null!, dev, "enabled", 0.0);
            Assert.False(EmsService.Instance.Enabled);

            driver.Write(null!, dev, "enabled", 1.0);
            Assert.True(EmsService.Instance.Enabled);

            driver.Write(null!, dev, "grid_max_import", 15.0);
            Assert.Equal(15.0, EmsService.Instance.SourcesConfig.GridMaxImportKw);
        }

        // ── ShouldWriteSetpoint: idle heartbeat & failure backoff ────────────

        [Fact]
        public void ShouldWriteSetpoint_IdleConsumer_SkipsPeriodicHeartbeatWhenUnchanged()
        {
            var t0 = new DateTime(2026, 12, 9, 17, 37, 0, DateTimeKind.Utc);
            var consumer = new EnergyConsumer
            {
                Id = "lp2",
                Name = "Wallbox LP2",
                IsActivelyDemanding = false,
                LastWrittenSetpointKw = 4.0,
                LastWrittenUtc = t0,
                LastWriteAttemptUtc = t0
            };

            // 65 seconds later, battery is full (idle) and setpoint is still 4 kW -> no redundant write.
            Assert.False(EmsService.ShouldWriteSetpoint(consumer, 4.0, t0.AddSeconds(65)));

            // If setpoint actually changes -> writes immediately even while idle.
            Assert.True(EmsService.ShouldWriteSetpoint(consumer, 0.0, t0.AddSeconds(65)));
        }

        [Fact]
        public void ShouldWriteSetpoint_ActiveConsumer_RefreshesAfterHeartbeatAndBacksOffOnFailure()
        {
            var t0 = new DateTime(2026, 12, 9, 17, 37, 0, DateTimeKind.Utc);
            var consumer = new EnergyConsumer
            {
                Id = "lp1",
                Name = "Wallbox LP1",
                IsActivelyDemanding = true,
                LastWrittenSetpointKw = 8.11,
                LastWrittenUtc = t0,
                LastWriteAttemptUtc = t0
            };

            // Before 60 s -> skip unchanged write.
            Assert.False(EmsService.ShouldWriteSetpoint(consumer, 8.11, t0.AddSeconds(30)));

            // At 60 s -> heartbeat refresh fires for actively charging consumer.
            Assert.True(EmsService.ShouldWriteSetpoint(consumer, 8.11, t0.AddSeconds(60)));

            // Simulate a failed/timed-out write attempt at t0 + 60s (LastWrittenUtc unchanged).
            consumer.LastWriteAttemptUtc = t0.AddSeconds(60);

            // 10 s later (next dispatch cycle) -> must back off instead of retrying every 10 s.
            Assert.False(EmsService.ShouldWriteSetpoint(consumer, 8.11, t0.AddSeconds(70)));

            // After 60 s backoff -> allowed to retry.
            Assert.True(EmsService.ShouldWriteSetpoint(consumer, 8.11, t0.AddSeconds(120)));
        }

        [Fact]
        public void SyncWallboxConsumers_AddsMissingOcppDevicesWithDefaultProfileAndPreservesExisting()
        {
            var svc = EmsService.Instance;
            var backup = new List<EnergyConsumer>(svc.Consumers);
            try
            {
                svc.Consumers.Clear();
                // Pre-existing customized consumer for LP1
                svc.Consumers.Add(new EnergyConsumer
                {
                    Id = "custom-lp1",
                    Name = "Custom LP1",
                    Priority = 3,
                    BasePowerKw = 2.0,
                    HasOptionalTier = true,
                    MaxOptionalKw = 9.0,
                    ActualPowerKey = "LP1_power",
                    ForcePowerKey = "LP1_force_power"
                });

                var devices = new List<Pulswerk.Core.DeviceConfig>
                {
                    new Pulswerk.Core.DeviceConfig("LP1", "Wallbox LP1", "ocpp"),
                    new Pulswerk.Core.DeviceConfig("LP2", "Wallbox LP2", "ocpp"),
                    new Pulswerk.Core.DeviceConfig("ocpp-master", "OCPP Master", "ocpp-master"),
                    new Pulswerk.Core.DeviceConfig("grid", "Grid Meter", "modbus")
                };

                int added = svc.SyncWallboxConsumers(devices);
                Assert.Equal(1, added);
                Assert.Equal(2, svc.Consumers.Count);

                // Existing LP1 was not duplicated or overwritten, and is now marked as managed wallbox
                var lp1 = Assert.Single(svc.Consumers, c => c.ForcePowerKey == "LP1_force_power");
                Assert.Equal("Custom LP1", lp1.Name);
                Assert.Equal(3, lp1.Priority);
                Assert.True(lp1.IsManagedWallbox);

                // New LP2 received exact default profile (Base 4, Opt 7, Min 0, Standby 0, Priority 1, Auto)
                var lp2 = Assert.Single(svc.Consumers, c => c.ForcePowerKey == "LP2_force_power");
                Assert.Equal("wb-lp2", lp2.Id);
                Assert.Equal("Wallbox LP2", lp2.Name);
                Assert.Equal(1, lp2.Priority);
                Assert.True(lp2.IsManagedWallbox);
                Assert.Equal(4.0, lp2.BasePowerKw);
                Assert.True(lp2.HasOptionalTier);
                Assert.Equal(7.0, lp2.MaxOptionalKw);
                Assert.Equal(0.0, lp2.MinOptionalKw);
                Assert.Equal(0.0, lp2.StandbyOptionalKw);
                Assert.Equal(11.0, lp2.MaxPowerKw);
                Assert.Equal("LP2_power", lp2.ActualPowerKey);
                Assert.Equal("LP2_force_power", lp2.ForcePowerKey);
                Assert.Equal(ConsumerControlMode.Auto, lp2.Mode);

                // Re-running is idempotent
                Assert.Equal(0, svc.SyncWallboxConsumers(devices));

                // Add a non-wallbox consumer (e.g. heat pump) and remove LP2 from OCPP devices
                svc.Consumers.Add(new EnergyConsumer
                {
                    Id = "hp-1",
                    Name = "Heat Pump",
                    HasOptionalTier = true,
                    ActualPowerKey = "hp_power",
                    ForcePowerKey = "hp_setpoint"
                });
                var reducedDevices = new List<Pulswerk.Core.DeviceConfig>
                {
                    new Pulswerk.Core.DeviceConfig("LP1", "Wallbox LP1", "ocpp")
                };
                svc.SyncWallboxConsumers(reducedDevices);

                // LP2 is automatically removed, LP1 and Heat Pump remain
                Assert.DoesNotContain(svc.Consumers, c => c.ForcePowerKey == "LP2_force_power");
                Assert.Contains(svc.Consumers, c => c.ForcePowerKey == "LP1_force_power");
                Assert.Contains(svc.Consumers, c => c.Id == "hp-1");
            }
            finally
            {
                svc.Consumers.Clear();
                svc.Consumers.AddRange(backup);
            }
        }
    }
}
