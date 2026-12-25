import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path"; import bcrypt from "bcryptjs";
const { who } = vi.hoisted(() => ({ who: { email: "", isAdmin: false } }));
vi.mock("../session", () => ({ COOKIE_NAME: "careeros_session", getSession: async () => (who.email ? { ...who } : null) }));
import { NextRequest } from "next/server";
import { _resetDbForTesting, getDb } from "../server/db";
import { createOrResetAdmin, createUser, getInvite, hashPassword, listInvites, registerWithInvite, verifyCredentials } from "../server/auth";
import { askForInvite, inviteNext, removeWaiting, waitlist } from "../server/waitlist";
import { POST as ask } from "../../app/api/waitlist/route";
import { GET as list, POST as manage } from "../../app/api/admin/waitlist/route";
import { listsAhead, listsAtOnce, runDailyList, type DailyDeps } from "../server/services/daily-list-service";
import { savePlan } from "../server/personal";
import { planFromProfile } from "../career-plan";
import { profileRepo } from "../server/repositories";
import { student } from "./people-personas";

let dir: string; const OWNER = "owner@example.com";
const post = (b: object, ip = "1.1.1.1") => new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(b), headers: { "x-real-ip": ip } });
beforeEach(async () => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "launch-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER; _resetDbForTesting(); who.email = ""; who.isAdmin = false; await createOrResetAdmin(OWNER, "password-1"); });
afterEach(() => { _resetDbForTesting(); delete process.env.CAREEROS_DB_PATH; delete process.env.ADMIN_EMAIL; delete process.env.LISTS_AT_ONCE; fs.rmSync(dir, { recursive: true, force: true }); });

describe("many people signing in at once", () => {
  it("passwords made before still work, new ones have the same form, and the app goes on meanwhile", async () => {
    getDb().prepare("INSERT INTO users (email, password_hash, role, created_at) VALUES ('old@x.co', ?, 'user', '2026')").run(await bcrypt.hash("old-password", 12)); expect(await verifyCredentials("old@x.co", "old-password")).toBeTruthy(); expect(await verifyCredentials("old@x.co", "old-passwore")).toBeNull(); expect(await verifyCredentials("nobody@x.co", "x")).toBeNull();
    let beats = 0; const t = setInterval(() => beats++, 5); await Promise.all(Array.from({ length: 4 }, () => hashPassword("a-password"))); clearInterval(t); expect(beats).toBeGreaterThan(5);
  });
  it("a made-up invite is refused without the slow work", async () => { const t = performance.now(); expect(await registerWithInvite("a@b.co", "password-1", "NOPE")).toEqual({ ok: false, reason: "invalid_invite" }); expect(performance.now() - t).toBeLessThan(60); });
});

describe("the waiting list", () => {
  it("anyone may ask; the answer never tells who is known; nonsense and programs are not kept", async () => {
    await createUser("in@x.co", "password-1"); const a = await ask(post({ email: " New@X.co " })), b = await ask(post({ email: "new@x.co" })), c = await ask(post({ email: "in@x.co" })); expect([await a.json(), await b.json(), await c.json()]).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect((await ask(post({ email: "nope" }))).status).toBe(400); await ask(post({ email: "bot@x.co", site: "http://spam" })); expect(waitlist().next.map(p => p.email)).toEqual(["new@x.co"]);
    let last = 0; for (let i = 0; i < 31; i++) last = (await ask(post({ email: `p${i}@x.co` }, "7.7.7.7"))).status; expect(last).toBe(429);
  });
  it("only the owner sees it or lets people in", async () => { askForInvite("a@x.co"); who.email = "in@x.co"; expect((await list()).status).toBe(403); expect((await manage(post({ action: "invite", count: 5 }))).status).toBe(403); expect(listInvites()).toEqual([]); who.email = OWNER; who.isAdmin = true; expect((await (await manage(post({ action: "invite", count: 1 }))).json()).invited).toHaveLength(1); });
  it("the longest waiting go first, once each; joining or removing takes them off", async () => {
    ["a", "b", "c"].forEach((x, i) => askForInvite(`${x}@x.co`, "", new Date(Date.UTC(2026, 11, i + 1)))); expect(inviteNext(2)).toBe(2); let w = waitlist(); expect([w.waiting, w.invited.map(p => p.email).sort(), w.next[0].email]).toEqual([1, ["a@x.co", "b@x.co"], "c@x.co"]);
    const code = (e: string) => w.invited.find(p => p.email === e)!.code!; expect((await registerWithInvite("other-address@x.co", "password-1", code("a@x.co"))).ok).toBe(true); removeWaiting("b@x.co"); expect(getInvite(code("b@x.co"))).toBeNull(); w = waitlist(); expect([w.invited, w.waiting]).toEqual([[], 1]); expect(inviteNext(-5)).toBe(0);
  });
});

describe("job lists take turns", () => {
  it("a few at a time, a person waiting before the nightly run, and everyone gets theirs even when one fails", async () => {
    process.env.LISTS_AT_ONCE = "2"; const E = ["n1", "n2", "n3", "p1"].map(x => `${x}@x.co`); for (const e of E) { await createUser(e, "password-1"); profileRepo.save(e, student()); savePlan(e, { ...planFromProfile(student()), confirmed: true }); }
    const order: string[] = [], open: (() => void)[] = []; let now = 0, most = 0; const deps = { search: async (e: string) => { order.push(e); now++; most = Math.max(most, now); await new Promise<void>(r => open.push(r)); now--; throw new Error("the boards are down"); } } as unknown as DailyDeps;
    const all = [runDailyList(E[0], {}, deps), runDailyList(E[1], {}, deps), runDailyList(E[2], {}, deps), runDailyList(E[3], { force: true }, deps)]; const tick = () => new Promise(r => setTimeout(r, 5)); await tick();
    expect(listsAhead(E[3])).toBe(1); expect(listsAhead(E[2])).toBe(2); expect(listsAhead(E[0])).toBeNull(); for (let i = 0; i < 4; i++) { open.shift()?.(); await tick(); } await Promise.all(all); expect(order).toEqual([E[0], E[1], E[3], E[2]]); expect(most).toBe(2); expect(listsAhead(E[2])).toBeNull();
    process.env.LISTS_AT_ONCE = "0"; expect(listsAtOnce()).toBe(3);
  });
});
