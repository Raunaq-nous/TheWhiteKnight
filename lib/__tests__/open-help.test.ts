import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
const { chat, json } = vi.hoisted(() => ({ chat: vi.fn(), json: vi.fn() }));
vi.mock("../ai-client", async o => ({ ...(await o<object>()), chat, chatJSON: json }));
import { isTheirs, mergeProjects, pickHelp, repoOf, scoreOf, usable, type Project, type Suggestion } from "../open-help";
import { addPeople, addSignals, fromDesignJobs, fromDirectory, fromJoss, fromOpenAlex, paced } from "../server/services/open-help-sources";
import { _resetDbForTesting } from "../server/db";
import { createOrResetAdmin, createUser } from "../server/auth";
import { profileRepo } from "../server/repositories";
import { helpFor, publishedAddress, refreshHelp, runHelp, safeQueries, setHelp, writeHelp, mineOf, type HelpDeps } from "../server/services/open-help-service";
import { designer, student } from "./people-personas";

const NOW = new Date("2026-12-25T10:00:00Z"), direct = async (f: () => Promise<string>) => f();
const P = (x: Partial<Project>): Project => ({ id: "p1", name: "Proj", about: "A project about buses", url: "https://github.com/a/b", repo: "github.com/a/b", foundIn: "GitHub", sourceUrl: "https://github.com/a/b", topics: [], needs: [], stars: 100, pushedAt: "2026-12-20", license: "MIT", ...x });
const paper = (o: object = {}) => ({ id: "W1", doi: "https://doi.org/1", title: "Buses — on time", publication_date: "2026-06-01", abstract_inverted_index: { Code: [0], at: [1], "https://github.com/Lab/Bus.": [2] }, authorships: [{ author: { display_name: "First One" }, institutions: [{ display_name: "Uni A", country_code: "DE" }] }, { author: { display_name: "Lead Prof", orcid: "https://orcid.org/0000-0002-1335-8277" }, institutions: [{ display_name: "Uni B", country_code: "NL" }] }], primary_topic: { display_name: "Transit" }, ...o });

describe("reading the sources", () => {
  it("a paper gives its open project and who leads the group; without a link or a university it is left out", () => {
    const [p] = fromOpenAlex(JSON.stringify({ results: [paper()] })); expect(p).toMatchObject({ name: "Buses, on time", repo: "github.com/Lab/Bus", person: { name: "Lead Prof", at: "Uni B", country: "NL", orcid: "0000-0002-1335-8277", role: "Last author, who usually leads the group" } });
    expect(fromOpenAlex(JSON.stringify({ results: [paper({ abstract_inverted_index: { No: [0], link: [1] } }), paper({ authorships: [{ author: { display_name: "X" }, institutions: [] }] })] }))).toEqual([]);
  });
  it("the directory's contact person, and never an address", async () => {
    const urls: string[] = [], got = await fromDirectory('bus "timing"', async u => { urls.push(u); return u.includes("rpc") ? '[{"id":"a-1"}]' : JSON.stringify([{ slug: "bus", brand_name: "Bus", short_statement: "Times buses", contributor: [{ given_names: "Ann", family_names: "Not" }, { given_names: "Jan", family_names: "Wit", affiliation: "Tilburg University", is_contact_person: true, email_address: "jan@uni.nl" }], repository_url_for_software: [{ repository_url: { url: "https://github.com/x/bus.git", archived: false } }] }]); });
    expect(got[0]).toMatchObject({ person: { name: "Jan Wit", at: "Tilburg University", role: "Contact person for the software" }, repo: "github.com/x/bus" }); expect(JSON.stringify(got)).not.toContain("@"); expect(urls.join()).not.toMatch(/email/);
  });
  it("published software, and designers wanted, only the ones still open", () => {
    expect(fromJoss(JSON.stringify([{ title: "SMART", software_repository: "https://github.com/r/smart", doi: "10.1/x", authors: [{ given_name: "J", last_name: "L", affiliation: "UCSD" }] }, { title: "Bad", software_repository: "javascript:x", authors: [{}] }]))).toHaveLength(1);
    const item = (d: string, s: string) => `<item><title>UX pass</title><link>https://opensourcedesign.net/jobs/ux/</link><pubDate>${d}</pubDate><dc:creator>Mesh</dc:creator><description>Improve it</description><content:encoded>&lt;strong&gt;Status:&lt;/strong&gt; ${s}&lt;strong&gt;Compensation:&lt;/strong&gt; gratis&lt;</content:encoded></item>`;
    expect(fromDesignJobs(item("Fri, 18 Dec 2026 08:06:44 +0000", "searching"), NOW)[0]).toMatchObject({ name: "Mesh", needs: [{ text: "UX pass (gratis)" }] }); expect(fromDesignJobs(item("Fri, 18 Dec 2026 08:06:44 +0000", "closed") + item("Fri, 18 Dec 2025 08:06:44 +0000", "searching"), NOW)).toEqual([]);
  });
  it("counts people from outside, not the team or robots, and keeps no names; a crowded page is not taken for none", async () => {
    const pr = (repo: string, login: string, a: string, type = "User") => ({ repository_url: `https://api.github.com/repos/${repo}`, author_association: a, user: { login, type } });
    const read = (total: number) => async (u: string) => decodeURIComponent(u).includes("is:pr") ? JSON.stringify({ total_count: total, items: [pr("a/b", "one", "CONTRIBUTOR"), pr("a/b", "one", "CONTRIBUTOR"), pr("a/b", "two", "NONE"), pr("a/b", "boss", "OWNER"), pr("a/b", "x[bot]", "NONE", "Bot")] }) : JSON.stringify({ items: [{ id: 5, title: "Add bus stops", html_url: "https://github.com/a/b/issues/5", updated_at: "2026-12-01", repository_url: "https://api.github.com/repos/a/b" }] });
    const [a, c] = await addSignals([P({}), P({ id: "p2", repo: "github.com/c/d" })], NOW, direct, read(5)); expect(a).toMatchObject({ outsiders: 2, needs: [{ id: "i5", text: "Add bus stops" }] }); expect(c.outsiders).toBe(0); expect(JSON.stringify(a)).not.toMatch(/"one"|two/); expect((await addSignals([P({ repo: "github.com/c/d" })], NOW, direct, read(900)))[0].outsiders).toBeNull();
  });
  it("who the project names, and whether its guide refuses AI work", async () => {
    const [p] = await addPeople([P({})], async u => { if (u.endsWith("CITATION.cff")) return "authors:\n  - family-names: Ghenis\n    given-names: Max\n    affiliation: PolicyEngine\n    email: max@x.org"; if (u.endsWith("HEAD/CONTRIBUTING.md")) return "Hello.\nWe do not accept AI-generated pull requests."; throw new Error("404"); }); expect(p).toMatchObject({ person: { name: "Max Ghenis", at: "PolicyEngine" }, guide: { ai: "refuses" } }); expect(JSON.stringify(p)).not.toContain("max@");
  });
  it("waits its turn at GitHub", async () => { const waits: number[] = []; const ask = paced(() => 0, async ms => { waits.push(ms); }); await ask(async () => "1"); await ask(async () => "2"); await ask(async () => "3"); expect(waits).toEqual([waits[0], waits[0] * 2]); expect(waits[0]).toBeGreaterThan(2000); });
});

describe("the rules", () => {
  it("one project however it is written; a contact person beats an author", () => { expect(repoOf("http://github.com/A/b.git")).toBe("github.com/A/b"); expect(repoOf("https://github.com/topics/bus")).toBeNull(); const m = mergeProjects([P({ person: { name: "Au", at: "U", role: "First author" } }), P({ repo: "github.com/A/B", person: { name: "Co", role: "Contact person for the software" } })]); expect(m).toHaveLength(1); expect(m[0].person!.name).toBe("Co"); });
  it("not the dead, closed, gone or unlicensed", () => { expect(usable(P({}), NOW)).toBe(true); for (const x of [{ archived: true }, { license: "" }, { pushedAt: "2026-01-01" }, { stars: undefined }, { about: "" }]) expect(usable(P(x), NOW), JSON.stringify(x)).toBe(false); });
  it("welcoming projects that asked rank above famous ones that did not", () => { const a = scoreOf(P({ outsiders: 6, guide: { url: "x" } }), 70, true, NOW), b = scoreOf(P({ stars: 90_000, outsiders: null }), 80, false, NOW); expect(a.score).toBeGreaterThan(b.score); expect(a.reasons.join()).toMatch(/6 people from outside/); });
  it("the person's words must be theirs, and one place does not fill the list", () => { expect(isTheirs("Rebuilt the brand and packaging", "x Rebuilt the brand, and packaging y")).toBe(true); expect(isTheirs("Ran a hospital", "brand")).toBe(false); const s = (i: number, at: string) => ({ ...P({ id: `${i}` }), person: { name: "n", at, role: "r" }, match: {} as never, score: 90 - i, reasons: [] }) as Suggestion; expect(pickHelp([s(1, "MIT"), s(2, "MIT"), s(3, "MIT"), s(4, "IIT")]).map(x => x.id)).toEqual(["1", "2", "4"]); });
  it("nothing about the person leaves in a search", () => { const d = designer(), q = safeQueries({ fields: ["information design", d.name, `${d.experience[0].company} brand`, "accessibility", "call 98765"], topics: ["Design System"], help: ["design"] }, d); expect(q).toEqual({ fields: ["information design", "accessibility"], topics: ["design-system"], design: true }); });
});

const MIRA = "mira@example.org"; let dir: string;
beforeEach(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "help-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = "owner@example.com"; _resetDbForTesting(); await createOrResetAdmin("owner@example.com", "password-1"); await createUser(MIRA, "password-1"); await createUser("asha@example.org", "password-1"); profileRepo.save(MIRA, designer()); profileRepo.save("asha@example.org", student()); chat.mockReset(); json.mockReset(); });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });
const feed = `<item><title>UX pass</title><link>https://opensourcedesign.net/jobs/ux/</link><pubDate>Fri, 18 Dec 2026 08:06:44 +0000</pubDate><dc:creator>Mesh</dc:creator><description>Improve the client used around the world</description><content:encoded></content:encoded></item>`;
const deps = (asked: string[] = []): HelpDeps => ({ now: () => NOW, paced: () => direct, read: async u => { asked.push(u); if (u.includes("openalex")) return JSON.stringify({ results: [paper()] }); if (u.includes("feed.xml")) return feed; if (u.includes("search/repositories") && /repo%3ALab/.test(u)) return JSON.stringify({ items: [{ full_name: "Lab/Bus", name: "Bus", description: "Buses", stargazers_count: 40, pushed_at: "2026-12-20", license: { spdx_id: "MIT" }, owner: {} }] }); if (u.includes("api.github")) return '{"items":[]}'; return "[]"; } });
const mine = "Rebuilt the brand and packaging";
const go = async (match: (ids: string[]) => object[], asked: string[] = []) => {
  json.mockImplementation(async (m: { content: string }[]) => { const p = m[0].content, ids = [...p.matchAll(/"id":"(p[a-z0-9]+)"/g)].map(x => x[1]); if (p.includes("Work out what to search for")) return { fields: ["information design"], topics: ["design-system"], help: ["design"] }; if (p.includes("Choose the open projects")) return { keep: ids.map(id => ({ id, fit: 80 })) }; return { matches: match(ids) }; });
  return runHelp(MIRA, deps(asked));
};
const words = () => designer().experience.flatMap(e => e.bullets.split("\n")).find(b => b.split(" ").length > 4 && !/current/i.test(b));

describe("for one person", () => {
  it("keeps only what rests on their own words and on real requests, and says nothing outside about them", async () => {
    const asked: string[] = [], own = designer().experience.at(-1)!.bullets.split("\n")[0]; expect(words()).toBeTruthy();
    const r = await go(ids => [{ id: ids[0], fit: 90, help: "design", how: "You could — redraw the stops.", yours: own, needId: "made-up", first: "Read it" }, { id: ids[1], fit: 95, help: "design", how: "x", yours: "Won a Nobel prize for buses", needId: null, first: "y" }, { id: "p999", fit: 99, help: "code", how: "x", yours: own, needId: null, first: "y" }], asked);
    expect(r.error).toBeUndefined(); expect(r.items).toHaveLength(1); expect(r.items[0].match).toMatchObject({ needId: null, how: "You could, redraw the stops." }); expect(asked.join(" ")).not.toMatch(/mira|papaya|kite/i); expect(helpFor(MIRA).items).toHaveLength(1); expect(helpFor("asha@example.org").items).toEqual([]);
  });
  it("writes an offer that does not claim they asked, flags what is not known, and is only theirs", async () => {
    const own = designer().experience.at(-1)!.bullets.split("\n")[0]; await go(ids => ids.map(id => ({ id, fit: 90, help: "design", how: "You could help.", yours: own, needId: null, first: "Read it" }))); const id = helpFor(MIRA).items.find(i => i.person)!.id, now = designer().experience.find(e => e.current || /present/i.test(e.tenure))!;
    chat.mockResolvedValue(`Subject: Bus stops\n\nDear Lead Prof, you are looking for help — I did this for 77 cities at ${now.company}.`); await writeHelp(MIRA, id); const m = mineOf(MIRA)[id]; expect(m.state).toBe("writing"); expect(m.message!.draft).not.toContain("—"); expect(m.message!.toCheck.join()).toMatch(/77/); expect(m.message!.toCheck.join()).toMatch(/Nothing shows that they did/); expect(m.message!.toCheck.join()).toContain(now.company); expect(chat.mock.calls[0][0][0].content).toContain("They have NOT asked for help"); expect(chat.mock.calls[0][0][0].content).not.toContain(now.bullets.split("\n")[0]);
    await expect(writeHelp("asha@example.org", id)).rejects.toThrow(/no longer/); setHelp(MIRA, id, "hidden"); expect(helpFor(MIRA).mine).toEqual([]); expect(await publishedAddress(MIRA, id, async () => { throw new Error("must not look"); })).toBeNull();
  });
  it("a published contact address is read for one person, only when its page gives one", async () => {
    const s = { ...P({ sourceUrl: "https://research-software-directory.org/software/bus", person: { name: "Jan Wit", role: "Contact person for the software" } }), match: {} as never, score: 1, reasons: [] }; const { setUserSingleton } = await import("../server/user-singletons"); setUserSingleton(MIRA, "open_help", { startedAt: "", finishedAt: "x", stage: "", read: 0, alive: 0, errors: [], items: [s], searched: [] });
    const page = (e: string | null) => async () => JSON.stringify([{ contributor: [{ family_names: "Other", is_contact_person: false, email_address: "o@x.y" }, { family_names: "Wit", is_contact_person: true, email_address: e }] }]); expect(await publishedAddress(MIRA, "p1", page("jan@uni.nl"))).toBe("jan@uni.nl"); expect(await publishedAddress(MIRA, "p1", page(null))).toBeNull();
  });
  it("says plainly when nothing fits, and looks again only after a week", async () => { const r = await go(() => []); expect(r.error).toMatch(/nothing in your profile clearly meets/i); expect(await refreshHelp(MIRA, new Date("2027-02-01"))).toBe(false); });
});
