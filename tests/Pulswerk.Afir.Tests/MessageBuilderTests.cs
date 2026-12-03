// MessageBuilderTests.cs – Exchange 2020 messageContainer wrapping and sequence counters (FA-3.3).
using System;
using System.Text.Json;
using Pulswerk.Core;
using Xunit;

namespace Pulswerk.Afir.Tests
{
    public class MessageBuilderTests
    {
        private static readonly DateTimeOffset T = new(2026, 4, 1, 8, 0, 0, TimeSpan.Zero);

        [Fact]
        public void Wrap_JsonPayload_BuildsExchangeContainerAndEmbedsPayload()
        {
            var builder = new MessageBuilder("DE-PULSWERK-CPO", dynamicMarker: "delta", sequenceSeed: 10);

            Assert.Equal(10, builder.CurrentSequenceNumber("pub-dyn"));

            var msg = builder.Wrap("pub-dyn", AfirPublicationKind.Dynamic, DatexContentTypes.Json, "{\"k\":1}", T);

            Assert.Equal(11, msg.SequenceNumber);
            Assert.Equal(11, builder.CurrentSequenceNumber("pub-dyn"));
            Assert.Equal("delta", msg.PackageMarker);

            using var doc = JsonDocument.Parse(msg.Content);
            var container = doc.RootElement.GetProperty("messageContainer");
            var supplier = container.GetProperty("exchangeInformation")
                .GetProperty("headerInformation")
                .GetProperty("supplierIdentification");
            Assert.Equal("de", supplier.GetProperty("country").GetString());
            Assert.Equal("PULSWERK-CPO", supplier.GetProperty("nationalIdentifier").GetString());

            var notification = container.GetProperty("exchangeInformation")
                .GetProperty("informationManagement")
                .GetProperty("distributionFlags")
                .GetProperty("notifications")[0]
                .GetProperty("value").GetString();
            Assert.Equal("deltaPublication", notification);
            Assert.Equal(1, container.GetProperty("payload").GetProperty("k").GetInt32());
        }

        [Fact]
        public void Wrap_StaticAlwaysUsesSnapshotPull_AndSeedSequenceIsMonotonic()
        {
            var builder = new MessageBuilder("DE-PULSWERK-CPO", dynamicMarker: "delta");
            builder.SeedSequence("pub-static", 42);
            builder.SeedSequence("pub-static", 10); // smaller seed must not regress counter

            var msg = builder.Wrap("pub-static", AfirPublicationKind.Static, DatexContentTypes.Json, "{}", T);

            Assert.Equal(43, msg.SequenceNumber);
            Assert.Equal("snapshot", msg.PackageMarker);
            Assert.Contains("snapshotPull", msg.Content);
        }
    }
}
