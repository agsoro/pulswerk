// DatexJsonMapperTests.cs – AFIR mandatory-field validation (FA-2.4 / AK-5)
// and JSON payload shape. Field names come from the mapper's centralised
// DatexJsonFieldNames (⚠ profile itself not schema-verified, see mapper header).
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Pulswerk.Core;
using Xunit;

namespace Pulswerk.Afir.Tests
{
    public class DatexJsonMapperTests
    {
        private static DatexJsonMapper NewMapper() => new("DE-PULSWERK-CPO");

        private static readonly DateTimeOffset T =
            new(2026, 3, 1, 12, 30, 0, TimeSpan.Zero);

        // Required-init members cannot use `with`, so points missing one field are
        // rebuilt explicitly. This helper makes a complete point except MaxPowerKw=0.
        private static AfirChargingPointStatic MakeBrokenPower(string id) => new()
        {
            ChargingPointId = id,
            StationId = "DE-PUL-STATION-1",
            CountryCode = "DE",
            Longitude = 13.405,
            Latitude = 52.52,
            MaxPowerKw = 0,
            ConnectorType = AfirConnectorType.Type2,
            OpeningHours = "24/7",
            PaymentMethods = new[] { "contactless" }
        };

        private static AfirChargingPointStatic CompletePoint(string id = "DE-PUL-E1") => new()
        {
            ChargingPointId = id,
            StationId = "DE-PUL-STATION-1",
            CountryCode = "DE",
            Longitude = 13.405,
            Latitude = 52.52,
            MaxPowerKw = 22.0,
            ConnectorType = AfirConnectorType.Type2,
            OpeningHours = "24/7",
            PaymentMethods = new[] { "contactless" },
            AdhocItemPrice = "0.49",
            PayAtStation = true
        };

        // ── Static publication ────────────────────────────────────────────────

        [Fact]
        public void Build_Static_CompletePoint_IsIncludedAndEmitsJson()
        {
            var mapper = NewMapper();

            var result = mapper.Build(
                AfirPublicationKind.Static, T,
                new[] { CompletePoint() }, Array.Empty<AfirChargingPointDynamic>());

            Assert.Equal(DatexContentTypes.Json, result.ContentType);
            Assert.Empty(result.DroppedPoints);
            Assert.Equal(1, result.IncludedPointCount);

            // Valid JSON, publication wrapper + charging point id present.
            using var doc = JsonDocument.Parse(result.Content);
            Assert.Contains("aegiChargingStationPublication", result.Content);
            Assert.Contains("DE-PUL-E1", result.Content);
            Assert.Contains("type2", result.Content);        // connector mapping
            Assert.Equal(JsonValueKind.Object, doc.RootElement.ValueKind);
        }

        [Fact]
        public void Build_Static_GroupsPointsByStation()
        {
            var mapper = NewMapper();
            var a = CompletePoint("DE-PUL-E1");
            // (b shares station 1 already; c is rebuilt with a different station id)
            var b = CompletePoint("DE-PUL-E2");
            var c = new AfirChargingPointStatic
            {
                ChargingPointId = "DE-PUL-E3", StationId = "DE-PUL-STATION-2", CountryCode = "DE",
                Longitude = 13.405, Latitude = 52.52, MaxPowerKw = 22.0,
                ConnectorType = AfirConnectorType.Type2, OpeningHours = "24/7",
                PaymentMethods = new[] { "contactless" }
            };

            var result = mapper.Build(AfirPublicationKind.Static, T, new[] { a, b, c }, Array.Empty<AfirChargingPointDynamic>());

            Assert.Equal(3, result.IncludedPointCount);

            using var doc = JsonDocument.Parse(result.Content);
            var stations = doc.RootElement
                .GetProperty("aegiChargingStationPublication")
                .GetProperty("chargingStations")
                .GetProperty("chargingStation");
            // Two distinct stations.
            Assert.Equal(2, stations.GetArrayLength());
        }

        [Fact]
        public void Build_Static_MissingPower_DropsPointWithChargePointId()
        {
            // FA-2.4 / AK-5: a point with a missing mandatory field is NOT sent and
            // is reported together with its charge point id.
            var mapper = NewMapper();
            var broken = MakeBrokenPower("DE-PUL-BAD");

            var result = mapper.Build(AfirPublicationKind.Static, T,
                new[] { CompletePoint("DE-PUL-OK"), broken }, Array.Empty<AfirChargingPointDynamic>());

            Assert.Single(result.DroppedPoints);
            var finding = result.DroppedPoints[0];
            Assert.Equal("DE-PUL-BAD", finding.ChargingPointId);
            Assert.Equal("maxPowerKw", finding.MissingField);
            Assert.Equal(1, result.IncludedPointCount);   // only the healthy point survives
            Assert.DoesNotContain("DE-PUL-BAD", result.Content);
        }

        [Theory]
        [InlineData("stationId")]
        [InlineData("countryCode")]
        [InlineData("openingHours")]
        [InlineData("paymentMethods")]
        [InlineData("connectorType")]
        [InlineData("position")]
        public void Build_Static_MandatoryFieldsEachCauseDrop(string missingField)
        {
            var mapper = NewMapper();
            // Note: required members cannot use `with`, so each broken point is
            // rebuilt via the initialiser from a complete baseline.
            AfirChargingPointStatic MakeBroken(string field)
            {
                var basePoint = CompletePoint("X");
                return field switch
                {
                    "stationId" => new AfirChargingPointStatic
                    {
                        ChargingPointId = "X", StationId = "", CountryCode = basePoint.CountryCode,
                        Longitude = basePoint.Longitude, Latitude = basePoint.Latitude,
                        MaxPowerKw = basePoint.MaxPowerKw, ConnectorType = basePoint.ConnectorType,
                        OpeningHours = basePoint.OpeningHours, PaymentMethods = basePoint.PaymentMethods
                    },
                    "countryCode" => new AfirChargingPointStatic
                    {
                        ChargingPointId = "X", StationId = basePoint.StationId, CountryCode = "",
                        Longitude = basePoint.Longitude, Latitude = basePoint.Latitude,
                        MaxPowerKw = basePoint.MaxPowerKw, ConnectorType = basePoint.ConnectorType,
                        OpeningHours = basePoint.OpeningHours, PaymentMethods = basePoint.PaymentMethods
                    },
                    "openingHours" => new AfirChargingPointStatic
                    {
                        ChargingPointId = "X", StationId = basePoint.StationId, CountryCode = basePoint.CountryCode,
                        Longitude = basePoint.Longitude, Latitude = basePoint.Latitude,
                        MaxPowerKw = basePoint.MaxPowerKw, ConnectorType = basePoint.ConnectorType,
                        OpeningHours = null, PaymentMethods = basePoint.PaymentMethods
                    },
                    "paymentMethods" => new AfirChargingPointStatic
                    {
                        ChargingPointId = "X", StationId = basePoint.StationId, CountryCode = basePoint.CountryCode,
                        Longitude = basePoint.Longitude, Latitude = basePoint.Latitude,
                        MaxPowerKw = basePoint.MaxPowerKw, ConnectorType = basePoint.ConnectorType,
                        OpeningHours = basePoint.OpeningHours, PaymentMethods = Array.Empty<string>()
                    },
                    "connectorType" => new AfirChargingPointStatic
                    {
                        ChargingPointId = "X", StationId = basePoint.StationId, CountryCode = basePoint.CountryCode,
                        Longitude = basePoint.Longitude, Latitude = basePoint.Latitude,
                        MaxPowerKw = basePoint.MaxPowerKw, ConnectorType = AfirConnectorType.Unknown,
                        OpeningHours = basePoint.OpeningHours, PaymentMethods = basePoint.PaymentMethods
                    },
                    "position" => new AfirChargingPointStatic
                    {
                        ChargingPointId = "X", StationId = basePoint.StationId, CountryCode = basePoint.CountryCode,
                        Longitude = 0, Latitude = 0,
                        MaxPowerKw = basePoint.MaxPowerKw, ConnectorType = basePoint.ConnectorType,
                        OpeningHours = basePoint.OpeningHours, PaymentMethods = basePoint.PaymentMethods
                    },
                    _ => CompletePoint("X")
                };
            }

            var broken = MakeBroken(missingField);

            var result = mapper.Build(AfirPublicationKind.Static, T, new[] { broken }, Array.Empty<AfirChargingPointDynamic>());

            Assert.Single(result.DroppedPoints);
            Assert.Equal(missingField, result.DroppedPoints[0].MissingField);
            Assert.Equal(0, result.IncludedPointCount);
            Assert.True(result.IsEmpty);
        }

        [Fact]
        public void Build_Static_StrictValidationFalse_IncludesPointButStillReports()
        {
            // FA-2.4 configurable: non-strict keeps the point in the payload,
            // but the validation finding is still surfaced.
            var mapper = NewMapper();
            var broken = MakeBrokenPower("DE-PUL-BAD");

            var result = mapper.Build(AfirPublicationKind.Static, T,
                new[] { broken }, Array.Empty<AfirChargingPointDynamic>(), strictValidation: false);

            Assert.Single(result.DroppedPoints);            // finding reported …
            Assert.Equal(1, result.IncludedPointCount);    // … but point is emitted anyway
            Assert.Contains("DE-PUL-BAD", result.Content);
        }

        // ── Dynamic publication ───────────────────────────────────────────────

        [Fact]
        public void Build_Dynamic_MapsStatusValues()
        {
            var mapper = NewMapper();
            var dynamics = new[]
            {
                new AfirChargingPointDynamic { ChargingPointId = "E1", Status = AfirConnectorStatus.Available },
                new AfirChargingPointDynamic { ChargingPointId = "E2", Status = AfirConnectorStatus.Occupied },
                new AfirChargingPointDynamic { ChargingPointId = "E3", Status = AfirConnectorStatus.OutOfOrder },
            };

            var result = mapper.Build(AfirPublicationKind.Dynamic, T, Array.Empty<AfirChargingPointStatic>(), dynamics);

            Assert.Equal(3, result.IncludedPointCount);
            Assert.Contains("aegiChargingPointStatusPublication", result.Content);
            Assert.Contains("available", result.Content);
            Assert.Contains("occupied", result.Content);
            Assert.Contains("outOfOrder", result.Content);
        }

        [Fact]
        public void Build_Dynamic_UnknownStatus_IsDropped()
        {
            var mapper = NewMapper();
            var dynamics = new[]
            {
                new AfirChargingPointDynamic { ChargingPointId = "E1", Status = AfirConnectorStatus.Available },
                new AfirChargingPointDynamic { ChargingPointId = "E-UNKNOWN", Status = AfirConnectorStatus.Unknown },
            };

            var result = mapper.Build(AfirPublicationKind.Dynamic, T, Array.Empty<AfirChargingPointStatic>(), dynamics);

            Assert.Single(result.DroppedPoints);
            Assert.Equal("E-UNKNOWN", result.DroppedPoints[0].ChargingPointId);
            Assert.Equal("status", result.DroppedPoints[0].MissingField);
            Assert.Equal(1, result.IncludedPointCount);
            Assert.DoesNotContain("E-UNKNOWN", result.Content);
        }

        [Fact]
        public void Build_Dynamic_MissingStatusOnEmptyId_ReportsPlaceholderId()
        {
            // When the id itself is missing, the finding must not crash — it reports "?".
            var mapper = NewMapper();
            var dynamics = new[]
            {
                new AfirChargingPointDynamic { ChargingPointId = "", Status = AfirConnectorStatus.Unknown },
            };

            var result = mapper.Build(AfirPublicationKind.Dynamic, T, Array.Empty<AfirChargingPointStatic>(), dynamics);

            Assert.NotEmpty(result.DroppedPoints);
            Assert.All(result.DroppedPoints, d => Assert.Equal("?", d.ChargingPointId));
        }

        [Fact]
        public void Constructor_EmptyOperator_Throws()
        {
            Assert.Throws<ArgumentException>(() => new DatexJsonMapper("  "));
        }

        [Theory]
        [InlineData("0.49", 0.49)]
        [InlineData("0,49", 0.49)]
        [InlineData("0,49 €/kWh", 0.49)]
        [InlineData("1.25 EUR/kWh", 1.25)]
        public void Build_Static_PowerUsesKwWithKiloMultiplier_AndParsesAdhocPrice(string rawPrice, double expectedPrice)
        {
            var mapper = NewMapper();
            var point = CompletePoint() with { MaxPowerKw = 22.0, AdhocItemPrice = rawPrice };

            var result = mapper.Build(
                AfirPublicationKind.Static, T,
                new[] { point }, Array.Empty<AfirChargingPointDynamic>());

            using var doc = JsonDocument.Parse(result.Content);
            var cp = doc.RootElement
                .GetProperty("aegiChargingStationPublication")
                .GetProperty("chargingStations")
                .GetProperty("chargingStation")[0]
                .GetProperty("chargingPoints")
                .GetProperty("aegiElectricChargingPoint")[0];

            var powerValue = cp.GetProperty("electricityAttributes")
                .GetProperty("power")
                .GetProperty("powerRates")[0]
                .GetProperty("powerValue");
            Assert.Equal(22.0, powerValue.GetProperty("value").GetDouble());
            Assert.Equal("k", powerValue.GetProperty("multiplier").GetString());

            var priceValue = cp.GetProperty("payement")
                .GetProperty("aegiAdhocItemPrices")[0]
                .GetProperty("itemPrice")
                .GetProperty("price")[0]
                .GetProperty("value").GetDouble();
            Assert.Equal(expectedPrice, priceValue, precision: 4);
        }
    }
}
