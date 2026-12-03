// OutboxQueue.cs – persistent send queue (SQLite)
//
//  PRD coverage:
//    FA-5.3  Queue buffers packages while the Mobilithek is unreachable.
//            For Version 1 (full packages only) a new full package REPLACES
//            still-queued full packages of the same publication — a snapshot
//            supersedes waiting snapshots (FA-5.4).
//    NF-5    No data loss across restarts: the queue lives in SQLite.
//    NF-6    Every package is reconstructable: sent packages + results stay
//            archived until the retention period expires (FA-7.1/7.2).
//    FA-3.4  (Version 2) Deltas keep insertion order: ordering is by
//            (publicationId, sequenceNumber) and supersede only applies to
//            snapshot/snapshot pairs — a queued delta is never dropped by a
//            later package.
//    FA-7.2  Archive retention configurable; purge on demand.

using System;
using System.Collections.Generic;
using System.IO;
using Microsoft.Data.Sqlite;
using Pulswerk.Core;

namespace Pulswerk.Afir
{
    /// <summary>Queue state of one message.</summary>
    public enum OutboxState
    {
        /// <summary>Waiting to be pushed.</summary>
        Pending,

        /// <summary>Pushed successfully; kept for the archive/audit trail.</summary>
        Sent,

        /// <summary>Permanently rejected by the broker (4xx, FA-5.2); kept for diagnostics.</summary>
        Failed,

        /// <summary>Superseded by a newer full package of the same publication (FA-5.4).</summary>
        Superseded
    }

    /// <summary>A queued message row.</summary>
    public sealed record OutboxEntry(
        long Id,
        string PublicationId,
        string Kind,
        string ContentType,
        string Content,
        string PackageMarker,
        long SequenceNumber,
        OutboxState State,
        DateTimeOffset CreatedAtUtc,
        DateTimeOffset? SentAtUtc,
        int? LastStatusCode,
        string? LastError);

    /// <summary>
    /// Thread-safe, SQLite-backed outbox. Mirrors the AlarmStore/BillingStore
    /// pattern of this codebase (single connection + WAL + lock).
    /// </summary>
    public sealed class OutboxQueue : IDisposable
    {
        private readonly SqliteConnection _db;
        private readonly object _lock = new();
        private bool _disposed;

        public OutboxQueue(string dbPath)
        {
            var dir = Path.GetDirectoryName(dbPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            _db = new SqliteConnection($"Data Source={dbPath}");
            _db.Open();

            using var pragma = _db.CreateCommand();
            pragma.CommandText = "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;";
            pragma.ExecuteNonQuery();

            InitSchema();
            Log.Info($"[Mobilithek] Outbox initialized at {dbPath}");
        }

        private void InitSchema()
        {
            using var cmd = _db.CreateCommand();
            cmd.CommandText = """
                CREATE TABLE IF NOT EXISTS outbox (
                    id              INTEGER PRIMARY KEY AUTOINCREMENT,
                    publication_id  TEXT    NOT NULL,
                    kind            TEXT    NOT NULL,             -- static | dynamic
                    content_type    TEXT    NOT NULL,
                    content         TEXT    NOT NULL,
                    package_marker  TEXT    NOT NULL,             -- snapshot | delta
                    sequence_number INTEGER NOT NULL,
                    state           TEXT    NOT NULL DEFAULT 'PENDING',
                    created_at      INTEGER NOT NULL,             -- unix ms UTC
                    sent_at         INTEGER,                      -- unix ms UTC
                    status_code     INTEGER,
                    last_error      TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_outbox_state
                    ON outbox(state, publication_id, sequence_number);
                """;
            cmd.ExecuteNonQuery();
        }

        private static long ToMs(DateTimeOffset t) => t.ToUnixTimeMilliseconds();
        private static DateTimeOffset FromMs(long ms) => DateTimeOffset.FromUnixTimeMilliseconds(ms);

        /// <summary>
        /// Enqueues a built message. A new SNAPSHOT package marks all older
        /// PENDING packages of the same publication as Superseded (FA-5.4);
        /// deltas are never superseded (Version-2 preparation of FA-3.4).
        /// Returns the new row id.
        /// </summary>
        public long Enqueue(BuiltMessage message)
        {
            lock (_lock)
            {
                using var tx = _db.BeginTransaction();

                if (string.Equals(message.PackageMarker, "snapshot", StringComparison.OrdinalIgnoreCase))
                {
                    using var supersede = _db.CreateCommand();
                    supersede.CommandText = """
                        UPDATE outbox SET state = 'SUPERSEDED'
                        WHERE publication_id = @pub AND state = 'PENDING' AND LOWER(package_marker) = 'snapshot'
                        """;
                    supersede.Parameters.AddWithValue("@pub", message.PublicationId);
                    supersede.ExecuteNonQuery();
                }

                using var insert = _db.CreateCommand();
                insert.CommandText = """
                    INSERT INTO outbox (publication_id, kind, content_type, content, package_marker,
                                        sequence_number, state, created_at)
                    VALUES (@pub, @kind, @type, @content, @marker, @seq, 'PENDING', @created);
                    SELECT last_insert_rowid();
                    """;
                insert.Parameters.AddWithValue("@pub", message.PublicationId);
                insert.Parameters.AddWithValue("@kind", message.Kind.ToString().ToLowerInvariant());
                insert.Parameters.AddWithValue("@type", message.ContentType);
                insert.Parameters.AddWithValue("@content", message.Content);
                insert.Parameters.AddWithValue("@marker", message.PackageMarker);
                insert.Parameters.AddWithValue("@seq", message.SequenceNumber);
                insert.Parameters.AddWithValue("@created", ToMs(message.BuiltAtUtc));
                var id = (long)insert.ExecuteScalar()!;

                tx.Commit();
                return id;
            }
        }

        /// <summary>
        /// Returns the oldest PENDING package for a publication in sequence
        /// order (FA-3.4 ordering guarantee; also correct for V1 snapshots).
        /// </summary>
        public OutboxEntry? DequeueNext(string publicationId)
        {
            lock (_lock)
            {
                using var cmd = _db.CreateCommand();
                cmd.CommandText = """
                    SELECT id, publication_id, kind, content_type, content, package_marker,
                           sequence_number, state, created_at, sent_at, status_code, last_error
                    FROM outbox
                    WHERE publication_id = @pub AND state = 'PENDING'
                    ORDER BY sequence_number ASC, id ASC
                    LIMIT 1
                    """;
                cmd.Parameters.AddWithValue("@pub", publicationId);
                using var reader = cmd.ExecuteReader();
                return reader.Read() ? ReadEntry(reader) : null;
            }
        }

        /// <summary>Count of packages still waiting for a publication.</summary>
        public int PendingCount(string publicationId)
        {
            lock (_lock)
            {
                using var cmd = _db.CreateCommand();
                cmd.CommandText = "SELECT COUNT(*) FROM outbox WHERE publication_id = @pub AND state = 'PENDING'";
                cmd.Parameters.AddWithValue("@pub", publicationId);
                return Convert.ToInt32(cmd.ExecuteScalar());
            }
        }

        /// <summary>Highest sequence number ever stored for a publication (0 = none). Used to seed the MessageBuilder after restart.</summary>
        public long MaxSequence(string publicationId)
        {
            lock (_lock)
            {
                using var cmd = _db.CreateCommand();
                cmd.CommandText = "SELECT COALESCE(MAX(sequence_number), 0) FROM outbox WHERE publication_id = @pub";
                cmd.Parameters.AddWithValue("@pub", publicationId);
                return Convert.ToInt64(cmd.ExecuteScalar());
            }
        }

        /// <summary>Marks an entry SENT with the broker answer (FA-7.1 audit fields).</summary>
        public void MarkSent(long id, int statusCode, DateTimeOffset sentAtUtc)
        {
            lock (_lock)
            {
                using var cmd = _db.CreateCommand();
                cmd.CommandText = """
                    UPDATE outbox SET state = 'SENT', sent_at = @sent, status_code = @code, last_error = NULL
                    WHERE id = @id
                    """;
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@sent", ToMs(sentAtUtc));
                cmd.Parameters.AddWithValue("@code", statusCode);
                cmd.ExecuteNonQuery();
            }
        }

        /// <summary>
        /// Records a failed attempt. The entry stays PENDING for transient
        /// failures (retry later, FA-5.1/5.3) and moves to FAILED only for
        /// permanent 4xx rejections (FA-5.2).
        /// </summary>
        public void MarkAttemptFailed(long id, MobilithekSendResult result, DateTimeOffset atUtc)
        {
            lock (_lock)
            {
                string state = result.Outcome == MobilithekSendOutcome.Rejected ? "FAILED" : "PENDING";
                using var cmd = _db.CreateCommand();
                cmd.CommandText = """
                    UPDATE outbox SET state = @state, status_code = @code, last_error = @err
                    WHERE id = @id
                    """;
                cmd.Parameters.AddWithValue("@id", id);
                cmd.Parameters.AddWithValue("@state", state);
                cmd.Parameters.AddWithValue("@code", (object?)result.StatusCode ?? DBNull.Value);
                cmd.Parameters.AddWithValue("@err", (object?)Truncate(result.ResponseBody, 2000) ?? DBNull.Value);
                cmd.ExecuteNonQuery();
            }
        }

        private static string? Truncate(string? s, int max) =>
            s != null && s.Length > max ? s[..max] : s;

        /// <summary>
        /// Time of the last SUCCESSFUL send for a publication (FA-7.3 health,
        /// FA-8.1 staleness alarm). Null when nothing was ever sent.
        /// </summary>
        public DateTimeOffset? LastSuccessfulSend(string publicationId)
        {
            lock (_lock)
            {
                using var cmd = _db.CreateCommand();
                cmd.CommandText = """
                    SELECT MAX(sent_at) FROM outbox
                    WHERE publication_id = @pub AND state = 'SENT'
                    """;
                cmd.Parameters.AddWithValue("@pub", publicationId);
                var value = cmd.ExecuteScalar() as long?;
                return value.HasValue ? FromMs(value.Value) : null;
            }
        }

        /// <summary>Recent send log entries for a publication, newest first (FA-7.1).</summary>
        public List<OutboxEntry> GetSendLog(string publicationId, int limit = 50)
        {
            lock (_lock)
            {
                var list = new List<OutboxEntry>();
                using var cmd = _db.CreateCommand();
                cmd.CommandText = """
                    SELECT id, publication_id, kind, content_type, content, package_marker,
                           sequence_number, state, created_at, sent_at, status_code, last_error
                    FROM outbox
                    WHERE publication_id = @pub AND state IN ('SENT', 'FAILED', 'SUPERSEDED')
                    ORDER BY id DESC
                    LIMIT @limit
                    """;
                cmd.Parameters.AddWithValue("@pub", publicationId);
                cmd.Parameters.AddWithValue("@limit", limit);
                using var reader = cmd.ExecuteReader();
                while (reader.Read())
                    list.Add(ReadEntry(reader, content: false));
                return list;
            }
        }

        /// <summary>Number of repeated 4xx rejections since a point in time (FA-8.2 alarm trigger).</summary>
        public int CountRecentRejections(DateTimeOffset sinceUtc)
        {
            lock (_lock)
            {
                using var cmd = _db.CreateCommand();
                cmd.CommandText = """
                    SELECT COUNT(*) FROM outbox
                    WHERE state = 'FAILED' AND sent_at IS NULL
                      AND status_code BETWEEN 400 AND 499
                """;
                // FAILED rows keep their status_code at rejection time; created_at
                // approximates when the rejection happened.
                cmd.CommandText += " AND created_at >= @since";
                cmd.Parameters.AddWithValue("@since", ToMs(sinceUtc));
                return Convert.ToInt32(cmd.ExecuteScalar());
            }
        }

        /// <summary>
        /// Deletes SENT/SUPERSEDED/FAILED rows older than the retention window
        /// (FA-7.2). PENDING rows are never touched. Returns rows removed.
        /// </summary>
        public int PurgeArchive(int retentionDays)
        {
            long cutoff = ToMs(DateTimeOffset.UtcNow.AddDays(-retentionDays));
            lock (_lock)
            {
                using var cmd = _db.CreateCommand();
                cmd.CommandText = """
                    DELETE FROM outbox
                    WHERE state IN ('SENT', 'SUPERSEDED', 'FAILED')
                      AND COALESCE(sent_at, created_at) < @cutoff
                    """;
                cmd.Parameters.AddWithValue("@cutoff", cutoff);
                return cmd.ExecuteNonQuery();
            }
        }

        private static OutboxEntry ReadEntry(SqliteDataReader r, bool content = true) => new(
            Id: r.GetInt64(0),
            PublicationId: r.GetString(1),
            Kind: r.GetString(2),
            ContentType: r.GetString(3),
            Content: content ? r.GetString(4) : string.Empty,
            PackageMarker: r.GetString(5),
            SequenceNumber: r.GetInt64(6),
            State: Enum.Parse<OutboxState>(r.GetString(7), ignoreCase: true),
            CreatedAtUtc: FromMs(r.GetInt64(8)),
            SentAtUtc: r.IsDBNull(9) ? null : FromMs(r.GetInt64(9)),
            LastStatusCode: r.IsDBNull(10) ? null : r.GetInt32(10),
            LastError: r.IsDBNull(11) ? null : r.GetString(11));

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            try { _db.Dispose(); } catch { }
        }
    }
}
