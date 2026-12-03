// OutboxQueueTests.cs – persistent SQLite outbox behavior (FA-5.3, FA-5.4, FA-7.1/7.2, NF-5).
using System;
using System.IO;
using Xunit;

namespace Pulswerk.Afir.Tests
{
    public class OutboxQueueTests : IDisposable
    {
        private readonly string _tempDir;
        private readonly string _dbPath;

        public OutboxQueueTests()
        {
            _tempDir = Path.Combine(Path.GetTempPath(), $"pulswerk-afir-outbox-{Guid.NewGuid():N}");
            Directory.CreateDirectory(_tempDir);
            _dbPath = Path.Combine(_tempDir, "outbox.db");
        }

        public void Dispose()
        {
            try { Directory.Delete(_tempDir, recursive: true); } catch { }
        }

        private static BuiltMessage MakeMsg(string pub, long seq, string marker = "snapshot", DateTimeOffset? at = null) =>
            new(pub, AfirPublicationKind.Dynamic, "application/json", $"{{\"seq\":{seq}}}", marker, seq, at ?? DateTimeOffset.UtcNow);

        [Fact]
        public void Enqueue_Snapshot_SupersedesPendingSnapshots_ButNotDeltas()
        {
            using var q = new OutboxQueue(_dbPath);

            q.Enqueue(MakeMsg("pub-1", 1, "snapshot"));
            q.Enqueue(MakeMsg("pub-1", 2, "delta"));
            q.Enqueue(MakeMsg("pub-1", 3, "snapshot"));

            // Seq 1 (snapshot) is superseded; seq 2 (delta) and seq 3 (snapshot) remain pending.
            Assert.Equal(2, q.PendingCount("pub-1"));

            var first = q.DequeueNext("pub-1");
            Assert.NotNull(first);
            Assert.Equal(2, first!.SequenceNumber);
            Assert.Equal("delta", first.PackageMarker);

            q.MarkSent(first.Id, 200, DateTimeOffset.UtcNow);

            var second = q.DequeueNext("pub-1");
            Assert.NotNull(second);
            Assert.Equal(3, second!.SequenceNumber);
            Assert.Equal("snapshot", second.PackageMarker);
        }

        [Fact]
        public void MarkAttemptFailed_NullResponseBody_DoesNotThrow_AndTracksState()
        {
            using var q = new OutboxQueue(_dbPath);
            long id = q.Enqueue(MakeMsg("pub-1", 1));

            // Transient failure with null body keeps entry PENDING
            q.MarkAttemptFailed(id, new MobilithekSendResult(MobilithekSendOutcome.TransientFailure, 503, 3, ResponseBody: null), DateTimeOffset.UtcNow);
            Assert.Equal(1, q.PendingCount("pub-1"));

            // Permanent 4xx rejection with null body marks entry FAILED
            q.MarkAttemptFailed(id, new MobilithekSendResult(MobilithekSendOutcome.Rejected, 403, 1, ResponseBody: null), DateTimeOffset.UtcNow);
            Assert.Equal(0, q.PendingCount("pub-1"));
            Assert.Equal(1, q.CountRecentRejections(DateTimeOffset.UtcNow.AddMinutes(-5)));
        }

        [Fact]
        public void MarkSent_UpdatesLastSuccessfulSend_AndMaxSequencePersists()
        {
            var sentAt = new DateTimeOffset(2026, 5, 1, 10, 0, 0, TimeSpan.Zero);
            using (var q = new OutboxQueue(_dbPath))
            {
                long id = q.Enqueue(MakeMsg("pub-1", 7));
                q.MarkSent(id, 200, sentAt);
            }

            // Re-open to verify SQLite persistence across restarts (NF-5)
            using (var q = new OutboxQueue(_dbPath))
            {
                Assert.Equal(7, q.MaxSequence("pub-1"));
                Assert.Equal(sentAt, q.LastSuccessfulSend("pub-1"));
                Assert.Single(q.GetSendLog("pub-1"));
            }
        }

        [Fact]
        public void PurgeArchive_RemovesOldCompletedRows_AndKeepsPending()
        {
            using var q = new OutboxQueue(_dbPath);
            var oldTime = DateTimeOffset.UtcNow.AddDays(-100);

            long oldSent = q.Enqueue(MakeMsg("pub-1", 1, "snapshot", oldTime));
            q.MarkSent(oldSent, 200, oldTime);

            q.Enqueue(MakeMsg("pub-1", 2, "snapshot", oldTime)); // remains PENDING

            int purged = q.PurgeArchive(retentionDays: 90);
            Assert.Equal(1, purged);
            Assert.Equal(1, q.PendingCount("pub-1"));
        }
    }
}
