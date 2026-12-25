import "server-only";
// WHAT MAY BE USED FOR PEOPLE WHO PAY. These sources do not allow use inside a
// paid product, or do not clearly say so (checked December 2026, reasons
// below). With plans on they are off for everyone but the owner, until the
// owner has a written yes and names them in SOURCES_CLEARED (docs/research/source-terms.md).
import { plansOn } from "./billing/passes";
import { isAdminAccount } from "./usage";

export const NEEDS_PERMISSION: Record<string, string> = {
  apollo: "for your own company's use only",
  remotive: "may not be shown behind a sign-up",
  adzuna: "needs a licence for anything that earns money",
  arbeitnow: "commercial use by arrangement",
  exa: "showing results to customers is not confirmed",
  workday: "its terms bar automated reading",
  hackernews: "commercial use is not allowed by the site",
  jina: "the free reader is not confirmed for commercial use",
  FresherFlow: "no licence given", speedyapply: "no licence given",
  "ML Contests": "licence unclear for use as data", "CCF deadlines": "no licence given", CTFtime: "for analysis and mobile apps only",
};
const cleared = () => new Set((process.env.SOURCES_CLEARED ?? "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean));
/** Whether a source may be used for this person. Null is a script or the owner's own machine work. */
export function mayUse(source: string, email: string | null): boolean {
  const key = Object.keys(NEEDS_PERMISSION).find(k => source.toLowerCase().startsWith(k.toLowerCase()));
  return !key || !email || cleared().has(key.toLowerCase()) || !plansOn() || isAdminAccount(email);
}
