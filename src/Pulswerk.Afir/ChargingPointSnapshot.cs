// ChargingPointSnapshot.cs – internal source model for AFIR charging data
//
//  The mapper layer (IDatexMapper) translates this provider-neutral model into
//  the DATEX II AFIR profile (FA-2.3). Keeping the model independent of any
//  concrete source (OCPP, OCPI, DB — open assumption A1) means profile and
//  source changes never leak into the rest of the pipeline.

using System;
using System.Collections.Generic;

namespace Pulswerk.Afir
{
    /// <summary>Kind of DATEX II publication to build (static SRTI vs. dynamic RTTI).</summary>
    public enum AfirPublicationKind
    {
        /// <summary>Static data — delivered as a full snapshot (D3).</summary>
        Static,

        /// <summary>Dynamic data — full packages in Version 1 (D2/D4).</summary>
        Dynamic
    }

    /// <summary>
    /// Dynamic status of a charging connector, abstracting OCPP connector
    /// statuses and OCPIEVSE statuses into the AFIR occupancy/fault view.
    /// </summary>
    public enum AfirConnectorStatus
    {
        /// <summary>Connector is free and operational.</summary>
        Available,

        /// <summary>Connector is occupied (plugged in and/or charging).</summary>
        Occupied,

        /// <summary>Connector is reserved for a user.</summary>
        Reserved,

        /// <summary>Connector/charging point is out of order (FA-2.2: faults and outages).</summary>
        OutOfOrder,

        /// <summary>Connector is intentionally out of service / maintenance.</summary>
        OutOfService,

        /// <summary>Source cannot be reached; state unknown (reported as unavailable).</summary>
        Unknown
    }

    /// <summary>Connector plug type (subset relevant to German CPOs; extensible).</summary>
    public enum AfirConnectorType
    {
        Unknown,
        Socket3,
        Socket2,
        Type2,
        Type3C,
        ComboCcs,
        ChaDeMo,
        Tesla
    }

    /// <summary>Static attributes of one charging point (FA-2.1, AFIR Annex scope).</summary>
    public sealed record AfirChargingPointStatic
    {
        /// <summary>Globally unique charging point id (external id). Mandatory.</summary>
        public required string ChargingPointId { get; init; }

        /// <summary>Parent charging station id. Mandatory.</summary>
        public required string StationId { get; init; }

        /// <summary>ISO country code of the site, e.g. "DE". Mandatory.</summary>
        public required string CountryCode { get; init; }

        /// <summary>WGS84 longitude in degrees (±180). Mandatory.</summary>
        public required double Longitude { get; init; }

        /// <summary>WGS84 latitude in degrees (±90). Mandatory.</summary>
        public required double Latitude { get; init; }

        /// <summary>Maximum charging power in kW. Mandatory.</summary>
        public required double MaxPowerKw { get; init; }

        /// <summary>Connector type. Mandatory (AFIR requires the socket/connector type).</summary>
        public AfirConnectorType ConnectorType { get; init; } = AfirConnectorType.Unknown;

        /// <summary>Number of phases the connector supplies (mapping helper; defaults to 3).</summary>
        public int Phases { get; init; } = 3;

        /// <summary>Maximum current per phase in ampere (mapping helper).</summary>
        public double? MaxCurrentAmps { get; init; }

        /// <summary>Opening hours text/structure per AFIR. Optional in code, mandatory per profile (FA-2.4 checks it).</summary>
        public string? OpeningHours { get; init; }

        /// <summary>Accepted payment means (AFIR profile value list). Optional here, checked in validation.</summary>
        public IReadOnlyList<string> PaymentMethods { get; init; } = Array.Empty<string>();

        /// <summary>Vehicle compatibility / access restrictions. Optional in Version 1.</summary>
        public IReadOnlyList<string> VehicleCompatibilities { get; init; } = Array.Empty<string>();

        /// <summary>Ad-hoc item pricing (energy price strings) if offered ad hoc (FA-2.2 trigger).</summary>
        public string? AdhocItemPrice { get; init; }

        /// <summary>Whether contactless pay-at-station is possible (AFIR Annex attribute).</summary>
        public bool? PayAtStation { get; init; }

        /// <summary>Whether ad-hoc charging without registration is possible.</summary>
        public bool? AdHocChargingPossible => AdhocItemPrice != null;
    }

    /// <summary>Dynamic attributes of one charging point (FA-2.2).</summary>
    public sealed record AfirChargingPointDynamic
    {
        /// <summary>Charging point id; must match a point of the static publication. Mandatory.</summary>
        public required string ChargingPointId { get; init; }

        /// <summary>Current occupancy/fault status. Mandatory.</summary>
        public required AfirConnectorStatus Status { get; init; }

        /// <summary>Timestamp of the last status change (UTC). Used for change detection.</summary>
        public DateTimeOffset LastStatusChangeUtc { get; init; }

        /// <summary>Current charging power in kW (informational; the profile itself carries status only).</summary>
        public double? PowerKw { get; init; }

        /// <summary>Free-text energy/fault information attached to the status (e.g. OCPP error code).</summary>
        public string? EnergyFaultValue { get; init; }
    }
}
