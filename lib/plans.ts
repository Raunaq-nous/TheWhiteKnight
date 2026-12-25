// THE PLANS. What each costs and may use. Every pass lasts 30 days, is paid
// once and never renews by itself. The limits are set so that even a person
// who uses all of a plan costs less than they paid (plans.test.ts checks it).

export type PlanId = "free" | "plus" | "pro";
export type Plan = {
  id: PlanId; name: string; /** Price in India, in rupees, and everywhere else, in dollars. Tax is inside both. */ inr: number; usd: number; line: string; gives: string[];
  /** Said only when finding people is open to customers (lib/server/source-terms.ts). */
  people: string[];
  /** Most AI the plan may use, in US dollars: over the 30 days, and on one day. */
  aiUsd: number; aiUsdDay: number;
  /** Paid web searches (people, company research): over the 30 days, and on one day. */
  searches: number; searchesDay: number;
  /** Jobs researched with messages on each daily list; each takes about 23 searches. */
  outreachADay: number;
};
export const PASS_DAYS = 30;
export const PLANS: Record<PlanId, Plan> = {
  free: { id: "free", name: "Free", inr: 0, usd: 0, line: "Find the jobs. Do the writing yourself.", aiUsd: 0, aiUsdDay: 0, searches: 0, searchesDay: 0, outreachADay: 0,
    gives: ["Jobs from company boards, remote boards and institutes, matched to your plan every day", "Your wall of saved jobs, contacts, wins and answers", "Competitions, fellowships and research lists", "Messages you write yourself, opened in Gmail ready to send"], people: [] },
  plus: { id: "plus", name: "Plus", inr: 499, usd: 19, line: "The best jobs each morning, with a resume for each.", aiUsd: 2.4, aiUsdDay: 0.3, searches: 90, searchesDay: 25, outreachADay: 0,
    gives: ["Everything in Free", "Jobs scored against your own experience, with the reasons", "A resume and cover letter written for each job", "\"What should change?\" on every draft", "Your book, practice moments and projects to help"],
    people: ["People found for about 4 jobs, with messages"] },
  pro: { id: "pro", name: "Pro", inr: 1499, usd: 49, line: "For a serious search: more jobs, more drafts.", aiUsd: 7, aiUsdDay: 0.8, searches: 460, searchesDay: 60, outreachADay: 1,
    gives: ["Everything in Plus", "About three times as many jobs scored and drafts written"],
    people: ["People found for about 20 jobs, with messages", "One job on a daily list comes with its people and messages ready"] },
};
export const PAID: PlanId[] = ["plus", "pro"];
export const RANK: Record<PlanId, number> = { free: 0, plus: 1, pro: 2 };
export const isPaid = (id: unknown): id is "plus" | "pro" => id === "plus" || id === "pro";
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Where the buyer pays: Razorpay in India, Dodo Payments everywhere else. */
export type Region = "in" | "world";
export const priceIn = (p: Plan, r: Region) => (r === "in" ? rupees(p.inr) : `$${p.usd}`);
export const money = (amount: number, currency: string) => (currency === "INR" ? rupees(amount / 100) : currency === "USD" ? `$${(amount / 100).toFixed(2)}` : `${(amount / 100).toFixed(2)} ${currency}`);
/** What a dollar sale leaves at worst: the highest sales tax in Europe is inside the price, then the payment company's fee. */
export const worstNetUsd = (p: Plan, { tax = 0.27, fee = 0.055, fixed = 0.4 } = {}): number => p.usd / (1 + tax) - (p.usd * fee + fixed);

/** The most a pass can cost the owner, in rupees, if every last bit of it is used: AI, searches and the payment fee. */
export function worstCostInr(p: Plan, { inrPerUsd = 100, usdPerSearch = 0.01, fee = 0.03 } = {}): number {
  return (p.aiUsd + p.searches * usdPerSearch) * inrPerUsd + p.inr * fee;
}
