// Makes a backup now: npm run backup. The daily run makes one by itself.
import { loadEnv } from "./load-env";
loadEnv();
(async () => { const { makeBackup, listBackups } = await import("../lib/server/backup"); const f = await makeBackup(); console.log(`Backup made and checked: ${f}\n${listBackups().length} kept.`); })().catch(e => { console.error(`No backup was made: ${(e as Error).message}`); process.exit(1); });
