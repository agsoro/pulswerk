// CertificateMonitor.cs – client certificate expiry watch (FA-6.3)
//
//  Checks the Mobilithek client certificate once a day (interval
//  configurable) and raises an alert callback 60 and 30 days before expiry
//  (thresholds configurable). AK-4: an expired/missing certificate must
//  produce an alarm, never a silent failure.

using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography.X509Certificates;
using Pulswerk.Core;

namespace Pulswerk.Afir
{
    /// <summary>Severity of a certificate health finding.</summary>
    public enum CertificateAlertSeverity
    {
        /// <summary>Expiry within the first (earliest) warning threshold.</summary>
        Warning,

        /// <summary>Expiry within the second (late) threshold.</summary>
        Severe,

        /// <summary>Certificate is expired or could not be loaded at all.</summary>
        Critical
    }

    /// <summary>A certificate health finding to hand to the alerting layer.</summary>
    public sealed record CertificateAlert(
        CertificateAlertSeverity Severity,
        string Message,
        DateTimeOffset? NotAfterUtc,
        double? DaysRemaining);

    /// <summary>
    /// Pure evaluation logic for certificate expiry, decoupled from any timer
    /// or store so it is unit-testable (test plan: unit tests).
    /// </summary>
    public static class CertificateExpiryEvaluator
    {
        /// <summary>
        /// Evaluates one certificate. Thresholds are day counts checked against
        /// <paramref name="nowUtc"/>; each crossed threshold fires at most once
        /// per run of <see cref="Evaluate"/> (stateless per call).
        /// </summary>
        public static List<CertificateAlert> Evaluate(
            X509Certificate2? certificate,
            IReadOnlyList<int> warnDaysBeforeExpiry,
            DateTimeOffset nowUtc)
        {
            var alerts = new List<CertificateAlert>();

            if (certificate == null || string.IsNullOrEmpty(certificate.Thumbprint))
            {
                alerts.Add(new CertificateAlert(
                    CertificateAlertSeverity.Critical,
                    "Mobilithek client certificate is missing or could not be loaded (FA-6.1). " +
                    "Reporting cannot authenticate against the broker.",
                    null, null));
                return alerts;
            }

            var notAfter = certToUtc(certificate);
            double days = (notAfter - nowUtc).TotalDays;

            if (days < 0)
            {
                alerts.Add(new CertificateAlert(
                    CertificateAlertSeverity.Critical,
                    $"Mobilithek client certificate EXPIRED on {notAfter:yyyy-MM-dd} (FA-6.3/FA-8.2).",
                    notAfter, days));
                return alerts;
            }

            // Thresholds sorted ascending (e.g. [30, 60]): report the most
            // urgent (smallest) applicable one only — one finding per check run.
            var thresholds = (warnDaysBeforeExpiry ?? Array.Empty<int>())
                .Where(t => t > 0)
                .Distinct()
                .OrderBy(t => t)
                .ToList();

            foreach (var threshold in thresholds)
            {
                if (days <= threshold)
                {
                    var severity = threshold == thresholds[0] && thresholds.Count > 1
                        ? CertificateAlertSeverity.Severe
                        : CertificateAlertSeverity.Warning;
                    alerts.Add(new CertificateAlert(
                        severity,
                        $"Mobilithek client certificate expires in {days:0} day(s) " +
                        $"(on {notAfter:yyyy-MM-dd}), below the {threshold}-day threshold (FA-6.3).",
                        notAfter, days));
                    break;
                }
            }

            return alerts;
        }

        private static DateTimeOffset certToUtc(X509Certificate2 cert)
        {
            var utc = cert.NotAfter.Kind == DateTimeKind.Utc
                ? cert.NotAfter
                : cert.NotAfter.ToUniversalTime();
            return new DateTimeOffset(utc, TimeSpan.Zero);
        }
    }

    /// <summary>
    /// Periodic runner around <see cref="CertificateExpiryEvaluator"/>. The
    /// host integration supplies the timer (or calls Check() from its polling
    /// loop); this class holds no timer itself.
    /// </summary>
    public sealed class CertificateMonitor
    {
        private readonly Func<X509Certificate2?> _certificateProvider;
        private readonly IReadOnlyList<int> _warnDays;
        private readonly Action<CertificateAlert> _onAlert;
        private readonly Func<DateTimeOffset> _clock;
        private DateTimeOffset _lastCheckUtc = DateTimeOffset.MinValue;

        /// <summary>Default check cadence: once per day (FA-6.3).</summary>
        public TimeSpan CheckInterval { get; init; } = TimeSpan.FromDays(1);

        public CertificateMonitor(
            Func<X509Certificate2?> certificateProvider,
            IReadOnlyList<int> warnDaysBeforeExpiry,
            Action<CertificateAlert> onAlert,
            Func<DateTimeOffset>? clock = null)
        {
            _certificateProvider = certificateProvider ?? throw new ArgumentNullException(nameof(certificateProvider));
            _warnDays = warnDaysBeforeExpiry ?? new[] { 60, 30 };
            _onAlert = onAlert ?? throw new ArgumentNullException(nameof(onAlert));
            _clock = clock ?? (() => DateTimeOffset.UtcNow);
        }

        /// <summary>
        /// Runs a check if the interval has elapsed since the last one
        /// (call once per host loop tick). Returns the findings (empty = healthy).
        /// </summary>
        public IReadOnlyList<CertificateAlert> CheckIfDue()
        {
            var now = _clock();
            if (now - _lastCheckUtc < CheckInterval && _lastCheckUtc != DateTimeOffset.MinValue)
                return Array.Empty<CertificateAlert>();
            return Check(now);
        }

        /// <summary>Forced check (also used at startup).</summary>
        public IReadOnlyList<CertificateAlert> Check(DateTimeOffset nowUtc)
        {
            _lastCheckUtc = nowUtc;
            X509Certificate2? cert;
            try
            {
                cert = _certificateProvider();
            }
            catch (Exception ex)
            {
                // Loading failed → AK-4: alarm, no silent failure. Never log
                // paths with secrets context beyond the message itself.
                var alert = new CertificateAlert(
                    CertificateAlertSeverity.Critical,
                    $"Mobilithek client certificate could not be loaded: {ex.Message}",
                    null, null);
                _onAlert(alert);
                return new[] { alert };
            }

            var alerts = CertificateExpiryEvaluator.Evaluate(cert, _warnDays, nowUtc);
            foreach (var alert in alerts)
            {
                Log.Warning($"[Mobilithek][Cert] {alert.Message}", "Mobilithek");
                _onAlert(alert);
            }
            return alerts;
        }
    }
}
