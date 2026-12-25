import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path";
const { chat, me } = vi.hoisted(() => ({ chat: vi.fn(), me: { email: "asha@example.org" as string | null } }));
vi.mock("../ai-client", async o => ({ ...(await o<object>()), chatJSON: chat }));
vi.mock("../session", async o => ({ ...(await o<object>()), getSession: async () => (me.email ? { email: me.email, isAdmin: false } : null) }));
import { _resetDbForTesting } from "../server/db";
import { createOrResetAdmin, createUser, deleteAccount } from "../server/auth";
import { profileRepo } from "../server/repositories";
import { getGrowth, saveGrowth, restoreGrowth } from "../server/growth";
import { getCache, setCache } from "../data-cache";
import { answer, getBook, getLog, removeChapter, saveChapter } from "../learn-store";
import { addWin, getGoal, getWins, saveGoal, winToProfile } from "../wins-store";
import { addPlay, getPlays, range } from "../play-store";
import { inviteLink, nameFrom } from "../invite";
import { POST as play } from "../../app/api/play/route";
import { POST as learn } from "../../app/api/learn/route";
import { proxy } from "../../proxy";
import { NextRequest } from "next/server";
import { designer, student } from "./people-personas";

const ASHA = "asha@example.org", MIRA = "mira@example.org"; let dir: string;
beforeEach(async () => { me.email = ASHA; dir = fs.mkdtempSync(path.join(os.tmpdir(), "growth-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = "owner@example.com"; _resetDbForTesting(); await createOrResetAdmin("owner@example.com", "password-1"); await createUser(ASHA, "password-1"); await createUser(MIRA, "password-1"); profileRepo.save(ASHA, student()); profileRepo.save(MIRA, designer()); chat.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; fs.rmSync(dir, { recursive: true, force: true }); });

describe("book, plays, wins and goal live in the account", () => {
  it("each person has their own, refused when it is not the right shape, gone with the account", () => {
    expect(saveGrowth(ASHA, "wins", [{ id: "w1", text: "x" }])).toBeNull(); expect(saveGrowth(ASHA, "goal", "  Lead a team ")).toBeNull(); expect(getGrowth(ASHA)).toEqual({ wins: [{ id: "w1", text: "x" }], goal: "Lead a team" }); expect(getGrowth(MIRA)).toEqual({});
    for (const [p, v] of [["admin", []], ["wins", "x"], ["wins", [null]], ["goal", []], ["book", [{ t: "x".repeat(700_000) }]]] as const) expect(saveGrowth(ASHA, p, v), p).toBeTruthy();
    restoreGrowth(MIRA, { goal: "Own studio", nonsense: 1 }); expect(getGrowth(MIRA)).toEqual({ goal: "Own studio" }); deleteAccount(ASHA); expect(getGrowth(ASHA)).toEqual({});
  });
  it("a change is sent to the server, and nothing is written to the browser's storage", () => {
    const sent: [string, unknown][] = []; const local = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
    vi.stubGlobal("window", { dispatchEvent: vi.fn() }); vi.stubGlobal("localStorage", local); vi.stubGlobal("fetch", vi.fn(async (u: string, i: RequestInit) => { sent.push([u, JSON.parse(String(i.body))]); return new Response("{}"); }));
    setCache({ profile: student() }); saveChapter({ id: "c1", skill: "Go", title: "T", world: "", learnedAt: "2026-12-01", lines: [{ id: "l1", text: "a b", key: "b", plain: "", ask: "?" }] }); answer("l1", true); addPlay({ scene: "s", title: "t", kind: "dark" as never, chose: "x" }); addWin("Cut waits by half"); saveGoal(" Ship ");
    expect([getBook().length, getLog().length, getPlays().length, getWins()[0].text, getGoal()]).toEqual([1, 1, 1, "Cut waits by half", "Ship"]); expect(range().length).toBe(8); expect(sent.map(s => s[0].split("/").pop())).toEqual(["growth_book", "growth_log", "growth_plays", "growth_wins", "growth_goal"]);
    removeChapter("c1"); expect([getBook().length, getLog().length]).toEqual([0, 0]); expect(winToProfile(getWins()[0].id)).toBe(true); expect(JSON.stringify(getCache().profile)).toContain("Cut waits by half"); expect(local.setItem).not.toHaveBeenCalled(); setCache({});
  });
});

describe("Play and Learn", () => {
  const post = (b: object) => new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(b) });
  it("use the signed-in person's own profile, whatever the page sends", async () => {
    chat.mockResolvedValue({ week: "w", years: "y" }); const r = await play(post({ profile: { name: "Someone Else" }, scene: { title: "t", story: "s" }, answer: "I ask" })); expect((await r.json()).way).toMatchObject({ week: "w" }); expect(chat.mock.calls[0][0][0].content).toContain(student().name); expect(chat.mock.calls[0][0][0].content).not.toContain("Someone Else");
    chat.mockResolvedValue({ title: "Go", world: "", lines: Array.from({ length: 5 }, (_, i) => ({ text: `Line ${i} has a key`, key: "key", plain: "p", ask: "q", source: 1, quote: "made up words that are on no page" })) }); const l = await (await learn(post({ skill: "Go" }))).json(); expect(l.lines).toHaveLength(5); expect(l.lines[0].source).toBeUndefined();
    me.email = null; expect((await play(post({ moment: "x" }))).status).toBe(401); expect((await learn(post({ skill: "x" }))).status).toBe(401);
  });
});

describe("the front door", () => {
  const go = async (p: string) => { const r = await proxy(new NextRequest(`http://x${p}`)); return r.headers.get("location") ?? r.status; };
  it("a new person sees the welcome page, a link inside goes to sign in, and only pictures are open", async () => {
    expect(await go("/")).toBe("http://x/welcome"); expect(await go("/jobs/")).toBe("http://x/login"); for (const open of ["/welcome/", "/pieces/pawn.webp", "/wall/clip.webp", "/mark.svg", "/icon-192.png", "/manifest.json"]) expect(await go(open), open).toBe(200); expect(await go("/pieces/../api/data/export")).not.toBe(200); expect(await go("/api/play")).toBe(401);
  });
  it("an invite link greets by name and cannot carry a message", () => { expect(inviteLink("https://a.b", "ABC", "Asha", "Ravi", "chess")).toBe("https://a.b/welcome/?invite=ABC&for=Asha&from=Ravi&look=chess"); expect(nameFrom("Click here http://bad")).toBe(""); });
});
