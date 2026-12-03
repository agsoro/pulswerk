// RetryPolicyTests.cs – backoff schedule (FA-5.1). The GetBackoff schedule is a
// pure function, so it is fully testable without any sleeping.
using System;
using Xunit;

namespace Pulswerk.Afir.Tests
{
    public class RetryPolicyTests
    {
        [Fact]
        public void GetBackoff_IsExponentialFromBase()
        {
            var policy = new RetryPolicy(MaxAttempts: 5, BaseDelaySeconds: 2, MaxDelaySeconds: 3600);

            Assert.Equal(TimeSpan.FromSeconds(2), policy.GetBackoff(1));   // 2 * 2^0
            Assert.Equal(TimeSpan.FromSeconds(4), policy.GetBackoff(2));   // 2 * 2^1
            Assert.Equal(TimeSpan.FromSeconds(8), policy.GetBackoff(3));   // 2 * 2^2
            Assert.Equal(TimeSpan.FromSeconds(16), policy.GetBackoff(4));  // 2 * 2^3
        }

        [Fact]
        public void GetBackoff_CapsAtMaxDelay()
        {
            var policy = new RetryPolicy(MaxAttempts: 30, BaseDelaySeconds: 2, MaxDelaySeconds: 10);

            Assert.Equal(TimeSpan.FromSeconds(10), policy.GetBackoff(10));  // 2*2^9 = 1024 → capped
            Assert.Equal(TimeSpan.FromSeconds(10), policy.GetBackoff(100)); // extreme attempt still capped
        }

        [Fact]
        public void GetBackoff_ClampsAttemptBelowOne()
        {
            var policy = new RetryPolicy(MaxAttempts: 5, BaseDelaySeconds: 3, MaxDelaySeconds: 3600);

            // Attempt < 1 is clamped to 1 → base delay (no negative/zero exponent surprise).
            Assert.Equal(TimeSpan.FromSeconds(3), policy.GetBackoff(0));
            Assert.Equal(TimeSpan.FromSeconds(3), policy.GetBackoff(-5));
        }

        [Fact]
        public void RetryPolicy_Defaults_AreSane()
        {
            var policy = new RetryPolicy();

            Assert.True(policy.MaxAttempts >= 1);
            Assert.True(policy.BaseDelaySeconds > 0);
            Assert.True(policy.MaxDelaySeconds >= policy.BaseDelaySeconds);
        }
    }
}
