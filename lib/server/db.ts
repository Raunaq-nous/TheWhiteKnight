import "server-only";
import Database from "better-sqlite3";
import path from "path";
import fs from "fs";

// DB lives in CAREEROS_PRIVATE_DIR (default: private/ next to cwd).
// Override the whole private dir with CAREEROS_PRIVATE_DIR, or override just
// the DB path with CAREEROS_DB_PATH (takes precedence over the derived path).
function privateDir(): string {
  return process.env.CAREEROS_PRIVATE_DIR ?? path.join(process.cwd(), "private");
}

function dbPath(): string {
  if (process.env.CAREEROS_DB_PATH) return process.env.CAREEROS_DB_PATH;
  const dir = privateDir();
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, "careeros.db");
}

// Global cache survives Next.js dev hot-reload without re-opening the file.
declare global {
  // eslint-disable-next-line no-var
  var __careeros_db: Database.Database | undefined;
}

function openDb(): Database.Database {
  const db = new Database(dbPath());
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  applySchema(db);
  return db;
}

function applySchema(db: Database.Database) {
  db.exec(`
    -- Collection tables: one row per entity, JSON blob + promoted index cols.
    CREATE TABLE IF NOT EXISTS applications (
      user_email  TEXT NOT NULL,
      id          TEXT NOT NULL,
      slug        TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'sourced',
      score       REAL NOT NULL DEFAULT 0,
      bucket      TEXT NOT NULL DEFAULT '',
      updated_at  TEXT NOT NULL,
      data        TEXT NOT NULL,
      PRIMARY KEY (user_email, id)
    );

    CREATE INDEX IF NOT EXISTS idx_applications_user
      ON applications (user_email, updated_at DESC);

    CREATE TABLE IF NOT EXISTS contacts (
      user_email  TEXT NOT NULL,
      id          TEXT NOT NULL,
      email       TEXT,
      linkedin    TEXT,
      updated_at  TEXT NOT NULL,
      data        TEXT NOT NULL,
      PRIMARY KEY (user_email, id)
    );

    CREATE INDEX IF NOT EXISTS idx_contacts_user
      ON contacts (user_email, updated_at DESC);

    CREATE TABLE IF NOT EXISTS notifications (
      user_email  TEXT NOT NULL,
      id          TEXT NOT NULL,
      dismissed   INTEGER NOT NULL DEFAULT 0,
      due_at      TEXT,
      updated_at  TEXT NOT NULL,
      data        TEXT NOT NULL,
      PRIMARY KEY (user_email, id)
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_user
      ON notifications (user_email, dismissed, due_at);

    -- Singleton table: profile, skill plan/status, settings, batch state, etc.
    CREATE TABLE IF NOT EXISTS singletons (
      user_email  TEXT NOT NULL,
      key         TEXT NOT NULL,
      data        TEXT NOT NULL,
      updated_at  TEXT NOT NULL,
      PRIMARY KEY (user_email, key)
    );

    -- Human-approval gate: staged external actions awaiting user decision.
    CREATE TABLE IF NOT EXISTS approvals (
      id             TEXT NOT NULL PRIMARY KEY,
      user_email     TEXT NOT NULL,
      action         TEXT NOT NULL,
      status         TEXT NOT NULL DEFAULT 'pending',
      token          TEXT,
      payload_digest TEXT,
      expires_at     TEXT,
      created_at     TEXT NOT NULL,
      resolved_at    TEXT,
      consumed_at    TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_approvals_user_status
      ON approvals (user_email, status, created_at DESC);

    -- Model gateway call log (lib/ai-gateway.ts): which provider and model
    -- served every call, with the token split and cost. Server-wide: the
    -- provider keys are server env vars.
    CREATE TABLE IF NOT EXISTS ai_calls (
      id                INTEGER PRIMARY KEY AUTOINCREMENT,
      at                TEXT NOT NULL,
      task              TEXT NOT NULL,
      provider          TEXT NOT NULL,
      model_requested   TEXT NOT NULL,
      model_served      TEXT NOT NULL,
      prompt_tokens     INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      reasoning_tokens  INTEGER NOT NULL DEFAULT 0,
      cost_usd          REAL NOT NULL DEFAULT 0,
      ok                INTEGER NOT NULL DEFAULT 1,
      error             TEXT,
      user_email        TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_ai_calls_task ON ai_calls (task, at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_calls_provider ON ai_calls (provider, at);

    -- Feedback events (lib/feedback.ts): approvals and rejections with an
    -- optional reason, unchecked builder bullets, draft edits, evaluator
    -- findings, status changes and replies. The playbook reflector reads them.
    CREATE TABLE IF NOT EXISTS feedback_events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_email  TEXT NOT NULL,
      at          TEXT NOT NULL,
      kind        TEXT NOT NULL,
      data        TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_feedback_user ON feedback_events (user_email, id DESC);

    -- Authentication (lib/server/auth.ts): users, sessions and invites live
    -- here so login never depends on an outside service. A session stores
    -- only the SHA-256 of its token; the token itself is only in the cookie.
    CREATE TABLE IF NOT EXISTS users (
      email          TEXT PRIMARY KEY,
      password_hash  TEXT NOT NULL,
      role           TEXT NOT NULL DEFAULT 'user',
      created_at     TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash  TEXT PRIMARY KEY,
      user_email  TEXT NOT NULL,
      created_at  TEXT NOT NULL,
      expires_at  TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_email);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions (expires_at);

    -- Codes for the browser extension. Each can only READ approved kits (app/api/extension).
    CREATE TABLE IF NOT EXISTS extension_tokens (
      token_hash  TEXT PRIMARY KEY,
      user_email  TEXT NOT NULL,
      created_at  TEXT NOT NULL,
      expires_at  TEXT NOT NULL,
      last_used_at TEXT
    );

    -- Plans (lib/server/billing). A payment outlives the account it was for,
    -- without the address: the books must stay complete.
    CREATE TABLE IF NOT EXISTS payments (
      order_id     TEXT PRIMARY KEY,
      user_email   TEXT,
      plan         TEXT NOT NULL,
      amount       INTEGER NOT NULL,
      status       TEXT NOT NULL DEFAULT 'created',
      payment_id   TEXT UNIQUE,
      created_at   TEXT NOT NULL,
      paid_at      TEXT,
      refunded_at  TEXT,
      test         INTEGER NOT NULL DEFAULT 0,
      provider     TEXT NOT NULL DEFAULT 'razorpay',
      currency     TEXT NOT NULL DEFAULT 'INR'
    );
    CREATE INDEX IF NOT EXISTS idx_payments_user ON payments (user_email, created_at DESC);
    CREATE TABLE IF NOT EXISTS passes (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      user_email  TEXT NOT NULL,
      plan        TEXT NOT NULL,
      starts_at   TEXT NOT NULL,
      ends_at     TEXT NOT NULL,
      source      TEXT NOT NULL DEFAULT 'paid',
      order_id    TEXT UNIQUE
    );
    CREATE INDEX IF NOT EXISTS idx_passes_user ON passes (user_email, ends_at);

    -- Jobs taken off for age (services/clean-jobs.ts), kept a while so they can come back.
    CREATE TABLE IF NOT EXISTS removed_jobs (
      user_email  TEXT NOT NULL,
      id          TEXT NOT NULL,
      why         TEXT NOT NULL,
      removed_at  TEXT NOT NULL,
      data        TEXT NOT NULL,
      PRIMARY KEY (user_email, id)
    );

    -- People who asked for an invite on the front page. Gone once they join.
    CREATE TABLE IF NOT EXISTS waitlist (
      email       TEXT PRIMARY KEY,
      wants       TEXT NOT NULL DEFAULT '',
      created_at  TEXT NOT NULL,
      code        TEXT,
      invited_at  TEXT
    );

    CREATE TABLE IF NOT EXISTS invites (
      code        TEXT PRIMARY KEY,
      used        INTEGER NOT NULL DEFAULT 0,
      used_by     TEXT,
      created_at  TEXT NOT NULL
    );
  `);

  // Additive migrations for DBs created before these columns existed.
  for (const col of ["payload_digest TEXT", "expires_at TEXT"]) {
    const name = col.split(" ")[0];
    const exists = (db.prepare("PRAGMA table_info(approvals)").all() as { name: string }[])
      .some(r => r.name === name);
    if (!exists) {
      db.exec(`ALTER TABLE approvals ADD COLUMN ${col}`);
    }
  }
  // A link the owner made by hand lets that person in for free. Links made before this were all of that kind,
  // except those for people on the waiting list.
  if (!(db.prepare("PRAGMA table_info(invites)").all() as { name: string }[]).some(r => r.name === "gift")) {
    db.exec("ALTER TABLE invites ADD COLUMN gift TEXT");
    db.exec("UPDATE invites SET gift = 'plus' WHERE code NOT IN (SELECT code FROM waitlist WHERE code IS NOT NULL)");
  }
  if (!(db.prepare("PRAGMA table_info(passes)").all() as { name: string }[]).some(r => r.name === "used_usd")) db.exec("ALTER TABLE passes ADD COLUMN used_usd REAL NOT NULL DEFAULT 0");
  // Payments from outside India came after the first version.
  for (const [name, col] of [["provider", "TEXT NOT NULL DEFAULT 'razorpay'"], ["currency", "TEXT NOT NULL DEFAULT 'INR'"]])
    if (!(db.prepare("PRAGMA table_info(payments)").all() as { name: string }[]).some(r => r.name === name)) db.exec(`ALTER TABLE payments ADD COLUMN ${name} ${col}`);
  // Whose AI call it was (daily allowance per person).
  if (!(db.prepare("PRAGMA table_info(ai_calls)").all() as { name: string }[]).some(r => r.name === "user_email")) db.exec("ALTER TABLE ai_calls ADD COLUMN user_email TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS idx_ai_calls_user ON ai_calls (user_email, at)");
}

export function getDb(): Database.Database {
  if (!global.__careeros_db) {
    global.__careeros_db = openDb();
  }
  return global.__careeros_db;
}

/** Close and clear the cached DB instance. Only call from test setup. */
export function _resetDbForTesting(): void {
  if (global.__careeros_db) {
    global.__careeros_db.close();
    global.__careeros_db = undefined;
  }
}
