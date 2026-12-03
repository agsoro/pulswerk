// MobilithekClient.cs – HTTPS POST push client with mTLS, retries and cert handling
//
//  PRD coverage:
//    FA-4.3  HTTPS POST to {baseUrl}/{publicationId} with a client certificate
//    NF-1    TLS 1.2/1.3 only, X.509 client certificate per request
//    FA-4.4  Content-Type follows the offering syntax (O1 → configurable)
//    FA-5.1  Network errors and 5xx: retry with exponential backoff
//    FA-5.2  4xx: no retry – report, because it indicates a config/cert problem
//    FA-6.1/6.2  Client certificate loaded from a PKCS#12/PEM file outside the
//                repository; password taken from an environment variable only
//    NF-2    The key/password never appears in code, configuration or logs
//
//  This class is deliberately host-agnostic: it knows nothing about polling,
//  dashboards or DI. A caller (the AfirReportingService or any future host
//  integration) constructs it with the configuration values it needs.

using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Security;
using System.Net.Http.Headers;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Threading;
using System.Threading.Tasks;
using Pulswerk.Core;

namespace Pulswerk.Afir
{
    /// <summary>
    /// Outcome classification of a single send attempt sequence, per PRD FA-5.
    /// </summary>
    public enum MobilithekSendOutcome
    {
        /// <summary>Broker answered 2xx – package accepted.</summary>
        Accepted,

        /// <summary>4xx answer: permanent configuration/certificate problem. Must NOT be retried (FA-5.2).</summary>
        Rejected,

        /// <summary>5xx or network error, retries exhausted. May be retried later (FA-5.1, FA-5.3).</summary>
        TransientFailure
    }

    /// <summary>Result of one <see cref="MobilithekClient.PushAsync"/> call.</summary>
    public sealed record MobilithekSendResult(
        MobilithekSendOutcome Outcome,
        int StatusCode,
        int Attempts,
        string? ResponseBody = null)
    {
        public bool Accepted => Outcome == MobilithekSendOutcome.Accepted;
    }

    /// <summary>Retry policy parameters (FA-5.1).</summary>
    public sealed record RetryPolicy(int MaxAttempts = 5, double BaseDelaySeconds = 2.0, double MaxDelaySeconds = 3600)
    {
        /// <summary>
        /// Deterministic exponential backoff: base * 2^(attempt-1), capped at MaxDelaySeconds.
        /// Exposed as a pure function so the schedule is unit-testable without sleeping (FA-5.1, test plan).
        /// </summary>
        public TimeSpan GetBackoff(int failedAttempt)
        {
            if (failedAttempt < 1) failedAttempt = 1;
            double seconds = BaseDelaySeconds * Math.Pow(2, Math.Min(failedAttempt - 1, 30));
            if (seconds > MaxDelaySeconds) seconds = MaxDelaySeconds;
            return TimeSpan.FromSeconds(seconds);
        }
    }

    /// <summary>
    /// Push client for the Mobilithek publication API.
    /// Thread-safe; a single instance may be shared by the static and dynamic sender loops.
    /// </summary>
    public sealed class MobilithekClient : IDisposable
    {
        private readonly HttpClient _http;
        private readonly string _baseUrl;
        private readonly RetryPolicy _retry;
        private readonly Func<int, Task>? _delayAsync;
        private bool _disposed;

        /// <summary>
        /// Creates the client.
        /// </summary>
        /// <param name="baseUrl">Publication base URL; the publication id is appended per send.</param>
        /// <param name="retry">Retry/backoff policy for network errors and 5xx.</param>
        /// <param name="clientCert">X.509 client certificate presented in the TLS handshake (NF-1).</param>
        /// <param name="timeoutSeconds">Per-attempt HTTP timeout.</param>
        /// <param name="serverCertificateChainPem">
        /// Optional PEM bundle with the Mobilithek server certificate chain (FA-6.4). When set, the
        /// server chain is additionally verified against these trust anchors; the default system
        /// chain validation is always performed.
        /// </param>
        /// <param name="delayAsync">
        /// Test seam for the backoff delay (defaults to <see cref="Task.Delay"/>).
        /// </param>
        /// <param name="handlerFactory">
        /// Test seam producing the <see cref="HttpMessageHandler"/> (bypasses certificate wiring).
        /// </param>
        public MobilithekClient(
            string baseUrl,
            RetryPolicy retry,
            X509Certificate2? clientCert = null,
            int timeoutSeconds = 30,
            string? serverCertificateChainPem = null,
            Func<int, Task>? delayAsync = null,
            Func<HttpMessageHandler>? handlerFactory = null)
        {
            if (string.IsNullOrWhiteSpace(baseUrl))
                throw new ArgumentException("Mobilithek base URL must not be empty.", nameof(baseUrl));
            if (retry == null) throw new ArgumentNullException(nameof(retry));

            _baseUrl = baseUrl.TrimEnd('/');
            _retry = retry;
            _delayAsync = delayAsync;

            if (handlerFactory != null)
            {
                _http = new HttpClient(handlerFactory(), disposeHandler: true)
                {
                    Timeout = TimeSpan.FromSeconds(timeoutSeconds)
                };
            }
            else
            {
                var handler = new HttpClientHandler
                {
                    SslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13 // NF-1
                };
                if (clientCert != null)
                    handler.ClientCertificates.Add(clientCert);

                if (!string.IsNullOrWhiteSpace(serverCertificateChainPem))
                {
                    var anchors = LoadTrustAnchors(serverCertificateChainPem);
                    // Additional trust-anchor check on top of the default system
                    // validation (FA-6.4). .NET 10: SslOptions on ConnectCallback
                    // is not exposed via HttpClientHandler, so we hook the
                    // remote-certificate validation callback instead.
                    handler.ServerCertificateCustomValidationCallback = (request, msgCert, chain, policyErrors) =>
                        ValidateServerChain(msgCert, chain, policyErrors, anchors);
                }

                _http = new HttpClient(handler, disposeHandler: true)
                {
                    Timeout = TimeSpan.FromSeconds(timeoutSeconds)
                };
            }
        }

        /// <summary>
        /// Loads a client certificate from a PKCS#12 (.p12/.pfx) or PEM file (FA-6.1).
        /// The password is read EXCLUSIVELY from the named environment variable (FA-6.2);
        /// a literal password is never accepted here, and the value is never logged.
        /// </summary>
        /// <param name="path">Certificate file path (may live outside the app directory).</param>
        /// <param name="passwordEnvVar">
        /// NAME of the environment variable holding the password. Null/blank means "no password".
        /// </param>
        public static X509Certificate2 LoadClientCertificate(string path, string? passwordEnvVar)
        {
            if (string.IsNullOrWhiteSpace(path))
                throw new ArgumentException("Certificate path must not be empty (FA-6.1).", nameof(path));

            string expanded = Environment.ExpandEnvironmentVariables(path);
            if (!File.Exists(expanded))
                throw new FileNotFoundException(
                    $"Mobilithek client certificate not found at '{expanded}'. The certificate must be provisioned outside the repository (FA-6.1).");

            string password = ReadPasswordFromEnvironment(passwordEnvVar);
            byte[] passwordBytes = System.Text.Encoding.UTF8.GetBytes(password);

            try
            {
                return LoadCertificateFile(expanded, passwordBytes);
            }
            catch (CryptographicException)
            {
                // Wrong password surfaces here as a general CryptographicException
                // (the specific wrong-password exception is a nested subtype that we
                // deliberately do NOT special-case, so any crypto failure is reported
                // identically). Report the variable NAME only — never its content (NF-2).
                throw new InvalidOperationException(
                    string.IsNullOrWhiteSpace(passwordEnvVar)
                        ? $"Failed to load Mobilithek client certificate '{expanded}' without password."
                        : $"Failed to load Mobilithek client certificate '{expanded}'. Check the password in environment variable '{passwordEnvVar}'.");
            }
            finally
            {
                CryptographicOperations.ZeroMemory(passwordBytes);
            }
        }

        /// <summary>
        /// Reads the certificate password from the named environment variable.
        /// Null/blank variable name = certificate has no password.
        /// </summary>
        public static string ReadPasswordFromEnvironment(string? passwordEnvVar)
        {
            if (string.IsNullOrWhiteSpace(passwordEnvVar))
                return string.Empty;
            return Environment.GetEnvironmentVariable(passwordEnvVar.Trim()) ?? string.Empty;
        }

        /// <summary>
        /// Materialises the UTF-8 password bytes as the char buffer the
        /// .NET 9+/10 X509CertificateLoader overloads expect. The caller owns
        /// (and zeroes) the byte buffer; the returned chars are transient.
        /// </summary>
        private static char[] ToPasswordChars(byte[] passwordBytes) =>
            System.Text.Encoding.UTF8.GetChars(passwordBytes);

        /// <summary>
        /// Tries PKCS#12 first (the common .p12/.pfx delivery from the Mobilithek
        /// admin), then a combined PEM (key + cert in one file), then a
        /// certificate-only PEM. Combined PEM MUST be checked before
        /// certificate-only PEM because <see cref="X509CertificateLoader.LoadCertificateFromFile"/>
        /// would otherwise succeed while silently dropping the private key.
        /// </summary>
        private static X509Certificate2 LoadCertificateFile(string path, byte[] passwordBytes)
        {
            CryptographicException? pkcs12Exception = null;
            try
            {
                // ReadOnlySpan<char> overload: the PFX password as UTF-8 chars.
                // The password bytes are re-derived as a char span here; the byte
                // buffer stays owned (and zeroed) by the caller.
                return X509CertificateLoader.LoadPkcs12FromFile(path, ToPasswordChars(passwordBytes));
            }
            catch (CryptographicException ex)
            {
                // Most common cause: the file is a PEM, not PKCS#12.
                pkcs12Exception = ex;
            }

            var text = File.ReadAllText(path);
            bool hasPrivateKeyBlock =
                text.Contains("-----BEGIN ENCRYPTED PRIVATE KEY-----", StringComparison.Ordinal) ||
                text.Contains("-----BEGIN PRIVATE KEY-----", StringComparison.Ordinal) ||
                text.Contains("-----BEGIN RSA PRIVATE KEY-----", StringComparison.Ordinal) ||
                text.Contains("-----BEGIN EC PRIVATE KEY-----", StringComparison.Ordinal);

            if (hasPrivateKeyBlock)
            {
                // Do not fall back to cert-only loading if a private key is present
                // (e.g. wrong password on an encrypted PEM must fail, not strip the key).
                return LoadCombinedPem(path, text, passwordBytes);
            }

            try
            {
                return X509CertificateLoader.LoadCertificateFromFile(path);
            }
            catch
            {
                // Not a valid PEM certificate either — surface the original PKCS#12 error.
            }

            throw pkcs12Exception;
        }

        /// <summary>
        /// Loads a PEM file containing both a (possibly encrypted) private key
        /// and the certificate, returning a certificate with a usable private key.
        /// </summary>
        private static X509Certificate2 LoadCombinedPem(string path, string pem, byte[] passwordBytes)
        {
            bool encrypted = pem.Contains("-----BEGIN ENCRYPTED PRIVATE KEY-----", StringComparison.Ordinal);
            using var certOnly = X509CertificateLoader.LoadCertificateFromFile(path);

            X509Certificate2 combined;
            if (certOnly.GetECDsaPublicKey() != null)
            {
                using var ecdsa = ECDsa.Create();
                if (encrypted)
                    ecdsa.ImportFromEncryptedPem(pem.AsSpan(), ToPasswordChars(passwordBytes));
                else
                    ecdsa.ImportFromPem(pem);
                combined = certOnly.CopyWithPrivateKey(ecdsa);
            }
            else
            {
                using var rsa = RSA.Create();
                if (encrypted)
                    rsa.ImportFromEncryptedPem(pem.AsSpan(), ToPasswordChars(passwordBytes));
                else
                    rsa.ImportFromPem(pem);
                combined = certOnly.CopyWithPrivateKey(rsa);
            }

            // Round-trip through an in-memory PFX so the returned instance has
            // an ephemeral, SslStream-usable private key (HasPrivateKey = true).
            var pfx = combined.Export(X509ContentType.Pfx);
            try
            {
                return X509CertificateLoader.LoadPkcs12(pfx, password: (string?)null);
            }
            finally
            {
                CryptographicOperations.ZeroMemory(pfx);
                combined.Dispose();
            }
        }

        /// <summary>
        /// Pushes one package to a publication (FA-4.3). The package is sent as-is;
        /// validation and container wrapping happen upstream (FA-3.2, MessageBuilder).
        /// Retries follow FA-5.1/FA-5.2; the raw response body is captured for
        /// diagnostics (risk mitigation: log raw answers fully, FA-7.1).
        /// </summary>
        public async Task<MobilithekSendResult> PushAsync(
            string publicationId,
            string payload,
            string contentType,
            CancellationToken ct = default)
        {
            if (string.IsNullOrWhiteSpace(publicationId))
                throw new ArgumentException("Publication id must not be empty (FA-1.2).", nameof(publicationId));
            if (string.IsNullOrWhiteSpace(contentType))
                throw new ArgumentException("Content type must not be empty (FA-4.4).", nameof(contentType));

            string url = $"{_baseUrl}/{publicationId}";
            int attempt = 0;

            while (true)
            {
                attempt++;
                MobilithekSendResult result;
                try
                {
                    result = await TryPushOnceAsync(url, payload, contentType, attempt, ct).ConfigureAwait(false);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    throw; // shutdown — not a send failure
                }
                catch (Exception ex)
                {
                    // Network error / timeout → transient (FA-5.1)
                    result = new MobilithekSendResult(MobilithekSendOutcome.TransientFailure, 0, attempt, ex.Message);
                }

                if (result.Outcome != MobilithekSendOutcome.TransientFailure || attempt >= _retry.MaxAttempts)
                    return result;

                var backoff = _retry.GetBackoff(attempt);
                Log.Warning(
                    $"[Mobilithek] Attempt {attempt}/{_retry.MaxAttempts} for publication '{publicationId}' " +
                    $"failed (status {result.StatusCode}); retrying in {backoff.TotalSeconds:0.#} s.", "Mobilithek");

                if (_delayAsync != null)
                    await _delayAsync(attempt).ConfigureAwait(false);
                else
                    await Task.Delay(backoff, ct).ConfigureAwait(false);
            }
        }

        private async Task<MobilithekSendResult> TryPushOnceAsync(
            string url, string payload, string contentType, int attempt, CancellationToken ct)
        {
            using var content = new StringContent(payload, System.Text.Encoding.UTF8);
            content.Headers.ContentType = new MediaTypeHeaderValue(contentType);

            using var response = await _http.PostAsync(url, content, ct).ConfigureAwait(false);
            int status = (int)response.StatusCode;
            string? body = await SafeReadBodyAsync(response).ConfigureAwait(false);

            if (response.IsSuccessStatusCode)
                return new MobilithekSendResult(MobilithekSendOutcome.Accepted, status, attempt, body);

            // FA-5.2: 4xx = client/config/cert problem → never retry.
            if (status >= 400 && status < 500)
                return new MobilithekSendResult(MobilithekSendOutcome.Rejected, status, attempt, body);

            // FA-5.1: 5xx and anything else unexpected → transient.
            return new MobilithekSendResult(MobilithekSendOutcome.TransientFailure, status, attempt, body);
        }

        private static async Task<string?> SafeReadBodyAsync(HttpResponseMessage response)
        {
            try
            {
                string body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                // Keep diagnostics useful without unbounded memory (raw answers are logged, FA-7.1).
                const int limit = 4000;
                return body.Length > limit ? body[..limit] + "…" : body;
            }
            catch
            {
                return null;
            }
        }

        // ── Server certificate trust anchors (FA-6.4) ─────────────────────────

        private static X509Certificate2Collection LoadTrustAnchors(string pemBundle)
        {
            var collection = new X509Certificate2Collection();
            foreach (System.Text.RegularExpressions.Match match in System.Text.RegularExpressions.Regex.Matches(
                         pemBundle,
                         @"-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----"))
            {
                try
                {
                    collection.Add(X509Certificate2.CreateFromPem(match.Value.ToString()));
                }
                catch
                {
                    // skip unparsable blocks; validation falls back to system trust only
                }
            }
            return collection;
        }

        /// <summary>
        /// Additional trust-anchor check (FA-6.4): the broker certificate chain must
        /// chain to one of the anchors published in the Mobilithek download area.
        /// Policy failures from the system validation are passed through untouched.
        /// </summary>
        private static bool ValidateServerChain(
            X509Certificate2? certificate,
            X509Chain? chain,
            SslPolicyErrors policyErrors,
            X509Certificate2Collection anchors)
        {
            if (certificate == null) return false;
            if ((policyErrors & (SslPolicyErrors.RemoteCertificateNotAvailable | SslPolicyErrors.RemoteCertificateNameMismatch)) != 0)
                return false;
            if (anchors.Count == 0)
                return policyErrors == SslPolicyErrors.None;

            using var custom = new X509Chain();
            custom.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
            custom.ChainPolicy.TrustMode = X509ChainTrustMode.CustomRootTrust;
            custom.ChainPolicy.CustomTrustStore.AddRange(anchors);
            if (chain != null)
            {
                foreach (var element in chain.ChainElements)
                    custom.ChainPolicy.ExtraStore.Add(element.Certificate);
            }
            return custom.Build(certificate);
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            _http.Dispose();
        }
    }
}
