import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildCatalog, bestVideoLink, readCaptions, shortlistTools, slugsFrom, spurToolIds, tourPath, spurCaptionPath, PORTFOLIO_FILES, SPURLABS_REGISTRY, type CatalogFiles } from "../portfolio-catalog";
import { keepOpenLinks, readRepoFile } from "../server/services/portfolio-catalog-service";

// The real files' shape (checked 2026-12-23), with invented content.
const files = (): CatalogFiles => ({
  portfolio: {
    [PORTFOLIO_FILES.builds]: `export interface Build { id: string }
export const builds: Build[] = [
  { id: 'rag-engine', origin: 'independent', name: 'Old Name', status: 'LIVE', tags: ['RAG'], nerd: '\`x\`. Text', punchline: 'Ask your documents.', github: 'https://github.com/a/b' },
  { id: 'haus-nous', origin: 'aranca', name: 'Haus Nous', status: 'LIVE', tags: [], punchline: 'x' },
  { id: 'fresh', origin: 'independent', name: 'Brand New', status: 'BUILT', tags: ['Agents'], punchline: 'Added yesterday.', newField: { a: 1 } },
];`,
    [PORTFOLIO_FILES.projects]: `const meta: Record<string, ProjectMeta> = { 'rag-engine': { slug: 'needle', category: 'Documents' } };`,
    [PORTFOLIO_FILES.tools]: `export const groups = [{ id: 'w', label: 'Work and documents', slugs: ['needle'] }];
export const toolLine: Record<string, string> = { needle: 'Document intelligence.' };
export const statusLine = { LIVE: 'Working tool' };`,
    [PORTFOLIO_FILES.studios]: `export const studios = { 'needle': { name: 'Needle', line: 'Ask your files a question.', ask: 'Ask', screens: [['', 'a', 'b']] } };`,
    [PORTFOLIO_FILES.walkthroughs]: JSON.stringify({ needle: { length: 77, scenes: [{ t: 0, title: "One", text: "This is Needle." }] } }),
    [tourPath("needle")]: JSON.stringify({ problem: "Knowledge sits in folders.", features: ["Citations: every answer shows its page"], ai: ["Embeddings"], live: null }),
  },
  spurlabs: {
    [SPURLABS_REGISTRY]: JSON.stringify({ layers: [{ id: "f", name: "Frontline" }], tools: [
      { id: "stage-gate", name: "Stage Gate Assistant", layer: "f", status: "Pilot-ready", line: "Gates passed on evidence.", problem: "Gates pass on incomplete evidence.", value: "Fewer surprises.", features: [["Evidence check", "Every claim traced"]], how: ["Rules"], roles: ["PMO"] },
      { id: "no-film", name: "No Film", line: "x" }] }),
    [spurCaptionPath("stage-gate")]: "WEBVTT\n\n00:00.700 --> 00:10.672\nA gate is a decision.\n\n00:11.000 --> 01:02.435\nThis checks the evidence.\n",
    [spurCaptionPath("no-film")]: null,
  },
});

describe("portfolio catalogue", () => {
  const c = buildCatalog(files(), new Date("2026-12-23T00:00:00Z"));
  const by = (id: string) => c.tools.find(t => t.id === id)!;
  it("uses the site's current tool name and builds every link", () => {
    expect(by("portfolio:needle")).toMatchObject({
      name: "Needle", line: "Ask your files a question.", problem: "Knowledge sits in folders.", group: "Work and documents", status: "Working tool", videoSeconds: 77, transcript: "This is Needle.", shareable: true,
      links: { page: "https://raunaq-nous.github.io/raunaq-portfolio/work/needle/", demo: "https://raunaq-nous.github.io/raunaq-portfolio/tools/needle/index.html", walkthroughVideo: "https://raunaq-nous.github.io/raunaq-portfolio/media/projects/needle/demo-tour.mp4", code: "https://github.com/a/b" },
    });
    expect(bestVideoLink(by("portfolio:needle"))).toMatch(/work\/needle\/#walkthrough$/);
  });
  it("picks up a tool added later, with unknown fields and no video", () => {
    expect(by("portfolio:fresh")).toMatchObject({ name: "Brand New", shareable: true });
    expect(by("portfolio:fresh").links.walkthrough).toBeUndefined();
  });
  it("reads SpurLabs tools; a film is linked only when it exists", () => {
    expect(by("spurlabs:stage-gate")).toMatchObject({ videoSeconds: 62, links: { film: "https://spurlabsai.com/films/stage-gate.mp4" }, group: "Frontline" });
    expect(by("spurlabs:no-film").links.film).toBeUndefined();
    expect(readCaptions(files().spurlabs[spurCaptionPath("stage-gate")]!).text).toBe("A gate is a decision. This checks the evidence.");
  });
  it("never offers a tool whose name or link holds a forbidden term", () => {
    expect(by("portfolio:haus-nous").shareable).toBe(false);
    expect(shortlistTools(c.tools, "haus nous strategy", 10).some(m => m.tool.slug === "haus-nous")).toBe(false);
  });
  it("shortlists by the problem", () => {
    expect(shortlistTools(c.tools, "Teams cannot find knowledge buried in documents and folders", 1)[0].tool.id).toBe("portfolio:needle");
  });
  it("a missing or broken file is reported, and the rest still loads", () => {
    const f = files(); f.portfolio[PORTFOLIO_FILES.studios] = null; f.portfolio[PORTFOLIO_FILES.walkthroughs] = "{oops";
    const broken = buildCatalog(f, new Date());
    expect(broken.tools.length).toBe(5);
    expect(broken.problems.join("\n")).toMatch(/studios[\s\S]*walkthroughs\.json is not valid JSON/);
    expect(slugsFrom(f.portfolio)["rag-engine"]).toBe("needle");
    expect(spurToolIds("nope")).toEqual([]);
  });
});

describe("reading the repositories", () => {
  const original = global.fetch;
  const mock = vi.fn();
  beforeEach(() => { mock.mockReset(); global.fetch = mock as unknown as typeof fetch; });
  afterEach(() => { global.fetch = original; });
  const R = { owner: "o", repo: "r", branch: "main" };
  it("sends no token to a public file, retries a throttle, and uses the token only when refused", async () => {
    mock.mockResolvedValueOnce({ ok: false, status: 429 }).mockResolvedValueOnce({ ok: true, status: 200, text: async () => "hi" });
    expect(await readRepoFile(R, "a.ts", "secret")).toBe("hi");
    expect(JSON.stringify(mock.mock.calls)).not.toContain("secret");
    mock.mockReset(); mock.mockResolvedValueOnce({ ok: false, status: 404 }).mockResolvedValueOnce({ ok: true, status: 200, text: async () => "private" });
    expect(await readRepoFile(R, "a.ts", "secret")).toBe("private");
  });
  it("drops code links that do not open, and this app's own repository", async () => {
    mock.mockImplementation(async (u: string) => ({ ok: !u.includes("private") }));
    const base = buildCatalog(files(), new Date()).tools[0];
    const t = (code: string) => ({ ...base, links: { ...base.links, code } });
    const out = await keepOpenLinks([t("https://github.com/a/open"), t("https://github.com/a/private"), t("https://github.com/x/TheWhiteKnight")]);
    expect(out.map(x => x.links.code)).toEqual(["https://github.com/a/open", undefined, undefined]);
  });
});
