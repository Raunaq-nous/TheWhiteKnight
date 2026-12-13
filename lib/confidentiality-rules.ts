// The forbidden-term rules as pure, client-safe functions (no fs). The
// server gate (lib/resume-confidentiality.ts) and the browser-side resume
// import (lib/profile-merge.ts) match terms the same way through this module.
import profileRulesConfig from "../config/profile-rules.json";

export type TermRule = { match: string; pattern?: string; replace: string | null; severity?: string; scope?: string };
export type TermRules = { forbiddenTerms: TermRule[]; neverCite: string[] };

export const EM_DASH = "—";

/** The rules in config/profile-rules.json, bundled. */
export const BUNDLED_TERM_RULES: TermRules = {
  forbiddenTerms: ((profileRulesConfig as { forbiddenTerms?: TermRule[] }).forbiddenTerms ?? []),
  neverCite: ((profileRulesConfig as { neverCite?: string[] }).neverCite ?? []),
};

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function rulePattern(rule: TermRule, flags: string): RegExp {
  return new RegExp(rule.pattern ?? escapeRegExp(rule.match), flags);
}

/** A scoped rule (e.g. consulting only) applies only within that scope; unscoped rules always apply. */
export function ruleApplies(rule: TermRule, archetype?: string): boolean {
  if (!rule.scope) return true;
  return rule.scope === archetype;
}

/** A term as a person reads it: the em dash rule prints as "em dash (—)", never as a bare mark that looks empty. */
export function termLabel(term: string): string {
  if (term === EM_DASH) return `em dash (${EM_DASH})`;
  return term.trim() ? `"${term}"` : "(empty term)";
}

export type TermFinding = { term: string; label: string; substitute: string | null };

/** Every rule the text breaks (unscoped rules, plus those scoped to `archetype`). */
export function findTerms(text: string, rules: TermRules = BUNDLED_TERM_RULES, archetype?: string): TermFinding[] {
  const out: TermFinding[] = [];
  for (const rule of rules.forbiddenTerms) {
    if (!ruleApplies(rule, archetype)) continue;
    if (rulePattern(rule, "i").test(text)) out.push({ term: rule.match, label: termLabel(rule.match), substitute: rule.replace });
  }
  for (const fact of rules.neverCite) {
    if (new RegExp(escapeRegExp(fact), "i").test(text)) out.push({ term: fact, label: termLabel(fact), substitute: null });
  }
  return out;
}

/** The text with every substitutable term replaced by its mandated substitute. */
export function substituteTerms(text: string, rules: TermRules = BUNDLED_TERM_RULES, archetype?: string): string {
  let result = text;
  for (const rule of rules.forbiddenTerms) {
    if (rule.replace === null || !ruleApplies(rule, archetype)) continue;
    // The em dash takes its surrounding spaces with it: "a — b" becomes "a, b".
    result = rule.match === EM_DASH && !rule.pattern
      ? result.replace(/\s*\u2014\s*/g, rule.replace.trimEnd() + " ")
      : result.replace(rulePattern(rule, "gi"), rule.replace);
  }
  return result;
}

/**
 * Punctuation never excludes content: every em dash in rendered text becomes
 * ", " (the em-dash rule's mandated substitute), taking its surrounding
 * spaces with it ("a — b" becomes "a, b").
 */
export function repairEmDashes(text: string): string {
  return text.includes(EM_DASH) ? text.replace(/\s*\u2014\s*/g, ", ").replace(/^,\s*/, "").replace(/,\s*$/, "") : text;
}
