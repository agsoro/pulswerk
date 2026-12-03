// TestCertificates.cs – helper to mint throw-away self-signed X509 certs for tests.
// No authority, no trust, no disk: purely in-memory, disposal-safe.
using System;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace Pulswerk.Afir.Tests
{
    internal static class TestCertificates
    {
        /// <summary>
        /// Creates a throw-away self-signed RSA certificate valid around <paramref name="notAfter"/>.
        /// Callers dispose it. Never used for real TLS — only for expiry evaluation and PFX export.
        /// </summary>
        public static X509Certificate2 CreateSelfSigned(
            DateTimeOffset? notBefore = null,
            DateTimeOffset? notAfter = null,
            string subject = "CN=Pulswerk AFIR Test")
        {
            using var rsa = RSA.Create(2048);
            var request = new CertificateRequest(
                subject,
                rsa,
                HashAlgorithmName.SHA256,
                RSASignaturePadding.Pkcs1);

            notBefore ??= DateTimeOffset.UtcNow.AddDays(-1);
            notAfter ??= DateTimeOffset.UtcNow.AddDays(365);

            var cert = request.CreateSelfSigned(
                new DateTimeOffset(notBefore.Value.UtcDateTime, TimeSpan.Zero),
                new DateTimeOffset(notAfter.Value.UtcDateTime, TimeSpan.Zero));

            // Round-trip through PFX so the returned instance carries an ephemeral,
            // SslStream-usable private key (mirrors what MobilithekClient produces).
            var pfx = cert.Export(X509ContentType.Pfx);
            try
            {
                // Exportable: callers re-export the cert (e.g. to a password-protected PFX).
                var reimported = X509CertificateLoader.LoadPkcs12(
                    pfx, password: (string?)null, keyStorageFlags: X509KeyStorageFlags.Exportable);
                cert.Dispose();
                return reimported;
            }
            finally
            {
                CryptographicOperations.ZeroMemory(pfx);
            }
        }
    }
}
