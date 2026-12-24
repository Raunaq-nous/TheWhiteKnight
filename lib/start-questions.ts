// THE FEW QUESTIONS worth asking a new person, given what their documents
// already say. An answer about a role is kept in their own words as resume
// lines. Pure and client-safe.

import type { CareerStage } from "./career-plan";
import type { Profile } from "./profile";

export type StartQuestion = {
  id: string;
  ask: string;
  hint: string;
  /** Where the answer goes. role: lines under that role; project: that project's text; field: a profile field; plan: what they want. */
  to: { kind: "role"; roleId: string } | { kind: "project"; name: string } | { kind: "field"; field: "yearsOfExperience" | "phone" | "location" } | { kind: "note" } | { kind: "new-role" };
  long?: boolean;
};

const lines = (t: string | undefined) => (t ?? "").split("\n").map(l => l.trim()).filter(Boolean);

export function startQuestions(p: Profile, stage: CareerStage): StartQuestion[] {
  const out: StartQuestion[] = [];
  const add = (q: StartQuestion) => out.push(q);
  if (!p.location?.trim()) add({ id: "location", ask: "Where do you live now?", hint: "City and country", to: { kind: "field", field: "location" } });
  if (!p.experience.length && stage !== "student") add({ id: "roles", ask: "Where have you worked? One per line, newest first.", hint: "Head of Design, Studio Name, 2021 to now, Mumbai", to: { kind: "new-role" }, long: true });
  // Thin roles, newest first: the detail a resume or LinkedIn page often leaves out.
  for (const e of p.experience.filter(x => lines(x.bullets).length < 2).slice(0, 4)) {
    const lead = /\b(head|lead|director|manager|founder|chief)\b/i.test(e.role);
    add({
      id: `role-${e.id}`, to: { kind: "role", roleId: e.id }, long: true,
      ask: `What did you do as ${e.role} at ${e.company}? Two to four lines, one thing per line.`,
      hint: lead ? "What you were in charge of, how many people, what shipped, what changed because of it" : "What you made or ran, for whom, and what changed because of it",
    });
  }
  if (!["student", "early"].includes(stage) && !p.yearsOfExperience?.trim()) add({ id: "years", ask: "How many years have you worked in this field?", hint: "For example 10", to: { kind: "field", field: "yearsOfExperience" } });
  if (stage === "student") {
    add({ id: "available", ask: "When can you start, and for how long?", hint: "For example: internship from May to July 2027; full time from July 2028", to: { kind: "note" } });
    if (!(p.projects ?? []).length) add({ id: "projects", ask: "What have you built, for class or for yourself? One per line.", hint: "Name: what it does", to: { kind: "note" }, long: true });
  }
  add({ id: "permit", ask: "Where can you work without a visa?", hint: "For example: India", to: { kind: "note" } });
  return out.slice(0, 7);
}

const newId = () => Math.random().toString(36).slice(2, 10);

/** Puts answers where they belong. Their words are kept; nothing is rewritten. */
export function applyAnswers(p: Profile, questions: StartQuestion[], answers: Record<string, string>): Profile {
  let next: Profile = { ...p };
  for (const q of questions) {
    const a = (answers[q.id] ?? "").trim();
    if (!a) continue;
    const said = lines(a).map(l => l.replace(/^[-*\u2022]\s*/, ""));
    const to = q.to;
    if (to.kind === "field") next = { ...next, [to.field]: a };
    else if (to.kind === "role") next = { ...next, experience: next.experience.map(e => (e.id === to.roleId ? { ...e, bullets: [...lines(e.bullets), ...said].join("\n") } : e)) };
    else if (to.kind === "project") next = { ...next, projects: next.projects.map(x => (x.name === to.name ? { ...x, description: [x.description, a].filter(Boolean).join(" ") } : x)) };
    else if (to.kind === "new-role") next = {
      ...next, experience: [...next.experience, ...said.map(l => {
        const [role = l, company = "", tenure = "", location = ""] = l.split(/\s*[,|]\s*/);
        return { id: newId(), role, company, tenure, location, current: /\b(now|present|current)\b/i.test(tenure), bullets: "" };
      })],
    };
    else if (q.id === "projects") next = {
      ...next, projects: [...(next.projects ?? []), ...said.map(l => {
        const [name, ...rest] = l.split(/:\s*/);
        return { id: newId(), name: name.trim(), description: rest.join(": ").trim() || name.trim(), stack: "", outcomes: "", kind: "side_build" as const, kindConfirmed: true };
      })],
    };
    else next = { ...next, voiceNotes: [next.voiceNotes, `${q.ask} ${a}`].filter(Boolean).join("\n") };
  }
  return next;
}
