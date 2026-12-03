// DatexJsonMapper.cs – DATEX II v3 (JSON syntax) mapper for the AFIR-Recharging profile
//
//  Version 1 default syntax (open point O1 resolved as configurable; the
//  422-schema-error issue #27 in the public datex2-publications-issues tracker
//  confirms real CPOs deliver the AFIR-Recharging profile as DATEX II 3 JSON,
//  schemas AFIR-Recharging-Static-01-00-00 / AFIR-Recharging-Dynamic-01-00-00).
//
//  ⚠ CAVEAT: The exact profile field names used below (aegiElectricChargingPoint,
//  aegiRefillPointStatus, locPointLocation, idG/versionG …) are taken from
//  third-party references, NOT from the official profile schema, which could
//  not be verified here. Before production, the output MUST be validated
//  against the profile JSON schema uploaded to the offering (FA-3.2, O2/O6).
//  All attribute names are centralised in DatexJsonFieldNames for that reason.
//
//  The message is wrapped in the DATEX II Exchange 2020 minimal
//  messageContainer (payload + exchangeInformation) as required by the
//  Mobilithek TSSB; the snapshot/delta marker is configurable (O8, FA-3.3).

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using Pulswerk.Core;

namespace Pulswerk.Afir
{
    /// <summary>
    /// All profile attribute names in one place. Adjust here (and nowhere
    /// else) once the official AFIR-Recharging profile schema is verified.
    /// </summary>
    public sealed record DatexJsonFieldNames
    {
        public static readonly DatexJsonFieldNames Default = new();

        // Exchange 2020 / minimal MessageContainer
        public string MessageContainer { get; init; } = "messageContainer";
        public string ExchangeInformation { get; init; } = "exchangeInformation";
        public string MessageManagement { get; init; } = "messageManagementInformation";
        public string InformationManagement { get; init; } = "informationManagement";
        public string DeliveryCreation { get; init; } = "deliveryCreation";
        public string DistributionFlags { get; init; } = "distributionFlags";
        public string Payload { get; init; } = "payload";
        public string SnapshotPull { get; init; } = "snapshotPull";
        public string DeltaPublication { get; init; } = "deltaPublication";
        public string SupplierIdentification { get; init; } = "supplierIdentification";
        public string Country { get; init; } = "country";
        public string NationalIdentifier { get; init; } = "nationalIdentifier";
        public string MsgIssueTime { get; init; } = "msgIssueTime";

        // Profile payload (AFIR-Recharging; verify against profile schema!)
        public string ChargingStationPublication { get; init; } = "aegiChargingStationPublication";
        public string ChargingPointStatusPublication { get; init; } = "aegiChargingPointStatusPublication";
        public string PublicationTime { get; init; } = "publicationTime";
        public string PublicationCreator { get; init; } = "publicationCreator";
        public string ChargingStations { get; init; } = "chargingStations";
        public string ChargingStation { get; init; } = "chargingStation";
        public string ChargingPoints { get; init; } = "chargingPoints";
        public string ChargingPoint { get; init; } = "aegiElectricChargingPoint";
        public string ChargingPointStatuses { get; init; } = "refillPointStatuses";
        public string ChargingPointStatus { get; init; } = "aegiRefillPointStatus";
        public string RefillPointStatus { get; init; } = "refillPointStatus";
        public string EnergySourceType { get; init; } = "energySourceType";
        public string EnergySource { get; init; } = "electricity";
        public string ChargingMode { get; init; } = "chargingMode";
        public string ChargingModeValue { get; init; } = "electricRecharge";
        public string Reference { get; init; } = "reference";
        public string LocationReference { get; init; } = "locationReference";
        public string Location { get; init; } = "location";
        public string PointLocation { get; init; } = "pointLocation";
        public string LocationByCoordinates { get; init; } = "locationByCoordinates";
        public string Latitude { get; init; } = "latitude";
        public string Longitude { get; init; } = "longitude";
        public string PositionAttributes { get; init; } = "positionAttributes";
        public string AltitudePosition { get; init; } = "altitudePosition";
        public string Value { get; init; } = "value";
        public string LatitudeDegrees { get; init; } = "latitudeDegrees";
        public string LongitudeDegrees { get; init; } = "longitudeDegrees";
        public string Namespace { get; init; } = "namespace";
        public string SystemId { get; init; } = "systemId";
        public string IdG { get; init; } = "idG";
        public string VersionG { get; init; } = "versionG";
        public string VersionValue { get; init; } = "0";
        public string Description { get; init; } = "description";
        public string Name { get; init; } = "name";
        public string Lang { get; init; } = "lang";
        public string LangValue { get; init; } = "de";
        public string RegistrationDate { get; init; } = "registrationDate";
        public string InService { get; init; } = "inService";
        public string Power { get; init; } = "power";
        public string PowerValue { get; init; } = "powerValue";
        public string Multiplier { get; init; } = "multiplier";
        public string MultiplierKilo { get; init; } = "k";
        public string Unit { get; init; } = "unit";
        public string UnitValue { get; init; } = "watt";
        public string Connector { get; init; } = "connector";
        public string ConnectorType { get; init; } = "connectorType";
        public string ConnectorExtType { get; init; } = "connectorExtType";
        public string ConnectorId { get; init; } = "connectorId";
        public string Phases { get; init; } = "phases";
        public string Current { get; init; } = "current";
        public string CurrentValue { get; init; } = "currentValue";
        public string OpeningHours { get; init; } = "openingHours";
        public string Payement { get; init; } = "payement";
        public string AdhocItemPrices { get; init; } = "aegiAdhocItemPrices";
        public string PayementType { get; init; } = "payementType";
        public string PayementTypeValue { get; init; } = "contactless";
        public string ContactlessPayement { get; init; } = "contactlessPayement";
        public string PayAtStation { get; init; } = "payAtStation";
        public string ItemPrices { get; init; } = "itemPrices";
        public string ItemPrice { get; init; } = "itemPrice";
        public string Price { get; init; } = "price";
        public string PriceTaxDescription { get; init; } = "priceTaxDescription";
        public string PriceTax { get; init; } = "priceTax";
        public string PriceTaxRules { get; init; } = "priceTaxRules";
        public string PriceTaxInclude { get; init; } = "priceTaxInclude";
        public string PriceIncludeValue { get; init; } = "true";
        public string Currency { get; init; } = "currency";
        public string CurrencyValue { get; init; } = "euro";
        public string ItemIdentification { get; init; } = "itemIdentification";
        public string Usage { get; init; } = "usage";
        public string UsageValue { get; init; } = "recharge";
        public string Service { get; init; } = "service";
        public string ServiceValue { get; init; } = "recharge";
        public string Subservice { get; init; } = "subservice";
        public string SubserviceValue { get; init; } = "alternatingCurrent";
        public string ItemId { get; init; } = "itemId";
        public string OfCharge { get; init; } = "ofCharge";
        public string OfChargeType { get; init; } = "ofChargeType";
        public string OfChargeTypeValue { get; init; } = "costPerUnitTimeAndCostPerUnitEnergy";
        public string OfChargeSubType { get; init; } = "ofChargeSubType";
        public string OfChargeSubTypeValue { get; init; } = "costPerUnitEnergy";
        public string OfChargeSubExtension { get; init; } = "ofChargeSubExtension";
        public string OfChargeSubExtensionValue { get; init; } = "itemPricePowerBased";
        public string StatusValueAvailable { get; init; } = "available";
        public string StatusValueOccupied { get; init; } = "occupied";
        public string StatusValueReserved { get; init; } = "reserved";
        public string StatusValueOutOfOrder { get; init; } = "outOfOrder";
        public string StatusValueUnavailable { get; init; } = "outOfService";
        public string StatusValueUnknown { get; init; } = "unknown";

        /// <summary>Maps our status enum onto profile enumeration values.</summary>
        public string ForStatus(AfirConnectorStatus status) => status switch
        {
            AfirConnectorStatus.Available => StatusValueAvailable,
            AfirConnectorStatus.Occupied => StatusValueOccupied,
            AfirConnectorStatus.Reserved => StatusValueReserved,
            AfirConnectorStatus.OutOfOrder => StatusValueOutOfOrder,
            AfirConnectorStatus.OutOfService => StatusValueUnavailable,
            _ => StatusValueUnknown
        };

        /// <summary>Maps our connector types onto profile connectorType enumerations.</summary>
        public string ForConnectorType(AfirConnectorType type) => type switch
        {
            AfirConnectorType.Socket3 => "3pinSocket",
            AfirConnectorType.Socket2 => "2pinSocket",
            AfirConnectorType.Type2 => "type2",
            AfirConnectorType.Type3C => "type3c",
            AfirConnectorType.ComboCcs => "comboCcs",
            AfirConnectorType.ChaDeMo => "chadeMo",
            AfirConnectorType.Tesla => "tesla",
            _ => "unknown"
        };
    }

    /// <summary>
    /// Emits the AFIR-Recharging profile as DATEX II v3 JSON inside a minimal
    /// Exchange 2020 messageContainer.
    /// </summary>
    public sealed class DatexJsonMapper : IDatexMapper
    {
        private readonly string _operatorId;
        private readonly DatexJsonFieldNames _f;

        public DatexJsonMapper(string operatorId, DatexJsonFieldNames? fieldNames = null)
        {
            if (string.IsNullOrWhiteSpace(operatorId))
                throw new ArgumentException("Operator id must not be empty.", nameof(operatorId));
            _operatorId = operatorId;
            _f = fieldNames ?? DatexJsonFieldNames.Default;
        }

        public string Syntax => "json";

        public DatexBuildResult Build(
            AfirPublicationKind kind,
            DateTimeOffset snapshotTimeUtc,
            IReadOnlyList<AfirChargingPointStatic> statics,
            IReadOnlyList<AfirChargingPointDynamic> dynamics,
            bool strictValidation = true)
        {
            var dropped = new List<AfirValidationError>();
            string publication;
            int included;

            if (kind == AfirPublicationKind.Static)
            {
                var valid = new List<AfirChargingPointStatic>();
                foreach (var point in statics)
                {
                    var problems = ValidateStatic(point).ToList();
                    if (problems.Count > 0)
                    {
                        dropped.AddRange(problems);
                        if (!strictValidation) valid.Add(point);
                    }
                    else valid.Add(point);
                }
                publication = BuildStaticPublication(valid, snapshotTimeUtc);
                included = valid.Count;
            }
            else
            {
                var valid = new List<AfirChargingPointDynamic>();
                foreach (var point in dynamics)
                {
                    var problems = ValidateDynamic(point).ToList();
                    if (problems.Count > 0)
                    {
                        dropped.AddRange(problems);
                        if (!strictValidation) valid.Add(point);
                    }
                    else valid.Add(point);
                }
                publication = BuildDynamicPublication(valid, snapshotTimeUtc);
                included = valid.Count;
            }

            return new DatexBuildResult(DatexContentTypes.Json, publication, dropped, included);
        }

        // ── Mandatory-field checks (FA-2.4) ───────────────────────────────────

        private static IEnumerable<AfirValidationError> ValidateStatic(AfirChargingPointStatic p)
        {
            // Id used for reporting; "?" when the id itself is the missing field.
            string id = string.IsNullOrWhiteSpace(p.ChargingPointId) ? "?" : p.ChargingPointId;
            if (string.IsNullOrWhiteSpace(p.ChargingPointId))
                yield return new(id, "chargingPointId", "Charging point id is missing.");
            if (string.IsNullOrWhiteSpace(p.StationId))
                yield return new(id, "stationId", $"Charging point '{id}' has no parent station id.");
            if (string.IsNullOrWhiteSpace(p.CountryCode))
                yield return new(id, "countryCode", $"Charging point '{id}' has no country code.");
            if (Math.Abs(p.Longitude) < 1e-9 && Math.Abs(p.Latitude) < 1e-9)
                yield return new(id, "position", $"Charging point '{id}' has no usable WGS84 position.");
            else if (Math.Abs(p.Latitude) > 90 || Math.Abs(p.Longitude) > 180)
                yield return new(id, "position", $"Charging point '{id}' has coordinates out of range.");
            if (p.MaxPowerKw <= 0)
                yield return new(id, "maxPowerKw", $"Charging point '{id}' has no positive maximum power.");
            if (p.ConnectorType == AfirConnectorType.Unknown)
                yield return new(id, "connectorType", $"Charging point '{id}' has no connector type.");
            if (string.IsNullOrWhiteSpace(p.OpeningHours))
                yield return new(id, "openingHours", $"Charging point '{id}' has no operating hours.");
            if (p.PaymentMethods.Count == 0)
                yield return new(id, "paymentMethods", $"Charging point '{id}' has no payment means.");
        }

        private static IEnumerable<AfirValidationError> ValidateDynamic(AfirChargingPointDynamic p)
        {
            string id = string.IsNullOrWhiteSpace(p.ChargingPointId) ? "?" : p.ChargingPointId;
            if (string.IsNullOrWhiteSpace(p.ChargingPointId))
                yield return new(id, "chargingPointId", "Charging point id is missing.");
            if (p.Status == AfirConnectorStatus.Unknown)
                yield return new(id, "status", $"Charging point '{id}' has no determinable status.");
        }

        // ── Publication bodies ────────────────────────────────────────────────

        private string BuildStaticPublication(IReadOnlyList<AfirChargingPointStatic> points, DateTimeOffset t)
        {
            var stations = points.GroupBy(p => p.StationId);

            var buffer = new System.IO.MemoryStream();
            using (var w = new Utf8JsonWriter(buffer))
            {
                w.WriteStartObject();
                WritePublicationHeader(w, _f.ChargingStationPublication, t);

                w.WriteStartObject(_f.ChargingStations);
                w.WriteStartArray(_f.ChargingStation);
                foreach (var station in stations)
                {
                    w.WriteStartObject();
                    WriteGId(w, station.Key, _f);
                    w.WriteString(_f.InService, "true");

                    w.WriteStartObject(_f.ChargingPoints);
                    w.WriteStartArray(_f.ChargingPoint);
                    foreach (var p in station)
                        WriteStaticChargingPoint(w, p);
                    w.WriteEndArray();
                    w.WriteEndObject(); // chargingPoints

                    w.WriteEndObject(); // chargingStation
                }
                w.WriteEndArray();
                w.WriteEndObject(); // chargingStations

                w.WriteEndObject(); // publication
                w.WriteEndObject(); // root
            }
            return System.Text.Encoding.UTF8.GetString(buffer.ToArray());
        }

        private void WriteStaticChargingPoint(Utf8JsonWriter w, AfirChargingPointStatic p)
        {
            w.WriteStartObject();
            WriteGId(w, p.ChargingPointId, _f);

            // Description (name) — the profile wraps multilingual values.
            w.WriteStartObject(_f.Description);
            w.WriteStartArray("values");
            w.WriteStartObject();
            w.WriteString(_f.Lang, _f.LangValue);
            w.WriteString(_f.Value, p.ChargingPointId);
            w.WriteEndObject();
            w.WriteEndArray();
            w.WriteEndObject();

            // Location (FA-2.1): point reference with WGS84 coordinates.
            w.WriteStartObject(_f.LocationReference);
            w.WriteStartObject(_f.Location);
            w.WriteStartObject("pointByCoordinates");
            w.WriteStartObject(_f.PointLocation);
            w.WriteStartObject(_f.LocationByCoordinates);
            w.WriteStartObject(_f.Latitude);
            w.WriteNumber(_f.LatitudeDegrees, p.Latitude);
            w.WriteEndObject();
            w.WriteStartObject(_f.Longitude);
            w.WriteNumber(_f.LongitudeDegrees, p.Longitude);
            w.WriteEndObject();
            w.WriteEndObject(); // locationByCoordinates
            w.WriteEndObject(); // pointLocation
            w.WriteEndObject(); // pointByCoordinates
            w.WriteEndObject(); // location
            w.WriteEndObject(); // locationReference

            // Electricity attributes: power, connector, phases, current.
            w.WriteStartObject("electricityAttributes");
            w.WriteStartObject(_f.Power);
            w.WriteStartArray("powerRates");
            w.WriteStartObject();
            w.WriteStartObject(_f.PowerValue);
            w.WriteNumber(_f.Value, p.MaxPowerKw);
            w.WriteString(_f.Multiplier, _f.MultiplierKilo);
            w.WriteStartObject(_f.Unit);
            w.WriteString(_f.Value, _f.UnitValue);
            w.WriteEndObject();
            w.WriteEndObject(); // powerValue
            w.WriteEndObject();
            w.WriteEndArray(); // powerRates
            w.WriteEndObject(); // power

            w.WriteStartArray(_f.Connector);
            w.WriteStartObject();
            w.WriteString(_f.ConnectorId, p.ChargingPointId);
            w.WriteStartObject(_f.ConnectorType);
            w.WriteString(_f.Value, _f.ForConnectorType(p.ConnectorType));
            w.WriteEndObject();
            if (p.MaxCurrentAmps is double amps && amps > 0)
            {
                w.WriteStartObject(_f.Current);
                w.WriteNumber(_f.CurrentValue, amps);
                w.WriteEndObject();
            }
            w.WriteEndObject();
            w.WriteEndArray(); // connector
            w.WriteEndObject(); // electricityAttributes

            // Static AFIR attributes (opening hours, payment, ad-hoc prices).
            if (!string.IsNullOrWhiteSpace(p.OpeningHours))
            {
                w.WriteStartObject(_f.OpeningHours);
                w.WriteString(_f.Description, p.OpeningHours);
                w.WriteEndObject();
            }

            w.WriteStartObject(_f.Payement);
            w.WriteString(_f.ContactlessPayement, (p.PayAtStation ?? p.PaymentMethods.Count > 0) ? "true" : "false");
            if (p.AdhocItemPrice != null)
            {
                w.WriteStartArray(_f.AdhocItemPrices);
                WriteAdhocItemPrice(w, p);
                w.WriteEndArray();
            }
            w.WriteEndObject(); // payement

            w.WriteEndObject(); // charging point
        }

        private void WriteAdhocItemPrice(Utf8JsonWriter w, AfirChargingPointStatic p)
        {
            w.WriteStartObject();
            w.WriteStartObject(_f.ItemPrice);
            w.WriteStartArray(_f.Price);
            w.WriteStartObject();
            w.WriteStartArray(_f.PriceTaxDescription);
            w.WriteStartObject();
            w.WriteString(_f.Value, "19");
            w.WriteStartObject(_f.PriceTax);
            w.WriteString(_f.Value, "vat");
            w.WriteEndObject();
            w.WriteEndObject();
            w.WriteEndArray();
            w.WriteString(_f.PriceTaxInclude, "true");
            w.WriteString(_f.Currency, _f.CurrencyValue);
            w.WriteNumber(_f.Value, ParsePrice(p.AdhocItemPrice));
            w.WriteEndObject();
            w.WriteEndArray(); // price
            w.WriteStartObject(_f.ItemIdentification);
            w.WriteString(_f.Usage, _f.UsageValue);
            w.WriteString(_f.Service, _f.ServiceValue);
            w.WriteString(_f.Subservice, _f.SubserviceValue);
            w.WriteString(_f.ItemId, $"{p.ChargingPointId}_energy");
            w.WriteEndObject(); // itemIdentification
            w.WriteStartArray(_f.OfCharge);
            w.WriteStartObject();
            w.WriteString(_f.OfChargeType, _f.OfChargeTypeValue);
            w.WriteString(_f.OfChargeSubType, _f.OfChargeSubTypeValue);
            w.WriteEndObject();
            w.WriteEndArray(); // ofCharge
            w.WriteEndObject(); // itemPrice
            w.WriteEndObject(); // entry
        }

        private static double ParsePrice(string? raw)
        {
            // Ad-hoc price strings like "0,49 €/kWh" or "0.49" — extract leading numeric token.
            if (string.IsNullOrWhiteSpace(raw)) return 0;
            var match = System.Text.RegularExpressions.Regex.Match(raw, @"[+-]?\d+(?:[.,]\d+)?");
            if (!match.Success) return 0;
            string normalized = match.Value.Replace(',', '.');
            return double.TryParse(normalized, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : 0;
        }

        private string BuildDynamicPublication(IReadOnlyList<AfirChargingPointDynamic> points, DateTimeOffset t)
        {
            var buffer = new System.IO.MemoryStream();
            using (var w = new Utf8JsonWriter(buffer))
            {
                w.WriteStartObject();
                WritePublicationHeader(w, _f.ChargingPointStatusPublication, t);

                w.WriteStartObject(_f.ChargingPointStatuses);
                w.WriteStartArray(_f.ChargingPointStatus);
                foreach (var p in points)
                {
                    w.WriteStartObject();

                    // Reference to the charging point of the static publication.
                    w.WriteStartObject(_f.Reference);
                    WriteGId(w, p.ChargingPointId, _f);
                    w.WriteEndObject();

                    w.WriteStartObject(_f.RefillPointStatus);
                    w.WriteString(_f.EnergySourceType, _f.EnergySource);
                    w.WriteString(_f.ChargingMode, _f.ChargingModeValue);
                    w.WriteString("value", _f.ForStatus(p.Status));
                    w.WriteEndObject(); // refillPointStatus

                    w.WriteEndObject(); // status entry
                }
                w.WriteEndArray();
                w.WriteEndObject(); // statuses

                w.WriteEndObject(); // publication
                w.WriteEndObject(); // root
            }
            return System.Text.Encoding.UTF8.GetString(buffer.ToArray());
        }

        private void WritePublicationHeader(Utf8JsonWriter w, string publicationType, DateTimeOffset t)
        {
            w.WriteStartObject(publicationType);
            w.WriteString(_f.PublicationTime, t.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture));
            w.WriteStartObject(_f.PublicationCreator);
            var (country, identifier) = SplitOperatorId(_operatorId);
            w.WriteString(_f.Country, country);
            w.WriteString(_f.NationalIdentifier, identifier);
            w.WriteEndObject();
        }

        private static (string Country, string Identifier) SplitOperatorId(string operatorId)
        {
            // "DE-PULSWERK-CPO" → ("de", "PULSWERK-CPO"); anything else → de fallback.
            var idx = operatorId.IndexOf('-');
            if (idx > 0 && idx <= 3)
                return (operatorId[..idx].ToLowerInvariant(), operatorId[(idx + 1)..]);
            return ("de", operatorId);
        }

        private static void WriteGId(Utf8JsonWriter w, string id, DatexJsonFieldNames f)
        {
            w.WriteString(f.IdG, id);
            w.WriteString(f.VersionG, f.VersionValue);
        }
    }
}
