export interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

function credentialsFrom(
  keyId: string | undefined,
  keySecret: string | undefined,
  webhookSecret: string | undefined,
): RazorpayCredentials | null {
  if (!keyId || !keySecret || !webhookSecret) return null;
  return { keyId, keySecret, webhookSecret };
}

/**
 * Development must never use shared live credentials. Prefer the isolated
 * test variables there, while allowing legacy test-only configurations.
 */
export function getRazorpayCredentials(env: NodeJS.ProcessEnv = process.env): RazorpayCredentials | null {
  if (env.NODE_ENV !== "production") {
    const isolatedTest = credentialsFrom(
      env.RAZORPAY_TEST_KEY_ID,
      env.RAZORPAY_TEST_KEY_SECRET,
      env.RAZORPAY_TEST_WEBHOOK_SECRET,
    );
    if (isolatedTest?.keyId.startsWith("rzp_test_")) return isolatedTest;

    const legacyTest = credentialsFrom(
      env.RAZORPAY_KEY_ID,
      env.RAZORPAY_KEY_SECRET,
      env.RAZORPAY_WEBHOOK_SECRET,
    );
    return legacyTest?.keyId.startsWith("rzp_test_") ? legacyTest : null;
  }

  const productionCredentials = credentialsFrom(
    env.RAZORPAY_KEY_ID,
    env.RAZORPAY_KEY_SECRET,
    env.RAZORPAY_WEBHOOK_SECRET,
  );
  return productionCredentials &&
    (productionCredentials.keyId.startsWith("rzp_live_") || productionCredentials.keyId.startsWith("rzp_test_"))
    ? productionCredentials
    : null;
}

export function configuredPaymentMode(env: NodeJS.ProcessEnv = process.env): "TEST" | "LIVE" | "UNAVAILABLE" {
  const credentials = getRazorpayCredentials(env);
  if (!credentials) return "UNAVAILABLE";
  return credentials.keyId.startsWith("rzp_test_")
    ? "TEST"
    : credentials.keyId.startsWith("rzp_live_")
      ? "LIVE"
      : "UNAVAILABLE";
}
