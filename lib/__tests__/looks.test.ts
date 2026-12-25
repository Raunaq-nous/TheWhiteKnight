// A panel lost its background on every phone because the colour names it uses
// were defined where they never apply. These hold that, for every look.
import { describe, it, expect } from "vitest";
import fs from "fs"; import path from "path";
const ROOT = path.join(__dirname, "../.."), read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf-8");
const screens = (fs.readdirSync(path.join(ROOT, "app"), { recursive: true }) as string[]).filter(f => f.endsWith(".tsx")).map(f => [f, read(`app/${f}`)] as const);
const LOOKS = ["app/looks/climb.css", "app/looks/chess.css"], BOTH = "app/looks/both.css";
const names = (css: string) => new Set([...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));

describe("every look has every colour a screen uses", () => {
  const shared = names(read(BOTH)), each = LOOKS.map(f => names(read(f)));
  it("each name used in a screen is defined for all looks", () => {
    for (const [f, s] of screens) for (const [, v] of s.matchAll(/var\((--[\w-]+)/g)) if (!new RegExp(`["']${v}["']\\s*:`).test(s)) expect(shared.has(v) || each.every(e => e.has(v)), `${v} in app/${f}`).toBe(true);
  });
  it("each name the shared file leans on is in both looks, or has a stand-in", () => {
    for (const [, v, next] of read(BOTH).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/var\((--[\w-]+)\s*([,)])/g)) if (next === ")") expect(shared.has(v) || each.every(e => e.has(v)), v).toBe(true);
  });
  it("no look hides names in a :root of its own, which would never apply", () => { for (const f of LOOKS) expect(read(f).replace(/\/\*[\s\S]*?\*\//g, ""), f).not.toMatch(/:root/); });
});
describe("panels over the page are solid", () => {
  it("a full-screen panel uses .cover, never a see-through layer of its own", () => {
    for (const [f, s] of screens) expect(s.replace(/\s+/g, " "), `app/${f}`).not.toMatch(/position: "fixed", inset: 0/);
    expect(read(BOTH)).toMatch(/\.cover \{[^}]*position: fixed; inset: 0;[^}]*background: var\(--page\)/); expect(read("app/resume-builder.tsx")).toContain('className="cover"'); expect(read("app/resume-document.tsx")).toMatch(/className="resume-export-root cover"/);
  });
});
