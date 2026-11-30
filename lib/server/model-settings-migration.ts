import "server-only";
// ONE-TIME MIGRATION: clears saved model settings that name a model that is
// no longer available (Together moved DeepSeek-V4-Pro, and then Llama 3.3 70B
// Turbo, to dedicated endpoints only). A cleared setting falls back to the
// default. Logs exactly what it cleared. Runs at server start; marked done
// only when every saved Together model could be judged, so an outage at
// start-up means it tries again next time rather than leaving a bad setting.

import { getDb } from "./db";
import { isKnownNonServerless, probeTogetherModel, type ModelProbe } from "../ai-client";

export const MIGRATION_KEY = "model_settings_cleanup_v1";
const OWNER = "__migrations__";

export type MigrationResult = {
  alreadyDone: boolean;
  cleared: { userEmail: string; provider: string; model: string; reason: string }[];
  inconclusive: { userEmail: string; model: string; why: string }[];
};

export async function clearUnavailableModelSettings(
  opts: { probe?: (model: string) => Promise<ModelProbe>; log?: (line: string) => void; hasTogetherKey?: boolean } = {},
): Promise<MigrationResult> {
  const log = opts.log ?? ((l: string) => console.log(l));
  const db = getDb();
  const done = db.prepare("SELECT 1 FROM singletons WHERE user_email = ? AND key = ?").get(OWNER, MIGRATION_KEY);
  if (done) return { alreadyDone: true, cleared: [], inconclusive: [] };

  const probe = opts.probe ?? probeTogetherModel;
  const hasKey = opts.hasTogetherKey ?? !!process.env.TOGETHER_API_KEY;
  const rows = db.prepare("SELECT user_email, data FROM singletons WHERE key = 'model_settings'").all() as { user_email: string; data: string }[];
  const result: MigrationResult = { alreadyDone: false, cleared: [], inconclusive: [] };
  const verdicts = new Map<string, ModelProbe>();

  for (const row of rows) {
    let s: { provider?: string; model?: string };
    try { s = JSON.parse(row.data); } catch { continue; }
    // Only Together settings can be judged here; a person's own Anthropic or
    // OpenAI model and key are left alone.
    if ((s.provider ?? "together") !== "together" || !s.model) continue;

    let reason: string | null = null;
    if (isKnownNonServerless(s.model)) {
      reason = "known to need a dedicated endpoint";
    } else if (hasKey) {
      let v = verdicts.get(s.model);
      if (!v) { v = await probe(s.model); verdicts.set(s.model, v); }
      if (v.status === "not-serverless") reason = `Together refuses it as non-serverless${v.code ? ` (${v.code})` : ""}`;
      else if (v.status === "error") result.inconclusive.push({ userEmail: row.user_email, model: s.model, why: v.detail ?? `HTTP ${v.httpStatus ?? "error"}` });
    } else {
      result.inconclusive.push({ userEmail: row.user_email, model: s.model, why: "TOGETHER_API_KEY is not set, so availability could not be checked" });
    }
    if (reason) {
      db.prepare("DELETE FROM singletons WHERE user_email = ? AND key = 'model_settings'").run(row.user_email);
      result.cleared.push({ userEmail: row.user_email, provider: "together", model: s.model, reason });
      log(`[CareerOS migration] cleared saved model setting for ${row.user_email}: together ${s.model} (${reason}); the default applies`);
    }
  }
  for (const i of result.inconclusive) log(`[CareerOS migration] kept saved model setting for ${i.userEmail}: together ${i.model} (could not check: ${i.why}); will check again at next start`);

  if (!result.inconclusive.length) {
    db.prepare(`
      INSERT INTO singletons (user_email, key, data, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_email, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
    `).run(OWNER, MIGRATION_KEY, JSON.stringify({ at: new Date().toISOString(), cleared: result.cleared.map(c => ({ user: c.userEmail, model: c.model, reason: c.reason })) }), new Date().toISOString());
    log(`[CareerOS migration] ${MIGRATION_KEY}: ${result.cleared.length ? `cleared ${result.cleared.length} saved model setting(s)` : "nothing to clear"}; done`);
  }
  return result;
}
