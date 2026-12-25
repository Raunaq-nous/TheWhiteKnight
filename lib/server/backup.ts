import "server-only";
// A safe copy of everything, made while the app runs (SQLite's own backup, so
// it is never half a file), checked before it counts, 14 kept. It lies beside
// the database on the same machine: it undoes a mistake, not a lost server.
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { getDb } from "./db";

export const KEEP_BACKUPS = 14;
const NAME = /^careeros-\d{4}-\d{2}-\d{2}\.db$/;
export const backupDir = () => path.join(path.dirname(path.resolve(getDb().name)), "backups");
export function listBackups(): { file: string; at: Date; mb: number }[] {
  const dir = backupDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => NAME.test(f)).sort().reverse().map(f => { const s = fs.statSync(path.join(dir, f)); return { file: path.join(dir, f), at: s.mtime, mb: s.size / 1_048_576 }; });
}
export async function makeBackup(now = new Date()): Promise<string> {
  const dir = backupDir(), file = path.join(dir, `careeros-${now.toISOString().slice(0, 10)}.db`), part = `${file}.part`;
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.rmSync(part, { force: true });
  await getDb().backup(part);
  const copy = new Database(part);
  try {
    // One ordinary file, with nothing beside it to lose.
    copy.pragma("journal_mode = DELETE");
    if (copy.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("the copy did not pass its check");
    // Sign-ins and password links are of no use in a copy, and could be misused.
    copy.exec("DELETE FROM sessions; DELETE FROM extension_tokens; DELETE FROM singletons WHERE key = 'password_reset'");
  } finally { copy.close(); }
  fs.chmodSync(part, 0o600);
  fs.renameSync(part, file);
  for (const old of listBackups().slice(KEEP_BACKUPS)) fs.rmSync(old.file, { force: true });
  return file;
}
