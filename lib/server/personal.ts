import "server-only";
// The line between the owner's setup and everyone else's.
import { bucketsFromPlan, inferStage, planFromProfile, type CareerPlan } from "../career-plan";
import type { Profile } from "../profile";
import type { TargetBucket } from "../store";
import { settingsRepo } from "./repositories";
import { getUserSingleton, setUserSingleton } from "./user-singletons";
import { isOwner } from "./usage";

/** Every profile but the owner's carries a stage; the owner's never does, so the owner's rules keep applying to it alone. */
export function withStage(email: string, p: Profile): Profile {
  if (isOwner(email)) { if (!p.stage) return p; const { stage: _none, ...rest } = p; return rest; }
  return p.stage ? p : { ...p, stage: inferStage(p) };
}

export function savedPlan(email: string): CareerPlan | null { return getUserSingleton<CareerPlan>(email, "career_plan"); }
export function savePlan(email: string, plan: CareerPlan): void { setUserSingleton(email, "career_plan", plan); }

/** What jobs are scored against: the person's saved buckets once their plan is agreed, their draft plan before that, the owner's own for the owner. */
export function bucketsFor(email: string, profile: Profile | null): TargetBucket[] {
  const plan = profile && planFor(email, profile);
  return plan && !plan.confirmed ? bucketsFromPlan(plan) : settingsRepo.getBuckets(email);
}

/** The plan to match jobs with: the person's own, else one read from their profile. Null for the owner, who has their own setup. */
export function planFor(email: string, profile: Profile): CareerPlan | null {
  if (isOwner(email)) return null;
  return savedPlan(email) ?? planFromProfile(withStage(email, profile));
}
