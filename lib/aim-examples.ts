// Short examples and advice adapted from "You Are the Product" (Umbrex), used
// with the publisher's written permission and credited where they are shown.
// The repository is public: the book itself never goes in it.
import type { Way } from "./aim";
export const EXAMPLES = {
  line: ["I help private-equity-backed services companies widen margins and grow, through a steady operating rhythm.", "I help growing software companies make revenue predictable by rebuilding how they sell."],
  headline: ["Operator who scales services businesses: growth, margin, steady execution.", "Software revenue leader: builds a repeatable pipeline and predictable growth.", "Multi-site healthcare operations: better margin, throughput and patient experience."],
  proof: ["Inherited falling margins; redesigned pricing and costs; gross margin up 3.5 points in 12 months.", "Eight sites, no shared rhythm; set one up; 40% fewer late deliveries.", "A merger had stalled; set clear owners and a weekly review; savings delivered and customers stayed."],
  kind: ["Small digital health companies owned by investors that need to scale and fix margins; role: head of operations", "Large medical device makers with many sites; role: general manager", "Business software companies with 30 to 150 million in revenue that need a repeatable way to sell; role: head of revenue"],
  out: ["They filled this role last quarter; I would look again if a wider role opens", "Their focus now is cutting costs, and I am best at growth", "The roles there coordinate more than they own", "The travel does not work for me"],
} as const;
export const CHANGES = ["A new leader joined", "They raised money", "They bought or merged with a company", "They launched something new", "They are growing fast and it shows", "They opened a new place", "A problem was in the news"] as const;
export const WAY_ADVICE: Record<Way, string> = {
  intro: "The strongest. Best for senior people and places that are not hiring yet. Make it easy: give them two lines to forward.",
  direct: "Works best at smaller and founder-led companies, with a reason to write now. Silence is normal.",
  recruiter: "Good when a role is already open. They work for the employer, so never make them your only way.",
  events: "Good where the same people meet again and again. Choose one or two, and decide before who you want to meet.",
  public: "Slow, and it adds up. Being known makes every other way easier.",
};
export const IN_THE_CALL = ["Say in 20 seconds what you are looking for, then show the list early.", "Ask: what do you think of this list? Then stop talking.", "If they are vague: who is missing? Who would you cross off? Which three are most realistic for me?", "Then the ones you left out: what do you think of these?", "Listen for a way in: who is the right person to know there? Which event do these people go to?", "End by saying what you will add, take off and start with, and one next step."] as const;
