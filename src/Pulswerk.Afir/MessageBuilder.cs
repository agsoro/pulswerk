// MessageBuilder.cs – Exchange 2020 messageContainer wrapping (FA-3.3)
//
//  Wraps the mapper's payload publication into the Mobilithek "minimal
//  MessageContainer": payload + exchangeInformation (supplierIdentification,
//  deliveryCreation, distributionFlags with the snapshot/delta marker).
//
//  The marker value for dynamic FULL packages is an open point (O8); Version 1
//  defaults to "snapshotPull" and the value is configurable (FA-3.3).
//  Sequence numbers are assigned per publication here; delta ordering (FA-3.4)
//  is deferred to Version 2 (D2), but the field is already carried through so
//  V2 does not need a format change.

using System;
using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Pulswerk.Afir
{
    /// <summary>A finished, send-ready message.</summary>
    public sealed record BuiltMessage(
        string PublicationId,
        AfirPublicationKind Kind,
        string ContentType,
        string Content,
        string PackageMarker,
        long SequenceNumber,
        DateTimeOffset BuiltAtUtc);

    /// <summary>
    /// Wraps mapper output into the DATEX II v3 Exchange 2020 messageContainer.
    /// Stateless except for per-publication sequence counters (FA-7.1).
    /// </summary>
    public sealed class MessageBuilder
    {
        private readonly string _operatorId;
        private readonly string _dynamicMarker;
        private readonly long _sequenceSeed;
        private readonly object _lock = new();
        private readonly System.Collections.Generic.Dictionary<string, long> _sequences = new();

        /// <param name="operatorId">Publisher national identifier (A2).</param>
        /// <param name="dynamicMarker">
        /// Distribution flag for dynamic full packages: "snapshot" or "delta" (O8, default snapshot).
        /// </param>
        /// <param name="sequenceSeed">
        /// Persisted last sequence value (restored from the outbox so numbering
        /// survives restarts; NF-6). Call <see cref="SeedSequence"/> at startup.
        /// </param>
        public MessageBuilder(string operatorId, string dynamicMarker = "snapshot", long sequenceSeed = 0)
        {
            if (string.IsNullOrWhiteSpace(operatorId))
                throw new ArgumentException("Operator id must not be empty.", nameof(operatorId));
            var marker = dynamicMarker?.Trim().ToLowerInvariant();
            if (marker != "snapshot" && marker != "delta")
                throw new ArgumentException($"Dynamic package marker must be 'snapshot' or 'delta' (O8), got '{dynamicMarker}'.");
            _operatorId = operatorId;
            _dynamicMarker = marker;
            _sequenceSeed = sequenceSeed;
        }

        /// <summary>Restores the per-publication counters after a restart (NF-5/NF-6).</summary>
        public void SeedSequence(string publicationId, long lastSequence)
        {
            lock (_lock)
            {
                if (_sequences.TryGetValue(publicationId, out var cur) && cur >= lastSequence) return;
                _sequences[publicationId] = lastSequence;
            }
        }

        /// <summary>Next sequence number for a publication (monotonic, per publication).</summary>
        public long NextSequenceNumber(string publicationId)
        {
            lock (_lock)
            {
                long next = (_sequences.TryGetValue(publicationId, out var cur) ? cur : _sequenceSeed) + 1;
                _sequences[publicationId] = next;
                return next;
            }
        }

        /// <summary>Current sequence number for a publication (seed value when never sent).</summary>
        public long CurrentSequenceNumber(string publicationId)
        {
            lock (_lock)
                return _sequences.TryGetValue(publicationId, out var v) ? v : _sequenceSeed;
        }



        /// <summary>
        /// Wraps a mapper result into the messageContainer. The input content is
        /// embedded verbatim under "payload" (Mobilithek forwards payloads
        /// unchanged; reformatting the payload is not our business).
        /// </summary>
        public BuiltMessage Wrap(
            string publicationId,
            AfirPublicationKind kind,
            string contentType,
            string payloadContent,
            DateTimeOffset builtAtUtc,
            bool isValidJson = true)
        {
            if (string.IsNullOrWhiteSpace(publicationId))
                throw new ArgumentException("Publication id must not be empty.", nameof(publicationId));

            long seq = NextSequenceNumber(publicationId);
            string marker = kind == AfirPublicationKind.Static ? "snapshot" : _dynamicMarker;
            string issueTime = builtAtUtc.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture);
            var (country, identifier) = SplitOperatorId(_operatorId);

            string container;
            if (isValidJson)
            {
                var buffer = new System.IO.MemoryStream();
                using (var w = new Utf8JsonWriter(buffer))
                {
                    w.WriteStartObject();
                    w.WriteStartObject("messageContainer");

                    w.WriteStartObject("exchangeInformation");
                    w.WriteStartObject("messageManagementInformation");
                    w.WriteString("msgIssueTime", issueTime);
                    w.WriteEndObject();
                    w.WriteStartObject("informationManagement");
                    w.WriteStartObject("deliveryCreation");
                    w.WriteString("timeStamp", issueTime);
                    w.WriteEndObject();
                    w.WriteStartObject("distributionFlags");
                    w.WriteStartArray("notifications");
                    w.WriteStartObject();
                    w.WriteString("value", marker == "snapshot" ? "snapshotPull" : "deltaPublication");
                    w.WriteEndObject();
                    w.WriteEndArray();
                    w.WriteEndObject(); // distributionFlags
                    w.WriteEndObject(); // informationManagement
                    w.WriteStartObject("headerInformation");
                    w.WriteStartObject("supplierIdentification");
                    w.WriteString("country", country);
                    w.WriteString("nationalIdentifier", identifier);
                    w.WriteEndObject();
                    w.WriteEndObject(); // headerInformation
                    w.WriteEndObject(); // exchangeInformation

                    // Embed the payload verbatim.
                    w.WritePropertyName("payload");
                    using (var doc = JsonDocument.Parse(payloadContent))
                        doc.RootElement.WriteTo(w);

                    w.WriteEndObject(); // messageContainer
                    w.WriteEndObject();
                }
                container = System.Text.Encoding.UTF8.GetString(buffer.ToArray());
            }
            else
            {
                // XML payload: naive container wrap (stub path only, never default).
                container =
                    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>" +
                    $"<messageContainer><exchangeInformation><informationManagement>" +
                    $"<deliveryCreation><timeStamp>{issueTime}</timeStamp></deliveryCreation>" +
                    $"<distributionFlags><notifications><value>{(marker == "snapshot" ? "snapshotPull" : "deltaPublication")}</value></notifications></distributionFlags>" +
                    "</informationManagement><headerInformation><supplierIdentification>" +
                    $"<country>{country}</country><nationalIdentifier>{identifier}</nationalIdentifier>" +
                    "</supplierIdentification></headerInformation></exchangeInformation>" +
                    $"<payload>{payloadContent}</payload></messageContainer>";
            }

            return new BuiltMessage(publicationId, kind, contentType, container, marker, seq, builtAtUtc);
        }

        private static (string Country, string Identifier) SplitOperatorId(string operatorId)
        {
            var idx = operatorId.IndexOf('-');
            if (idx > 0 && idx <= 3)
                return (operatorId[..idx].ToLowerInvariant(), operatorId[(idx + 1)..]);
            return ("de", operatorId);
        }
    }
}
