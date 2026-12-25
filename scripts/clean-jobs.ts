// Takes jobs that are too old off everybody's lists: npm run clean:jobs (only counts), npm run clean:jobs -- --yes (does it).
// Prints counts only, no names. A backup is made first.
import { loadEnv } from "./load-env";
loadEnv();
(async () => {
  const { listUsers } = await import("../lib/server/auth"), { cleanJobs, oldJobs } = await import("../lib/server/services/clean-jobs"), { applicationRepo } = await import("../lib/server/repositories"), { makeBackup } = await import("../lib/server/backup"), { isAdminAccount } = await import("../lib/server/usage");
  const yes = process.argv.includes("--yes"); if (yes) await makeBackup();
  let i = 0;
  for (const e of listUsers()) { const who = isAdminAccount(e) ? "The owner" : `Person ${++i}`, all = applicationRepo.list(e).length, n = yes ? cleanJobs(e) : oldJobs(e).length; console.log(`${who}: ${n} of ${all} saved jobs ${yes ? "taken off" : "are too old"}, ${all - n} ${yes ? "left" : "would stay"}.`); }
  console.log(yes ? "Each can be brought back for 90 days: Jobs, As a list, at the bottom." : "Nothing was changed. To do it: npm run clean:jobs -- --yes");
})().catch(e => { console.error((e as Error).message); process.exit(1); });
