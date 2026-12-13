import "server-only";
// Source health: a job source that fails 3 scan runs in a row is PAUSED.
// It is skipped (no request, no repeated error line every scan) and shown as
// paused on the Settings job-sources panel until the person resumes it or a
// probe (npm run probe:sources) shows it answers again. Any successful run
// resets the count. Server-wide, like the source budgets.

import { getDb } from "./db";

export const PAUSE_AFTER_FAILED_RUNS = 3;

export type SourceHealthEntry = {
  label: string;
  consecutiveFailures: number;
  lastError: string | null;
  lastFailedAt: string | null;
  pausedAt: string | null;
};

export type SourceHealthStore = {
  isPaused(key: string): boolean;
  /** One scan run's outcome for a source. Returns true when this failure paused it. */
  record(key: string, label: string, ok: boolean, error?: string): boolean;
  resume(key: string): void;
  /** Pauses a source now (e.g. a Workday tenant that failed verification), with the reason. */
  pause(key: string, label: string, reason: string): void;
  all(): Record<string, SourceHealthEntry>;
};

function makeStore(read: () => Record<string, SourceHealthEntry>, write: (v: Record<string, SourceHealthEntry>) => void, now: () => Date): SourceHealthStore {
  return {
    isPaused: key => !!read()[key]?.pausedAt,
    record(key, label, ok, error) {
      const all = read();
      const prev = all[key] ?? { label, consecutiveFailures: 0, lastError: null, lastFailedAt: null, pausedAt: null };
      if (ok) {
        if (prev.consecutiveFailures === 0 && !prev.pausedAt) return false;
        all[key] = { ...prev, label, consecutiveFailures: 0, pausedAt: null };
        write(all);
        return false;
      }
      const failures = prev.consecutiveFailures + 1;
      const pausing = failures >= PAUSE_AFTER_FAILED_RUNS && !prev.pausedAt;
      all[key] = { label, consecutiveFailures: failures, lastError: (error ?? "failed").slice(0, 300), lastFailedAt: now().toISOString(), pausedAt: pausing ? now().toISOString() : prev.pausedAt };
      write(all);
      return pausing;
    },
    pause(key, label, reason) {
      const all = read();
      const prev = all[key];
      all[key] = { label, consecutiveFailures: prev?.consecutiveFailures ?? 0, lastError: reason.slice(0, 300), lastFailedAt: now().toISOString(), pausedAt: prev?.pausedAt ?? now().toISOString() };
      write(all);
    },
    resume(key) {
      const all = read();
      if (!all[key]) return;
      all[key] = { ...all[key], consecutiveFailures: 0, pausedAt: null };
      write(all);
    },
    all: () => read(),
  };
}

/** In-memory store (tests, dry runs). */
export function memorySourceHealth(now: () => Date = () => new Date()): SourceHealthStore {
  let state: Record<string, SourceHealthEntry> = {};
  return makeStore(() => JSON.parse(JSON.stringify(state)), v => { state = v; }, now);
}

const OWNER = "__sources__";
const KEY = "source_health";

/** The persistent, server-wide store. */
export function dbSourceHealth(now: () => Date = () => new Date()): SourceHealthStore {
  return makeStore(
    () => {
      const row = getDb().prepare("SELECT data FROM singletons WHERE user_email = ? AND key = ?").get(OWNER, KEY) as { data: string } | undefined;
      try { return row ? JSON.parse(row.data) : {}; } catch { return {}; }
    },
    v => {
      getDb().prepare(`
        INSERT INTO singletons (user_email, key, data, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (user_email, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
      `).run(OWNER, KEY, JSON.stringify(v), new Date().toISOString());
    },
    now,
  );
}
