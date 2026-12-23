// The rules in config/profile-rules.json name the current employer by a
// neutral label (this repository is public), while the profile holds the real
// name. A rule written for the label therefore applies to the profile's
// CURRENT role, but only in the profile the rules were written for: at least
// two of the other employers the rules name must be in it too, so the rules
// never touch another person's current job. Pure and client-safe.

import profileRulesConfig from "../config/profile-rules.json";
import { namesMatch } from "./profile-merge";

export const CURRENT_EMPLOYER_LABEL = "Global Strategy Consultancy and Company";

type Role = { company: string; tenure?: string | null; current?: boolean };

const OTHER_RULE_EMPLOYERS = Object.keys((profileRulesConfig as { employerLocations?: Record<string, string> }).employerLocations ?? {})
  .filter(n => n !== CURRENT_EMPLOYER_LABEL);

const isRuleEmployer = (company: string) => OTHER_RULE_EMPLOYERS.some(n => namesMatch(n, company));

/** The profile's name for the employer the rules call CURRENT_EMPLOYER_LABEL, or null. */
export function currentEmployerIn(roles: Role[] | undefined): string | null {
  const list = roles ?? [];
  const labelled = list.find(r => namesMatch(r.company, CURRENT_EMPLOYER_LABEL));
  if (labelled) return labelled.company;
  const others = OTHER_RULE_EMPLOYERS.filter(n => list.some(r => namesMatch(n, r.company)));
  if (others.length < 2) return null;
  const current = list.filter(r => !isRuleEmployer(r.company) && (r.current === true || /\b(present|current|now)\b/i.test(r.tenure ?? "")));
  const names = [...new Set(current.map(r => r.company))];
  return names.length === 1 || (names.length > 1 && names.every(n => namesMatch(n, names[0]))) ? names[0] : null;
}

/** The name to look a role up by in the rules: the label for the current employer, else the company itself. */
export function ruleEmployerName(company: string, roles: Role[] | undefined): string {
  const current = currentEmployerIn(roles);
  return current && namesMatch(current, company) ? CURRENT_EMPLOYER_LABEL : company;
}
