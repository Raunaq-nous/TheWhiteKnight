// Finds AI deployment, strategy and transformation roles on every enabled
// target company's own board:
//   npm run find:ai-roles                 list them (nothing saved)
//   npm run find:ai-roles -- --save 5     also score the best 5 and add them to the pipeline
//   npm run find:ai-roles -- --all        include roles outside your locations
// Account: ADMIN_EMAIL, or --email <address>.
import "../lib/server/gateway-store";
import { profileRepo, settingsRepo } from "../lib/server/repositories";
import { getSeedProfile } from "../lib/profile";
import { DEFAULT_COMPANY_TARGETS } from "../lib/company-targets";
import { findAiRoles, runAiRoleSearch, saveAiRoles, withPipeline } from "../lib/server/services/ai-role-search";
import { planFor } from "../lib/server/personal";

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };

async function main() {
  const email = (arg("--email") ?? process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const profile = email ? profileRepo.get(email) : null;
  const save = Number(arg("--save") ?? 0);
  if (save && !profile) throw new Error("--save needs an account with a profile (set ADMIN_EMAIL)");
  const search = save
    ? withPipeline(email, await runAiRoleSearch(email))
    : (await findAiRoles({ targets: email ? settingsRepo.getCompanyTargets(email) : DEFAULT_COMPANY_TARGETS, profile: profile ?? { ...getSeedProfile(), locationsOpenTo: arg("--places") ?? "" }, plan: profile ? planFor(email, profile) : null })).search;
  const here = search.roles.filter(r => r.inPlace);
  console.log(`find:ai-roles   ${search.boards.length} boards read, ${search.roles.length} matching roles, ${here.length} in places you are open to`);
  for (const r of process.argv.includes("--all") ? search.roles : here.slice(0, 60)) console.log(`  ${String(r.fit).padStart(3)}  ${r.company.padEnd(16)} ${r.title.slice(0, 62).padEnd(62)} ${(r.location ?? "").slice(0, 34).padEnd(34)} ${r.label}\n       ${r.url}`);
  console.log("Boards:"); for (const b of search.boards) console.log(`  ${b.error ? "!" : " "} ${b.company.padEnd(28)} ${b.board.padEnd(40)} ${b.postings} postings, ${b.matched} matched${b.error ? `   ${b.error}` : ""}`);
  if (save) {
    const free = (search.roles as { url: string; company: string; inPlace: boolean; inPipeline?: boolean }[]).filter(r => r.inPlace && !r.inPipeline);
    // One per company first, so three saves are three companies.
    const first = free.filter((r, i) => free.findIndex(x => x.company === r.company) === i);
    const pick = [...first, ...free.filter(r => !first.includes(r))].slice(0, save).map(r => r.url);
    for (const r of await saveAiRoles(email, pick)) console.log(`  ${r.saved ? "SAVED" : "skipped"}  ${r.company}: ${r.title}  ${r.score !== undefined ? `${r.score}/10 ${r.recommendation}` : r.reason ?? ""}`);
  }
}
main().catch(e => { console.error(`find:ai-roles failed: ${(e as Error).message}`); process.exit(2); });
