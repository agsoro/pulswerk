// DatexXmlStubMapper.cs – DATEX II v3 XML syntax (STUB, not production-ready)
//
//  The Version 1 default syntax is JSON (see DatexJsonMapper). This class
//  exists so the syntax stays switchable per offering (open point O1, FA-4.4,
//  NF-7): if an offering turns out to require XML, replace this stub with a
//  full implementation (XSD-generated classes per FA-3.1) WITHOUT touching
//  any other pipeline component.
//
//  The stub deliberately produces a structurally plausible but NON-validated
//  document and marks itself as such — it must never be pointed at the real
//  broker before FA-3.1/FA-3.2 (XSD generation + schema validation) are done.

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Xml.Linq;
using Pulswerk.Core;

namespace Pulswerk.Afir
{
    /// <summary>
    /// Placeholder XML mapper. Emits a minimal D2LogicalModel-shaped document.
    /// NOT schema-validated — see file header.
    /// </summary>
    public sealed class DatexXmlStubMapper : IDatexMapper
    {
        /// <summary>Thrown when the stub is used for real sending; guard for FA-3.1/3.2 completion.</summary>
        public bool AllowUnsafeOutput { get; init; }

        private readonly string _operatorId;

        public DatexXmlStubMapper(string operatorId)
        {
            if (string.IsNullOrWhiteSpace(operatorId))
                throw new ArgumentException("Operator id must not be empty.", nameof(operatorId));
            _operatorId = operatorId;
        }

        public string Syntax => "xml";

        public DatexBuildResult Build(
            AfirPublicationKind kind,
            DateTimeOffset snapshotTimeUtc,
            IReadOnlyList<AfirChargingPointStatic> statics,
            IReadOnlyList<AfirChargingPointDynamic> dynamics,
            bool strictValidation = true)
        {
            if (!AllowUnsafeOutput)
                throw new NotSupportedException(
                    "DatexXmlStubMapper is a placeholder. XML syntax requires the XSD-generated " +
                    "mapper and schema validation (PRD FA-3.1/FA-3.2) before use (O1/O2).");

            var dropped = new List<AfirValidationError>();
            var doc = new XElement("{http://datex2.eu/schema/3/common}d2LogicalModel");

            var payload = new XElement("{http://datex2.eu/schema/3/common}payload");
            if (kind == AfirPublicationKind.Static)
            {
                var pub = new XElement("{http://datex2.eu/schema/3/common}payloadPublication");
                pub.Add(new XElement("{http://datex2.eu/schema/3/common}publicationTime",
                    snapshotTimeUtc.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture)));
                foreach (var p in statics)
                {
                    if (p.MaxPowerKw <= 0 || string.IsNullOrWhiteSpace(p.ChargingPointId))
                    {
                        dropped.Add(new AfirValidationError(p.ChargingPointId, "maxPowerKw",
                            $"Charging point '{p.ChargingPointId}' lacks mandatory static data."));
                        continue;
                    }
                    pub.Add(new XElement("{http://datex2.eu/schema/3/common}chargingPoint",
                        new XAttribute("id", p.ChargingPointId)));
                }
                payload.Add(pub);
            }
            else
            {
                var pub = new XElement("{http://datex2.eu/schema/3/common}payloadPublication");
                pub.Add(new XElement("{http://datex2.eu/schema/3/common}publicationTime",
                    snapshotTimeUtc.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture)));
                foreach (var p in dynamics)
                {
                    if (p.Status == AfirConnectorStatus.Unknown)
                    {
                        dropped.Add(new AfirValidationError(p.ChargingPointId, "status",
                            $"Charging point '{p.ChargingPointId}' has no determinable status."));
                        continue;
                    }
                    pub.Add(new XElement("{http://datex2.eu/schema/3/common}chargingPointStatus",
                        new XAttribute("id", p.ChargingPointId), p.Status.ToString()));
                }
                payload.Add(pub);
            }

            doc.Add(payload);
            int included = (kind == AfirPublicationKind.Static ? statics.Count : dynamics.Count) - dropped.Count;

            return new DatexBuildResult(
                DatexContentTypes.Xml,
                doc.ToString(),
                dropped,
                Math.Max(included, 0));
        }
    }
}
