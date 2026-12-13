// Profile health check (read-only):
//   npm run check:profile -- <userEmail>
// Lists every role (company | title | dates), then every issue: unconfirmed
// project kinds, the same engagement in two places, duplicate education and
// publication lines, repeated phrases, missing sector data or links, and
// forbidden terms with the proposed substitute. Nothing is changed: fixes
// are applied from the profile page, one approval at a time.
import { profileRepo } from "../lib/server/repositories";
import { profileHealth, type HealthIssueKind } from "../lib/profile-health";

const TITLES: Record<HealthIssueKind, string> = {
  project_kind: "Project kinds to confirm",
  duplicate_engagement: "Same engagement in two places",
  duplicate_line: "Duplicate education or publication lines",
  repeated_phrase: "Repeated phrases",
  missing_data: "Missing data",
  forbidden_term: "Forbidden terms (resumes leave these out until fixed)",
  em_dash: "Em dashes (rendered as \", \" on resumes; fix at the source)",
};

function main(): void {
  const email = process.argv[2];
  if (!email) { console.error("Usage: npm run check:profile -- <userEmail>"); process.exit(1); }
  const profile = profileRepo.get(email);
  if (!profile) { console.error(`No profile for ${email}.`); process.exit(1); }
  const r = profileHealth(profile);
  console.log(`Profile health: ${profile.name || email}`);
  console.log(`\nRoles (${r.roles.length}), newest first:`);
  for (const x of r.roles) console.log(`  ${x.company} | ${x.title} | ${x.dates}${x.location ? ` | ${x.location}` : ""}${x.current ? "  (current)" : ""}${x.excludedFromResume ? "  (left off resumes)" : ""}`);
  for (const kind of Object.keys(TITLES) as HealthIssueKind[]) {
    const list = r.issues.filter(i => i.kind === kind);
    console.log(`\n${TITLES[kind]}: ${list.length}`);
    for (const i of list) console.log(`  - ${i.message}${i.fix ? `  [fix on the profile page: ${i.fixLabel}]` : ""}`);
  }
  console.log(`\n${r.issues.length} issue(s). Nothing was changed.`);
}

main();
