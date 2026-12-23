// Which postings are the work this search is for: AI deployment, AI strategy
// and AI transformation roles. By title, deterministic and free, so whole
// company boards can be read without a model call. Pure and client-safe.

export type AiRoleFamily = "deployment_strategy" | "ai_transformation" | "applied_ai" | "forward_deployed" | "engagement";
export const AI_ROLE_FAMILY_LABEL: Record<AiRoleFamily, string> = {
  deployment_strategy: "AI deployment and strategy",
  ai_transformation: "AI transformation and adoption",
  applied_ai: "Applied AI",
  forward_deployed: "Forward deployed",
  engagement: "Engagement and solutions lead",
};

// `anywhere`: the title alone says it is AI work. Otherwise the employer must be an AI company.
const RULES: { family: AiRoleFamily; pattern: RegExp; fit: number; anywhere?: boolean }[] = [
  { family: "deployment_strategy", pattern: /\b(ai|agentic|gen ?ai)\b.{0,20}\b(deployment )?strateg(y|ist|ic)\b|\bstrateg(y|ist)\b.{0,20}\b(ai|agents?|agentic|gen ?ai)\b/i, fit: 100, anywhere: true },
  { family: "deployment_strategy", pattern: /\bdeployment strateg(ist|y)\b|\bagent strateg(ist|y)\b|\bdeployment (lead|manager|director)\b/i, fit: 100 },
  { family: "ai_transformation", pattern: /\b(ai|agentic|gen ?ai)\b.{0,20}\b(transformation|adoption|outcomes|success|enablement)\b|\btransformation\b.{0,20}\b(ai|agentic|gen ?ai)\b/i, fit: 95, anywhere: true },
  { family: "applied_ai", pattern: /\bapplied ai\b.{0,30}\b(architect|strateg\w+|lead|manager|partner|director|consultant)\b|\b(head|director|lead|manager)\b.{0,20}\bapplied ai\b/i, fit: 90, anywhere: true },
  { family: "forward_deployed", pattern: /\bforward[- ]deployed\b.{0,30}\b(strateg\w+|lead|manager|banker|investor|consultant|product|director|architect)\b|\b(head|director|lead|manager)\b.{0,20}\bforward[- ]deployed\b/i, fit: 85 },
  { family: "engagement", pattern: /\bengagement (manager|lead|director)\b|\bsolutions? (lead|consultant|director)\b|\bagent product manager\b/i, fit: 80 },
  { family: "forward_deployed", pattern: /\bforward[- ]deployed\b/i, fit: 65 },
  { family: "applied_ai", pattern: /\bapplied ai\b|\bai (solutions?|business) (architect|consultant|manager)\b/i, fit: 60 },
  { family: "engagement", pattern: /\bsolutions? architect\b/i, fit: 50 },
];

const NOT_THIS = /\b(intern|internship|graduate|junior|apprentice|recruit(er|ing)|talent|counsel|paralegal|content|campaigns?|pricing|proposal|capture|brand|social|media|workplace|payroll|sales development|account executive|sdr|bdr|creative|compensation|capacity|data cent(er|re))\b/i;
const HANDS_ON = /\b(software|backend|back-end|frontend|front-end|infrastructure|site reliability|data) engineer|research (scientist|engineer)|machine learning engineer\b/i;

export type AiRoleMatch = { family: AiRoleFamily; fit: number };

export function matchAiRole(title: string, opts: { aiCompany: boolean }): AiRoleMatch | null {
  if (NOT_THIS.test(title)) return null;
  for (const r of RULES) {
    if (!opts.aiCompany && !r.anywhere) continue;
    if (!r.pattern.test(title)) continue;
    return { family: r.family, fit: HANDS_ON.test(title) ? Math.min(r.fit, 45) : r.fit };
  }
  return null;
}
