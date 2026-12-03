// IDatexMapper.cs – mapping layer interface and results (FA-2.3)
//
//  The mapper translates the provider-neutral source model into DATEX II
//  AFIR profile messages. Both the profile shape AND the wire syntax
//  (XML/JSON, open point O1) are encapsulated behind this interface so that
//  profile or syntax changes touch nothing else in the pipeline (NF-7).

using System;
using System.Collections.Generic;

namespace Pulswerk.Afir
{
    /// <summary>A single validation problem for one charging point (FA-2.4).</summary>
    public sealed record AfirValidationError(string ChargingPointId, string MissingField, string Message);

    /// <summary>
    /// Result of building one publication: the serialized message plus the
    /// per-charge-point validation findings.
    /// </summary>
    public sealed record DatexBuildResult(
        string ContentType,
        string Content,
        IReadOnlyList<AfirValidationError> DroppedPoints,
        int IncludedPointCount)
    {
        /// <summary>True when strict validation dropped everything — nothing sensible to send.</summary>
        public bool IsEmpty => IncludedPointCount == 0;
    }

    /// <summary>
    /// Maps charging-point data into DATEX II AFIR profile messages
    /// (static snapshot / dynamic full package).
    /// </summary>
    public interface IDatexMapper
    {
        /// <summary>Wire syntax name this mapper emits ("json" or "xml").</summary>
        string Syntax { get; }

        /// <summary>
        /// Builds one publication message.
        /// Points with missing AFIR mandatory fields must NOT be included; they
        /// are returned in <see cref="DatexBuildResult.DroppedPoints"/> together
        /// with the charge point id (FA-2.4, AK-5).
        /// </summary>
        /// <param name="kind">Static or dynamic publication.</param>
        /// <param name="snapshotTimeUtc">publicationTime of the message.</param>
        /// <param name="statics">Static data points (used when kind is Static).</param>
        /// <param name="dynamics">Dynamic data points (used when kind is Dynamic).</param>
        /// <param name="strictValidation">
        /// true = drop points with missing mandatory fields; false = include them anyway
        /// but still report the findings (FA-2.4 configuration).
        /// </param>
        DatexBuildResult Build(
            AfirPublicationKind kind,
            DateTimeOffset snapshotTimeUtc,
            IReadOnlyList<AfirChargingPointStatic> statics,
            IReadOnlyList<AfirChargingPointDynamic> dynamics,
            bool strictValidation = true);
    }
}
