// CertificateMonitorTests.cs – certificate expiry evaluation and monitor cadence (FA-6.3, AK-4).
using System;
using System.Collections.Generic;
using System.Security.Cryptography.X509Certificates;
using Xunit;

namespace Pulswerk.Afir.Tests
{
    public class CertificateMonitorTests
    {
        private static readonly DateTimeOffset Now = new(2026, 6, 1, 12, 0, 0, TimeSpan.Zero);

        [Fact]
        public void Evaluate_MissingCertificate_ReturnsCritical()
        {
            var alerts = CertificateExpiryEvaluator.Evaluate(null, new[] { 60, 30 }, Now);

            var alert = Assert.Single(alerts);
            Assert.Equal(CertificateAlertSeverity.Critical, alert.Severity);
            Assert.Null(alert.NotAfterUtc);
        }

        [Fact]
        public void Evaluate_ExpiredCertificate_ReturnsCritical()
        {
            using var cert = TestCertificates.CreateSelfSigned(
                notBefore: Now.AddDays(-30),
                notAfter: Now.AddHours(-2));

            var alerts = CertificateExpiryEvaluator.Evaluate(cert, new[] { 60, 30 }, Now);

            var alert = Assert.Single(alerts);
            Assert.Equal(CertificateAlertSeverity.Critical, alert.Severity);
            Assert.True(alert.DaysRemaining < 0);
        }

        [Fact]
        public void Evaluate_WithinTightestThreshold_ReturnsSevere()
        {
            using var cert = TestCertificates.CreateSelfSigned(
                notBefore: Now.AddDays(-10),
                notAfter: Now.AddDays(15));

            var alerts = CertificateExpiryEvaluator.Evaluate(cert, new[] { 60, 30 }, Now);

            var alert = Assert.Single(alerts);
            Assert.Equal(CertificateAlertSeverity.Severe, alert.Severity);
            Assert.Contains("30-day threshold", alert.Message);
        }

        [Fact]
        public void Evaluate_WithinOuterThresholdOnly_ReturnsWarning()
        {
            using var cert = TestCertificates.CreateSelfSigned(
                notBefore: Now.AddDays(-10),
                notAfter: Now.AddDays(45));

            var alerts = CertificateExpiryEvaluator.Evaluate(cert, new[] { 60, 30 }, Now);

            var alert = Assert.Single(alerts);
            Assert.Equal(CertificateAlertSeverity.Warning, alert.Severity);
            Assert.Contains("60-day threshold", alert.Message);
        }

        [Fact]
        public void Evaluate_HealthyCertificate_ReturnsNoAlerts()
        {
            using var cert = TestCertificates.CreateSelfSigned(
                notBefore: Now.AddDays(-10),
                notAfter: Now.AddDays(120));

            var alerts = CertificateExpiryEvaluator.Evaluate(cert, new[] { 60, 30 }, Now);

            Assert.Empty(alerts);
        }

        [Fact]
        public void Monitor_CheckIfDue_RespectsInterval_AndHandlesProviderException()
        {
            var current = Now;
            var received = new List<CertificateAlert>();
            var monitor = new CertificateMonitor(
                certificateProvider: () => throw new InvalidOperationException("disk error"),
                warnDaysBeforeExpiry: new[] { 60, 30 },
                onAlert: a => received.Add(a),
                clock: () => current)
            {
                CheckInterval = TimeSpan.FromHours(12)
            };

            // First call runs immediately
            var first = monitor.CheckIfDue();
            Assert.Single(first);
            Assert.Equal(CertificateAlertSeverity.Critical, first[0].Severity);

            // Second call before interval is skipped
            current = current.AddHours(6);
            Assert.Empty(monitor.CheckIfDue());
            Assert.Single(received);

            // Third call after interval runs again
            current = current.AddHours(7);
            Assert.Single(monitor.CheckIfDue());
            Assert.Equal(2, received.Count);
        }
    }
}
