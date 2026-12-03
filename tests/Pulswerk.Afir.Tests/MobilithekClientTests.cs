// MobilithekClientTests.cs – retry semantics (FA-5.1/5.2) via an in-memory handler,
// plus certificate-loading guards (FA-6.1/6.2). No real network, no real TLS.
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography.X509Certificates;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace Pulswerk.Afir.Tests
{
    /// <summary>Handler stub returning a scripted sequence of answers / throws.</summary>
    internal sealed class ScriptedHandler : HttpMessageHandler
    {
        private readonly Func<int, HttpResponseMessage> _script;
        public List<string> RequestedUrls { get; } = new();
        public List<string?> RequestedContentTypes { get; } = new();
        public int CallCount { get; private set; }

        public ScriptedHandler(Func<int, HttpResponseMessage> script) => _script = script;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            CallCount++;
            RequestedUrls.Add(request.RequestUri!.ToString());
            RequestedContentTypes.Add(request.Content?.Headers?.ContentType?.ToString());

            // Read (and thereby validate) the body so StringContent is consumed properly.
            _ = request.Content?.ReadAsByteArrayAsync();

            var response = _script(CallCount);
            response.RequestMessage = request;
            return Task.FromResult(response);
        }
    }

    public class MobilithekClientTests
    {
        private static MobilithekClient Create(ScriptedHandler handler, RetryPolicy? retry = null)
        {
            // delayAsync seam → no real sleeping; handlerFactory seam → bypass TLS wiring.
            return new MobilithekClient(
                "https://example.invalid/mobilithek/api/v1.0/publication",
                retry ?? new RetryPolicy(MaxAttempts: 3, BaseDelaySeconds: 0.001, MaxDelaySeconds: 0.001),
                delayAsync: _ => Task.CompletedTask,
                handlerFactory: () => handler);
        }

        private static HttpResponseMessage Status(HttpStatusCode code, string body = "") =>
            new(code) { Content = new StringContent(body) };

        [Fact]
        public async Task PushAsync_2xx_IsAccepted_AndPostsToPublicationUrl()
        {
            var handler = new ScriptedHandler(_ => Status(HttpStatusCode.OK, "ok"));
            using var client = Create(handler);

            var result = await client.PushAsync("936298491949047808", "{}", "application/vnd-dateXII-Exchange-3.0.0-json");

            Assert.True(result.Accepted);
            Assert.Equal(MobilithekSendOutcome.Accepted, result.Outcome);
            Assert.Equal(200, result.StatusCode);
            Assert.Equal(1, result.Attempts);
            Assert.Single(handler.RequestedUrls);
            Assert.EndsWith("/936298491949047808", handler.RequestedUrls[0]);
            // FA-4.4: content type is forwarded as configured.
            Assert.Contains("application/vnd-dateXII-Exchange-3.0.0-json", handler.RequestedContentTypes[0]);
        }

        [Fact]
        public async Task PushAsync_5xxThen2xx_RetriesAndIsAccepted()
        {
            // FA-5.1: 5xx is transient → retry; recovery on attempt 2.
            var handler = new ScriptedHandler(n =>
                n == 1 ? Status(HttpStatusCode.ServiceUnavailable, "down") : Status(HttpStatusCode.OK));
            using var client = Create(handler);

            var result = await client.PushAsync("dyn", "{}", "application/json");

            Assert.True(result.Accepted);
            Assert.Equal(2, result.Attempts);
            Assert.Equal(2, handler.CallCount);
        }

        [Fact]
        public async Task PushAsync_5xxAlways_ExhaustsRetriesAndIsTransient()
        {
            var handler = new ScriptedHandler(_ => Status(HttpStatusCode.BadGateway));
            using var client = Create(handler, new RetryPolicy(MaxAttempts: 3, BaseDelaySeconds: 0.001, MaxDelaySeconds: 0.001));

            var result = await client.PushAsync("dyn", "{}", "application/json");

            Assert.Equal(MobilithekSendOutcome.TransientFailure, result.Outcome);
            Assert.Equal(3, result.Attempts);   // exactly MaxAttempts
            Assert.Equal(3, handler.CallCount);
            Assert.Equal(502, result.StatusCode);
        }

        [Fact]
        public async Task PushAsync_4xx_IsRejected_WithoutRetry()
        {
            // FA-5.2: 4xx = config/cert problem → never retried.
            var handler = new ScriptedHandler(_ => Status(HttpStatusCode.Forbidden, "cert rejected"));
            using var client = Create(handler, new RetryPolicy(MaxAttempts: 5, BaseDelaySeconds: 0.001, MaxDelaySeconds: 0.001));

            var result = await client.PushAsync("dyn", "{}", "application/json");

            Assert.Equal(MobilithekSendOutcome.Rejected, result.Outcome);
            Assert.Equal(1, result.Attempts);   // no retry despite 5 allowed
            Assert.Equal(1, handler.CallCount);
            Assert.Equal(403, result.StatusCode);
            Assert.Contains("cert rejected", result.ResponseBody);
        }

        [Fact]
        public async Task PushAsync_NetworkError_IsTransient_AndRetried()
        {
            // Throwing handler simulates a socket/connection failure (FA-5.1).
            var handler = new ScriptedHandler(_ => throw new HttpRequestException("connection refused"));
            using var client = Create(handler, new RetryPolicy(MaxAttempts: 2, BaseDelaySeconds: 0.001, MaxDelaySeconds: 0.001));

            var result = await client.PushAsync("dyn", "{}", "application/json");

            Assert.Equal(MobilithekSendOutcome.TransientFailure, result.Outcome);
            Assert.Equal(0, result.StatusCode);
            Assert.Equal(2, result.Attempts);
            Assert.Contains("connection refused", result.ResponseBody);
        }

        [Fact]
        public async Task PushAsync_EmptyPublicationId_Throws()
        {
            var handler = new ScriptedHandler(_ => Status(HttpStatusCode.OK));
            using var client = Create(handler);

            await Assert.ThrowsAsync<ArgumentException>(
                () => client.PushAsync("  ", "{}", "application/json"));
        }

        [Fact]
        public async Task PushAsync_EmptyContentType_Throws()
        {
            var handler = new ScriptedHandler(_ => Status(HttpStatusCode.OK));
            using var client = Create(handler);

            await Assert.ThrowsAsync<ArgumentException>(
                () => client.PushAsync("dyn", "{}", "  "));
        }

        // ── Certificate loading guards (FA-6.1 / FA-6.2) ───────────────────────

        [Fact]
        public void LoadClientCertificate_MissingFile_ThrowsFileNotFound()
        {
            var missing = Path.Combine(Path.GetTempPath(), $"pulswerk-missing-{Guid.NewGuid():N}.p12");

            var ex = Assert.Throws<FileNotFoundException>(
                () => MobilithekClient.LoadClientCertificate(missing, passwordEnvVar: null));

            // NF-2: the message names the path but must never carry a password.
            Assert.Contains("not found", ex.Message, StringComparison.OrdinalIgnoreCase);
        }

        [Fact]
        public void LoadClientCertificate_EmptyPath_Throws()
        {
            Assert.Throws<ArgumentException>(
                () => MobilithekClient.LoadClientCertificate("  ", passwordEnvVar: null));
        }

        [Fact]
        public void ReadPasswordFromEnvironment_ReadsNamedVariable()
        {
            const string varName = "PULSWERK_TEST_CERT_PWD";
            try
            {
                Environment.SetEnvironmentVariable(varName, "s3cr3t");
                Assert.Equal("s3cr3t", MobilithekClient.ReadPasswordFromEnvironment(varName));
            }
            finally
            {
                Environment.SetEnvironmentVariable(varName, null);
            }
        }

        [Fact]
        public void ReadPasswordFromEnvironment_BlankName_MeansNoPassword()
        {
            Assert.Equal(string.Empty, MobilithekClient.ReadPasswordFromEnvironment(null));
            Assert.Equal(string.Empty, MobilithekClient.ReadPasswordFromEnvironment("   "));
        }

        [Fact]
        public void LoadClientCertificate_BadPassword_MentionsEnvVarNameOnly()
        {
            // Build a password-protected PKCS#12 on disk, then supply a WRONG password
            // via an env var and assert the failure message exposes only the variable
            // NAME (never a password value) — AK-6 / NF-2.
            string pfxPath = Path.Combine(Path.GetTempPath(), $"pulswerk-cert-{Guid.NewGuid():N}.pfx");
            const string varName = "PULSWERK_TEST_BADCERT_PWD";
            const string correctPassword = "correct horse";

            try
            {
                using (var real = TestCertificates.CreateSelfSigned())
                {
                    var bytes = real.Export(System.Security.Cryptography.X509Certificates.X509ContentType.Pfx, correctPassword);
                    File.WriteAllBytes(pfxPath, bytes);
                }

                Environment.SetEnvironmentVariable(varName, "wrong password");

                var ex = Assert.Throws<InvalidOperationException>(
                    () => MobilithekClient.LoadClientCertificate(pfxPath, varName));

                Assert.Contains(varName, ex.Message);                              // names the variable
                Assert.DoesNotContain("wrong password", ex.Message);              // but never its value
                Assert.DoesNotContain(correctPassword, ex.Message);
            }
            finally
            {
                Environment.SetEnvironmentVariable(varName, null);
                try { File.Delete(pfxPath); } catch { }
            }
        }

        [Fact]
        public void LoadClientCertificate_CombinedPem_PreservesPrivateKey()
        {
            string pemPath = Path.Combine(Path.GetTempPath(), $"pulswerk-combined-{Guid.NewGuid():N}.pem");
            try
            {
                using (var real = TestCertificates.CreateSelfSigned())
                using (var rsa = real.GetRSAPrivateKey()!)
                {
                    string pem = real.ExportCertificatePem() + "\n" + rsa.ExportPkcs8PrivateKeyPem();
                    File.WriteAllText(pemPath, pem);
                }

                using var loaded = MobilithekClient.LoadClientCertificate(pemPath, passwordEnvVar: null);
                Assert.True(loaded.HasPrivateKey);
            }
            finally
            {
                try { File.Delete(pemPath); } catch { }
            }
        }

        [Fact]
        public async Task PushAsync_CancelledDuringBackoff_ThrowsOperationCanceled()
        {
            var handler = new ScriptedHandler(_ => Status(HttpStatusCode.ServiceUnavailable));
            using var client = new MobilithekClient(
                "https://example.invalid/mobilithek/api/v1.0/publication",
                new RetryPolicy(MaxAttempts: 5, BaseDelaySeconds: 60, MaxDelaySeconds: 60),
                handlerFactory: () => handler);

            using var cts = new CancellationTokenSource(TimeSpan.FromMilliseconds(50));
            await Assert.ThrowsAnyAsync<OperationCanceledException>(
                () => client.PushAsync("dyn", "{}", "application/json", cts.Token));
        }
    }
}
