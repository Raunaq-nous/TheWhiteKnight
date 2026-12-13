// One-off repair: applications saved with LinkedIn page text in the company
// or role ("See who PwC Malaysia has hired for this role").
//   npm run repair:linkedin -- <userEmail>                 lists each, with the corrected value proposed (changes nothing)
//   npm run repair:linkedin -- <userEmail> --apply 1,3     applies only the numbered proposals you approve
import { applicationRepo } from "../lib/server/repositories";
import { linkedInRepairs } from "../lib/linkedin-intake";

function main(): void {
  const [email, flag, list] = process.argv.slice(2);
  if (!email) { console.error("Usage: npm run repair:linkedin -- <userEmail> [--apply 1,2,...]"); process.exit(1); }
  const apps = applicationRepo.list(email);
  const repairs = linkedInRepairs(apps);
  if (!repairs.length) { console.log(`No application for ${email} has LinkedIn page text in its company or role.`); return; }
  console.log(`${repairs.length} proposal(s):`);
  repairs.forEach((r, i) => console.log(`  ${i + 1}. ${r.slug} ${r.field}: "${r.current}" -> "${r.proposed || "(empty: edit by hand)"}"`));
  if (flag !== "--apply") { console.log(`\nNothing changed. To apply the ones you approve: npm run repair:linkedin -- ${email} --apply 1,2`); return; }
  const chosen = new Set((list ?? "").split(",").map(x => Number(x.trim())).filter(n => n >= 1 && n <= repairs.length));
  if (!chosen.size) { console.error("--apply needs the numbers of the proposals to apply, e.g. --apply 1,3"); process.exit(1); }
  for (const n of chosen) {
    const r = repairs[n - 1];
    if (!r.proposed) { console.log(`  ${n}. skipped: no corrected value to apply; edit ${r.slug} by hand`); continue; }
    applicationRepo.update(email, r.id, { [r.field]: r.proposed });
    console.log(`  ${n}. applied: ${r.slug} ${r.field} = "${r.proposed}"`);
  }
}

main();
