// Next.js server start hook: registers the model gateway's storage hooks
// (call log, spend, chains, caps) in the Node runtime.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./lib/server/gateway-store");
    // A failed outbound request is logged with its real cause (host and
    // error code) and rethrown in plain English instead of "fetch failed".
    const { installFetchDiagnostics } = await import("./lib/net-error");
    installFetchDiagnostics("server");
    // One-time: clear saved model settings that name a model no longer
    // available. Never blocks or breaks start-up.
    import("./lib/server/model-settings-migration")
      .then(m => m.clearUnavailableModelSettings())
      .catch(e => console.error("[CareerOS migration] model setting cleanup failed:", e instanceof Error ? e.message : e));
  }
}
