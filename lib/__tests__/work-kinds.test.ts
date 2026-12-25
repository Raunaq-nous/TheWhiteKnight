import { describe, it, expect } from "vitest";
import { kindsOf, reachOf, yearsAsked } from "../work-kinds";
import { matchPlanJob, planFromProfile } from "../career-plan";
import { remoteQueries } from "../server/services/ai-role-search";
import { designer, student } from "./people-personas";

describe("kinds of work", () => {
  it.each([["Software Engineer Intern", "", "", ["internship"]], ["SDE Intern (6 months)", "", "", ["internship", "long-internship"]], ["Backend Intern", "The internship runs for 6 to 12 months.", "", ["internship", "long-internship"]], ["Software Intern", "We were founded 12 months ago.", "", ["internship"]],
    ["Working Student Software Engineering", "", "", ["part-time"]], ["Python Developer", "", "Part-time", ["part-time"]], ["Research Assistant, NLP", "", "", ["research"]], ["Junior Research Fellow", "", "", ["research"]], ["Graduate Software Engineer", "", "", ["first-job"]], ["React Developer", "", "Freelance", ["freelance"]], ["Software Engineer", "", "Full Time", []]])("%s", (t, text, hint, k) => expect(kindsOf(t, text, hint).sort()).toEqual([...k].sort()));
  it("the years asked are the strict ones", () => { expect(yearsAsked("3+ years of experience in Go; 1+ years with AWS experience")).toBe(3); expect(yearsAsked("0-2 years of experience")).toBe(0); expect(yearsAsked("Over the last 10 years we grew")).toBeNull(); expect(yearsAsked("Freshers are welcome")).toBe(0); expect(yearsAsked("")).toBeNull(); });
});

describe("where", () => {
  const at = (location: string | undefined, x: object = {}) => reachOf({ location, places: ["Bangalore, India"], wantsRemote: true, here: /bang|beng/i.test(location ?? ""), ...x });
  it.each([["Bengaluru", "here"], ["Remote", "remote"], ["Remote - Worldwide", "remote"], ["Remote, India", "remote"], ["Remote (APAC)", "remote"], ["Remote - US", "remote-ask"], ["Remote, Europe", "remote-ask"], ["Hyderabad, India", "country"], ["Austin, US", "elsewhere"]])("%s", (l, r) => expect(at(l)).toBe(r));
  it("believes the source about remote", () => { expect(at("San Francisco", { remote: true })).toBe("remote-ask"); expect(at(undefined, { remote: true })).toBe("remote"); expect(at("Delhi, India", { remote: true })).toBe("remote"); expect(at("Remote", { wantsRemote: false })).toBe("elsewhere"); });
});

describe("a student's plan", () => {
  const plan = { ...planFromProfile(student()), places: ["Bangalore"] }, m = (title: string, x: object = {}) => matchPlanJob({ title, ...x }, plan);
  it("takes every kind of start, not only interns", () => {
    expect(m("Software Engineer Intern")!.kinds).toEqual(["internship"]); expect(m("Junior Backend Engineer")!.kinds).toEqual(["first-job"]); expect(m("Backend Engineer", { hint: "Part-time" })!.kinds).toEqual(["part-time"]); expect(m("Research Assistant, Machine Learning")!.kinds).toEqual(["research"]);
    expect(m("Backend Engineer", { years: 1 })).toMatchObject({ kinds: ["first-job"] }); expect(m("Backend Engineer", { years: 1 })!.stretch).toBeUndefined(); expect(m("Backend Engineer")!.stretch).toBe(true);
  });
  it("but not what is out of reach or another field", () => { for (const t of ["Senior Backend Engineer", "Software Development Engineer III", "Data Scientist II", "Research Assistant, Molecular Biology", "Sales Intern"]) expect(m(t), t).toBeNull(); expect(m("Backend Engineer", { years: 4 })).toBeNull(); });
  it("only the kinds they chose", () => { expect(matchPlanJob({ title: "Software Engineer Intern" }, { ...plan, kinds: ["part-time"] })).toBeNull(); });
  it("a senior person's matching is as it was", () => { const p = planFromProfile(designer()); expect(matchPlanJob({ title: "Head of Design" }, p)).toMatchObject({ kinds: ["full-time"] }); expect(matchPlanJob({ title: "Design Intern" }, p)).toBeNull(); });
  it("asks remote boards for the work and the words beginners' jobs use", () => { expect(remoteQueries(plan)).toEqual(expect.arrayContaining(["Software Engineer", "intern", "junior"])); expect(remoteQueries(planFromProfile(designer())).join()).not.toMatch(/intern/); });
});
