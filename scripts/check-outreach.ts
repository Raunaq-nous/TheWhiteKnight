// Runs the outreach chain for one job with the real providers and prints it:
// the sourced problems and matching tools, the hiring manager and referrals,
// and a message to the first hiring manager and the founder.
//   npm run check:outreach -- <slug>      (no slug: the newest AI job in the pipeline)
// Account: ADMIN_EMAIL, or --email <address>. Nothing is saved, staged or sent.
import "../lib/server/gateway-store";
import { applicationRepo, profileRepo, settingsRepo } from "../lib/server/repositories";
import { providerKey } from "../lib/server/services/contact-search-service";
import { makeOutreachBrief } from "../lib/server/services/outreach-brief-service";
import { buildPeopleSet } from "../lib/server/services/people-set-service";
import { generateEvaluatedDraft } from "../lib/server/services/draft-service";
import { bestVideoLink } from "../lib/portfolio-catalog";
import type { ContactProfile } from "../lib/prompts";

async function main() {
  const i = process.argv.indexOf("--email");
  const email = ((i > 0 ? process.argv[i + 1] : process.env.ADMIN_EMAIL) ?? "").trim().toLowerCase();
  const slug = process.argv.slice(2).find((a, k, all) => !a.startsWith("--") && all[k - 1] !== "--email");
  const profile = email ? profileRepo.get(email) : null;
  if (!profile) throw new Error("no profile for this account (set ADMIN_EMAIL)");
  const apps = applicationRepo.list(email);
  const app = slug ? apps.find(a => a.slug === slug) : [...apps].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).find(a => a.sector === "AI" && a.jdRaw);
  if (!app) throw new Error(slug ? `no job with slug ${slug}` : "no AI job in the pipeline yet: run find:ai-roles -- --save 3 first");
  const saved = settingsRepo.getIntegrationSettings(email);
  const m = settingsRepo.getModelSettings(email);
  const provider = m.provider !== "together" ? { provider: m.provider, model: m.model, apiKey: m.apiKey } : undefined;
  console.log(`check:outreach   ${app.company}, ${app.role}\n\nPROBLEMS`);
  const brief = await makeOutreachBrief(email, app, providerKey("exa", saved).key, provider);
  for (const a of brief.angles) {
    console.log(`  * ${a.problem}\n    who: ${a.who}; ${a.step}\n    matters: ${a.whyItMatters}`);
    for (const e of a.evidence ?? []) console.log(`    "${e.quote}" (${e.title}${e.date ? `, ${e.date.slice(0, 10)}` : ""}) ${e.url}`);
    console.log(`    ${a.tool.name}: ${a.bridge} ${a.adapt}\n    demo, ${a.demo?.days} days: ${a.demo?.input} -> ${a.demo?.output} -> ${a.demo?.number}\n    wrong if: ${a.wrongIf}\n    ${bestVideoLink(a.tool)}`);
  }
  for (const x of brief.rejected ?? []) console.log(`  turned down: ${x.problem}\n    ${x.why.join("\n    ")}`);
  for (const n of brief.notes) console.log(`  note: ${n}`);
  console.log("\nPEOPLE");
  let targets: [ContactProfile, "outreach-hm" | "referral-dm" | "ceo-cold-email"][] = [];
  try {
    const set = await buildPeopleSet(app, profile, saved);
    for (const h of [set.hiringManager, ...set.otherManagers]) if (h) console.log(`  hiring manager  ${h.name}, ${h.title}   ${h.reasons.join("; ")}   ${h.linkedinUrl ?? ""}`);
    for (const f of set.founders ?? []) console.log(`  founder         ${f.name}, ${f.title}   ${f.linkedinUrl ?? ""}`);
    for (const r of set.referrals) console.log(`  referral        ${r.name}, ${r.title}   ${r.reasons.join("; ")}   ${r.linkedinUrl ?? ""}`);
    for (const n of set.notes) console.log(`  note: ${n}`);
    targets = [...(set.hiringManager ? [[set.hiringManager, "outreach-hm"] as [ContactProfile, "outreach-hm"]] : []), [set.founders?.[0] ?? { name: "[First Name]", company: app.company }, "ceo-cold-email"] as [ContactProfile, "ceo-cold-email"]];
  } catch (e) { console.log(`  could not search: ${(e as Error).message}`); }
  if (!brief.angles.length) { console.log("\nNothing was good enough to send, so no message was written. That is the intended answer, not a fault."); return; }
  if (!targets.length) targets = [[{ name: "[First Name]", company: app.company }, "ceo-cold-email"]];
  for (const [target, action] of targets) {
    const d = await generateEvaluatedDraft({ action, profile, app: { ...app, outreachBrief: brief }, target, providerSettings: provider });
    console.log(`\n--- ${action} to ${target.name}   confidentiality ${d.confidentiality.ok ? "ok" : `BLOCKED: ${d.confidentiality.labels.join(", ")}`}   reviewer ${d.evaluation.verdict}\n${d.text}`);
    for (const c of d.toCheck) console.log(`  FIX BEFORE SENDING  ${c}`);
  }
  console.log("\nNothing was saved, staged or sent.");
}
main().catch(e => { console.error(`check:outreach failed: ${(e as Error).message}`); process.exit(1); });
