// The short note, recorded talks and events: consent, warnings, reminders, and storage per person.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
import { ask, ASKS, nextNote, NOBODY_YET, NO_DRAFT, noteFaults, noteText, openNote, reached, readers, todos, type AskKind, type Known } from "../known";
import * as EX from "../aim-examples";
import { dutyLines, titleRow } from "../duty-lines";
import { EMPTY, note, pageText, week } from "../aim";
import type { Contact } from "../contacts-store";
import { _resetDbForTesting } from "../server/db";
import { getKnown, saveKnown } from "../server/services/known-service";
import { CARRIED } from "../server/services/transfer";

const NOW = new Date("2027-01-10T09:00:00Z"), p = (id: string, x: Partial<Contact> = {}): Contact => ({ id, name: id, company: "Acme", role: "other", source: "manual", tags: [], createdAt: "", applicationSlugs: [], ...x }), k = (x: Partial<Known> = {}): Known => ({ ...NOBODY_YET, ...x });
const issue = (at: string, to: string[]) => ({ id: at, at, subject: "s", text: "t", to });
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "known-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); _resetDbForTesting(); });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; fs.rmSync(dir, { recursive: true, force: true }); });

describe("the note", () => {
  it("goes only to people who said yes, once each, with a real address", () => { expect(readers([p("Yes", { letter: "yes", email: "a@x.com" }), p("Twice", { letter: "yes", email: "A@x.com" }), p("Asked", { letter: "asked", email: "b@x.com" }), p("No", { letter: "no", email: "c@x.com" }), p("Never", { email: "d@x.com" }), p("Bad", { letter: "yes", email: "nope" })]).map(x => x.id)).toEqual(["Yes"]); });
  it("always says how to stop, and is held back until it is whole", () => {
    for (const format of ["one", "two", "quote"] as const) expect(noteText({ ...NO_DRAFT, format }, "Asha")).toContain('reply "stop"');
    expect(noteFaults({ ...NO_DRAFT, format: "two" }).stop).toHaveLength(4); const good = { ...NO_DRAFT, link: "https://a.com/x", why: "It changes who gets hired.", subject: "One" }; expect(noteFaults(good)).toEqual({ stop: [], better: [] }); expect(noteFaults({ ...good, link: "javascript:alert(1)" }).stop).toHaveLength(1); expect(noteFaults({ ...good, why: "word ".repeat(80) }).better).toHaveLength(1);
  });
  it("hides people from each other on every device, and says when it does not fit", () => {
    const m = { me: "me@x.com", bcc: ["a@x.com", "b@x.com"], subject: "Hi & bye", text: "One\nTwo" };
    for (const ua of ["Windows", "Android", "iPhone"]) { const u = openNote(m, { ua })!.url, bcc = u.match(/bcc=([^&]*)/)![1]; expect(decodeURIComponent(bcc)).toBe("a@x.com,b@x.com"); expect(u.replace(/bcc=[^&]*/, "")).not.toContain("a%40x.com"); expect(u).toContain("Hi%20%26%20bye"); }
    expect(openNote({ ...m, bcc: Array.from({ length: 500 }, (_, i) => `person${i}@example.com`) }, { ua: "Windows" })).toBeNull();
  });
  it("is due by its own rhythm, and people it reached are not drifting", () => {
    const x = k({ letter: { ...NOBODY_YET.letter, topic: "t", every: 7, issues: [issue("2027-01-01T00:00:00Z", ["A"])] } }), yes = [p("A", { letter: "yes", email: "a@x.com", lastContactedAt: "2026-01-01" }), p("B", { lastContactedAt: "2026-01-01" })];
    expect(nextNote(x)).toBe("2027-01-08"); expect(todos(x, yes, NOW).map(t => t.part)).toEqual(["note"]); expect(todos(x, [], NOW)).toEqual([]); expect(nextNote(k())).toBeNull(); expect(week(yes, EMPTY, NOW, reached(x, NOW)).drifting.map(c => c.id)).toEqual(["B"]);
  });
});
describe("talks and events", () => {
  it("remind at the right moment only", () => {
    const e = (id: string, date: string, meet: Known["events"][0]["meet"] = []) => ({ id, name: id, date, meet }), x = k({ show: { ...NOBODY_YET.show, episodes: [{ id: "1", name: "Ana", company: "", stage: "recorded" }, { id: "2", name: "Bo", company: "", stage: "out", thanked: true }, { id: "3", name: "Cy", company: "", stage: "agreed" }] }, events: [e("Soon", "2027-01-15"), e("Far", "2027-03-15"), e("Met", "2027-01-09", [{ name: "Di", company: "", met: true }, { name: "Ed", company: "", met: true, followed: true }]), e("Old", "2026-10-01", [{ name: "Fi", company: "", met: true }]), e("Just", "2027-01-08", [{ name: "Gus", company: "" }])] });
    const say = todos(x, [], NOW).map(t => t.say).join("\n"); for (const w of ["Thank Ana", "Cy said yes", "Soon is in 5 days", "Write to Di from Met", "Just: who did you meet"]) expect(say).toContain(w); for (const w of ["Bo", "Far", "Old", "Ed"]) expect(say).not.toContain(w);
  });
  it("messages and examples have no long dashes and no holes", () => {
    for (const a of Object.keys(ASKS) as AskKind[]) expect(ask(a, k(), { me: "Asha" })).not.toMatch(/[\u2014\u2013]|undefined/);
    expect(JSON.stringify(EX)).not.toMatch(/[\u2014\u2013]/); const page = { line: "I help clinics", strongest: [], jobs: ["Shorter queues"], proof: [{ text: "Cut waits by half", from: "" }], roles: [], notFor: [], blurb: "", headline: "", about: "", madeAt: "" }; expect(note("page", { ...EMPTY, page }, { me: "Asha", to: "Ana" })).toContain("Cut waits by half"); expect(pageText({ ...EMPTY, page })).not.toContain("NOT FOR ME");
  });
});
it("duties are pointed out, results are not", () => { expect(dutyLines({ experience: [{ company: "Acme", bullets: "Responsible for reporting\n- Managed a team of 8\nOversaw operations\nLed a team that cut waits\nBuilt a map" }] as never }).map(x => x.line)).toEqual(["Responsible for reporting", "Oversaw operations"]); expect(titleRow("CEO | COO | Strategy | Growth")).toBe(true); expect(titleRow("Engineer who ships | Pune")).toBe(false); });
it("is kept per person, refuses nonsense, and is in the copy of an account", () => {
  const x = k({ events: [{ id: "e", name: "Expo", date: "2027-01-01", link: "javascript:x", meet: [] }] }); expect(saveKnown("a@x.com", x).events[0].link).toBeUndefined(); expect(getKnown("b@x.com")).toEqual(NOBODY_YET); expect(() => saveKnown("a@x.com", { ...x, events: [{ id: "e", name: "", date: "soon", meet: [] }] })).toThrow("could not be saved"); expect(getKnown("a@x.com").events).toHaveLength(1); expect(CARRIED).toContain("known");
});
