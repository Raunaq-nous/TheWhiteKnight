// The clamp, compress and top-band functions were removed with the single
// structure rebuild: a bullet is now selected whole or not at all (Part B
// text integrity), so their truncation tests were deleted. What is left in
// lib/resume-budget.ts is the budget constants.
import { describe, it, expect } from "vitest";
import { ONE_PAGE_BUDGET, TWO_PAGE_BUDGET, budgetForMaxPages } from "../resume-budget";

describe("budgetForMaxPages", () => {
  it("returns ONE_PAGE_BUDGET for maxPages 1 (or omitted)", () => {
    expect(budgetForMaxPages(1)).toEqual(ONE_PAGE_BUDGET);
  });

  it("returns TWO_PAGE_BUDGET for maxPages 2", () => {
    expect(budgetForMaxPages(2)).toEqual(TWO_PAGE_BUDGET);
  });

  it("TWO_PAGE_BUDGET expands roles, bullets-per-role, and the key-impact band beyond ONE_PAGE_BUDGET, never shrinks them", () => {
    expect(TWO_PAGE_BUDGET.experienceMaxRoles).toBeGreaterThan(ONE_PAGE_BUDGET.experienceMaxRoles);
    expect(TWO_PAGE_BUDGET.bulletsPerRoleMax).toBeGreaterThan(ONE_PAGE_BUDGET.bulletsPerRoleMax);
    expect(TWO_PAGE_BUDGET.totalExperienceBulletsMax).toBeGreaterThan(ONE_PAGE_BUDGET.totalExperienceBulletsMax);
    expect(TWO_PAGE_BUDGET.keyImpactMaxItems).toBeGreaterThan(ONE_PAGE_BUDGET.keyImpactMaxItems);
  });
});

