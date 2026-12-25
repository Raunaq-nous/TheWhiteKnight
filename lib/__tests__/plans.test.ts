import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs"; import os from "os"; import path from "path"; import { createHmac } from "crypto";
const { who } = vi.hoisted(() => ({ who: { email: "", isAdmin: false } }));
vi.mock("../session", () => ({ COOKIE_NAME: "careeros_session", getSession: async () => (who.email ? { ...who } : null) }));
import { NextRequest } from "next/server";
import { _resetDbForTesting, getDb } from "../server/db";
import { createOrResetAdmin, createUser, deleteAccount } from "../server/auth";
import { PAID, PASS_DAYS, PLANS, priceIn, worstCostInr, worstNetUsd } from "../plans";
import { signedDodo } from "../server/billing/dodo";
import { POST as dodoHook } from "../../app/api/billing/dodo/route";
import { activePass, endPass, grantPass, passesOf, planOf, setPlansOn } from "../server/billing/passes";
import { settle } from "../server/billing/payments";
import { aiLeft, assertAiAllowance, runAs, takeSearches, usageToday } from "../server/usage";
import { mayUse } from "../server/source-terms";
import { withOwnerSearchKeys } from "../server/services/contact-search-service";
import { dailyBudget } from "../server/services/daily-list-service";
import { _forgetLimits } from "../rate-limit";
import { dedupeJobs } from "../job-dedupe";
import { settingsRepo } from "../server/repositories";
import { GET, POST } from "../../app/api/billing/route";
import { POST as hook } from "../../app/api/billing/webhook/route";
import { POST as admin } from "../../app/api/admin/billing/route";

const OWNER = "owner@example.com", ASHA = "asha@example.org", MIRA = "mira@example.org", DAY = 86_400_000, T0 = new Date("2027-01-01T00:00:00Z"), on = (d: number) => new Date(T0.getTime() + d * DAY);
const DODO = { DODO_API_KEY: "dk", DODO_WEBHOOK_SECRET: `whsec_${Buffer.from("dodo-secret-bytes").toString("base64")}`, DODO_PRODUCT_PLUS: "pdt_plus", DODO_PRODUCT_PRO: "pdt_pro", DODO_MODE: "live" };
let shop: Record<string, { price: number; currency: string; tax_inclusive: boolean; type: string; discount_bps?: number }>, sessions: Record<string, string>, world: Record<string, Record<string, unknown>>;
const ENV = { RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "key-secret", RAZORPAY_WEBHOOK_SECRET: "hook-secret", SELLER_NAME: "A Seller", SELLER_EMAIL: "s@example.com", SELLER_ADDRESS: "1 Road", SELLER_PHONE: "1" };
let dir: string, bank: Record<string, { id: string; order_id: string; amount: number; currency: string; status: string }>, sentTo: { url: string; body?: string }[], n = 0;
const req = (b: object) => new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(b) });
const sign = (secret: string, t: string) => createHmac("sha256", secret).update(t).digest("hex");
const buy = async (plan = "plus") => { const r = await POST(req({ action: "buy", plan, agreed: true })); return { status: r.status, d: await r.json() }; };
const paid = (order: string, amount: number, status = "captured") => { const id = `pay_${++n}`; bank[id] = { id, order_id: order, amount, currency: "INR", status }; return id; };
const confirm = async (orderId: string, paymentId: string, signature = sign("key-secret", `${orderId}|${paymentId}`)) => { const r = await POST(req({ action: "confirm", orderId, paymentId, signature })); return { status: r.status, d: await r.json() }; };
const tell = (e: object, secret = "hook-secret") => { const raw = JSON.stringify(e); return hook(new NextRequest("http://localhost/x", { method: "POST", body: raw, headers: { "x-razorpay-signature": sign(secret, raw) } })); };
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "plans-")); process.env.CAREEROS_DB_PATH = path.join(dir, "t.db"); process.env.ADMIN_EMAIL = OWNER; Object.assign(process.env, ENV, DODO); shop = { pdt_plus: { type: "one_time_price", price: 1900, currency: "USD", tax_inclusive: true }, pdt_pro: { type: "one_time_price", price: 4900, currency: "USD", tax_inclusive: true } }; sessions = {}; world = {}; _resetDbForTesting(); _forgetLimits(); who.email = ASHA; who.isAdmin = false; bank = {}; sentTo = [];
  await createOrResetAdmin(OWNER, "password-1"); await createUser(ASHA, "password-1"); await createUser(MIRA, "password-1"); setPlansOn(true);
  vi.stubGlobal("fetch", vi.fn(async (u: string, i?: RequestInit) => {
    sentTo.push({ url: u, body: i?.body as string }); const p = u.replace("https://api.razorpay.com/v1", ""); let m;
    if (u.startsWith("https://live.dodopayments.com")) { const q = u.replace("https://live.dodopayments.com", ""); if (q === "/checkouts") { const id = `cks_${++n}`; return Response.json({ session_id: id, checkout_url: `https://checkout.dodopayments.com/${id}` }); } if ((m = q.match(/^\/checkouts\/(.+)$/))) return Response.json({ id: m[1], payment_id: sessions[m[1]] ?? null }); if ((m = q.match(/^\/payments\/(.+)$/)) && world[m[1]]) return Response.json(world[m[1]]); if ((m = q.match(/^\/products\/(.+)$/))) return Response.json({ is_recurring: false, price: shop[m[1]] }); return Response.json({}, { status: 404 }); }
    if (p === "/orders") return Response.json({ id: `order_${++n}`, amount: JSON.parse(i!.body as string).amount, currency: "INR" });
    if ((m = p.match(/^\/payments\/([^/]+)\/capture$/))) { bank[m[1]].status = "captured"; return Response.json(bank[m[1]]); }
    if ((m = p.match(/^\/payments\/([^/]+)$/)) && bank[m[1]]) return Response.json(bank[m[1]]);
    if ((m = p.match(/^\/orders\/([^/]+)\/payments$/))) return Response.json({ items: Object.values(bank).filter(x => x.order_id === m![1]) });
    return Response.json({ error: { description: "no" } }, { status: 400 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); _resetDbForTesting(); for (const k of [...Object.keys(ENV), ...Object.keys(DODO), "CAREEROS_DB_PATH", "ADMIN_EMAIL", "SOURCES_CLEARED", "USER_DAILY_AI_USD"]) delete process.env[k]; fs.rmSync(dir, { recursive: true, force: true }); });
const spend = (e: string, usd: number, at = new Date()) => getDb().prepare("INSERT INTO ai_calls (at, task, provider, model_requested, model_served, cost_usd, user_email) VALUES (?,'t','openrouter','m','m',?,?)").run(at.toISOString(), usd, e);

describe("no one costs more than they paid", () => {
  it("even when a whole plan is used up, with room for a weaker rupee", () => { for (const id of PAID) { const p = PLANS[id]; expect(worstCostInr(p), id).toBeLessThan(p.inr * 0.85); expect(p.aiUsdDay).toBeLessThan(p.aiUsd); } });
  it("without a plan nothing that costs money runs; the owner is not limited; off means the pilot's allowance", async () => {
    await expect(runAs(ASHA, assertAiAllowance)).rejects.toMatchObject({ status: 402, message: expect.stringMatching(/paid plan/) }); expect(() => takeSearches(ASHA, 1)).toThrow(/paid plan/); expect(aiLeft(ASHA)).toBe(0); expect(dailyBudget(ASHA)).toBe(0); await expect(runAs(OWNER, assertAiAllowance)).resolves.toBeUndefined();
    setPlansOn(false); await expect(runAs(ASHA, assertAiAllowance)).resolves.toBeUndefined(); expect(usageToday(ASHA).plan).toBeUndefined();
  });
  it("a plan has a limit for the day and for its 30 days, counted from when it began", async () => {
    grantPass(ASHA, "plus", "gift", null, new Date(Date.now() - 10 * DAY)); await expect(runAs(ASHA, assertAiAllowance)).resolves.toBeUndefined(); spend(ASHA, 50, new Date(Date.now() - 11 * DAY)); await expect(runAs(ASHA, assertAiAllowance)).resolves.toBeUndefined();
    spend(ASHA, PLANS.plus.aiUsd - 0.1, new Date(Date.now() - 5 * DAY)); expect(aiLeft(ASHA)).toBeCloseTo(0.1); spend(ASHA, 0.11, new Date(Date.now() - 4 * DAY)); await expect(runAs(ASHA, assertAiAllowance)).rejects.toMatchObject({ status: 402, message: expect.stringMatching(/used all the AI/) }); expect(usageToday(ASHA).plan).toMatchObject({ id: "plus", aiShare: 1 });
    grantPass(MIRA, "plus", "gift", null); spend(MIRA, PLANS.plus.aiUsdDay); await expect(runAs(MIRA, assertAiAllowance)).rejects.toMatchObject({ status: 429 });
  });
  it("searches too, and only when the source allows it", () => {
    grantPass(ASHA, "plus", "gift", null); expect(() => takeSearches(ASHA, 1)).toThrow(/not open yet/); process.env.SOURCES_CLEARED = "exa"; let t = Date.now(); for (let used = 0; used + 25 <= PLANS.plus.searches; used += 25) { takeSearches(ASHA, 25, new Date(t)); expect(() => takeSearches(ASHA, 1, new Date(t))).toThrow(/today's/); t += DAY; } expect(() => takeSearches(ASHA, 25, new Date(t))).toThrow(/used all the searches/);
  });
});

describe("passes", () => {
  it("the same plan adds on; a better one starts at once and the smaller one's days wait", () => {
    grantPass(ASHA, "plus", "gift", null, T0); grantPass(ASHA, "plus", "gift", null, on(5)); expect(planOf(ASHA, on(6)).until).toBe(on(60).toISOString());
    grantPass(ASHA, "pro", "gift", null, on(10)); expect(activePass(ASHA, on(11))!.plan).toBe("pro"); expect(activePass(ASHA, on(41))!.plan).toBe("plus"); expect(planOf(ASHA, on(41)).until).toBe(on(90).toISOString()); expect(activePass(ASHA, on(91))).toBeNull();
    const days = passesOf(ASHA).reduce((s, p) => s + (new Date(p.endsAt).getTime() - new Date(p.startsAt).getTime()) / DAY, 0); expect(days).toBe(3 * PASS_DAYS - 10);
    grantPass(MIRA, "pro", "gift", null, T0); grantPass(MIRA, "plus", "gift", null, on(3)); expect(activePass(MIRA, on(4))!.plan).toBe("pro"); expect(activePass(MIRA, on(31))!.plan).toBe("plus");
  });
  it("a refunded one ends now and later ones move up", () => { grantPass(ASHA, "plus", "paid", "o1", T0); grantPass(ASHA, "plus", "paid", "o2", on(1)); endPass("o1", on(10)); expect(activePass(ASHA, on(10.1))!.orderId).toBe("o2"); expect(planOf(ASHA, on(11)).until).toBe(on(40).toISOString()); endPass("o1", on(12)); expect(passesOf(ASHA)).toHaveLength(2); });
});

describe("paying", () => {
  it("our price, checked with Razorpay, one pass however often it is confirmed", async () => {
    const { d } = await buy(); expect(d).toMatchObject({ amount: 49_900, keyId: "rzp_live_x" }); expect(JSON.stringify(d)).not.toContain("key-secret"); expect(sentTo[0].body).not.toContain(ASHA); expect(planOf(ASHA).plan.id).toBe("free");
    const p = paid(d.orderId, 49_900); const r = await confirm(d.orderId, p); expect(r.d).toMatchObject({ done: true, me: { plan: "plus", payments: [{ paymentId: p, amount: 49_900, status: "paid" }] } }); await confirm(d.orderId, p); await tell({ event: "payment.captured", payload: { payment: { entity: bank[p] } } }); await tell({ event: "order.paid", payload: { payment: { entity: bank[p] } } }); expect(passesOf(ASHA)).toHaveLength(1);
  });
  it("nothing for a wrong signature, another person's order, another amount, an unpaid one or no agreement", async () => {
    const { d } = await buy("pro"), p = paid(d.orderId, PLANS.pro.inr * 100); expect((await confirm(d.orderId, p, "0".repeat(64))).status).toBe(400); expect((await confirm(d.orderId, p, "x")).status).toBe(400);
    who.email = MIRA; expect((await confirm(d.orderId, p)).status).toBe(400); who.email = ASHA; const cheap = paid(d.orderId, 100); expect((await confirm(d.orderId, cheap)).d.done).toBe(false); const other = paid("order_else", PLANS.pro.inr * 100); expect((await confirm(d.orderId, other)).d.done).toBe(false); const failed = paid(d.orderId, PLANS.pro.inr * 100, "failed"); expect((await confirm(d.orderId, failed)).d.done).toBe(false);
    expect(passesOf(ASHA)).toEqual([]); expect((await POST(req({ action: "buy", plan: "plus" }))).status).toBe(400); expect((await POST(req({ action: "buy", plan: "free", agreed: true }))).status).toBe(400); who.email = ""; expect((await POST(req({ action: "buy", plan: "plus", agreed: true }))).status).toBe(401); expect((await (await GET()).json()).me).toBeNull();
  });
  it("a window closed too early is found later; an authorised payment is captured", async () => { const { d } = await buy(); paid(d.orderId, 49_900, "authorized"); const r = await (await POST(req({ action: "check" }))).json(); expect(r).toMatchObject({ done: true, me: { plan: "plus" } }); expect(sentTo.some(s => s.url.endsWith("/capture"))).toBe(true); });
  it("messages need the right signature; a full refund ends the plan, a part does not", async () => {
    const { d } = await buy(), p = paid(d.orderId, 49_900), e = { event: "payment.captured", payload: { payment: { entity: bank[p] } } }; expect((await tell(e, "guess")).status).toBe(400); expect(passesOf(ASHA)).toEqual([]); expect((await tell(e)).status).toBe(200); expect(planOf(ASHA).plan.id).toBe("plus");
    const back = (amount_refunded: number) => tell({ event: "refund.processed", payload: { refund: { entity: { payment_id: p } }, payment: { entity: { ...bank[p], amount_refunded } } } }); await back(100); expect(planOf(ASHA).plan.id).toBe("plus"); await back(49_900); expect(planOf(ASHA).plan.id).toBe("free"); expect((await tell({ event: "something.else", payload: {} })).status).toBe(200);
  });
  it("test keys cannot give anyone but the owner a plan, and without the seller's details nothing is sold", async () => { process.env.RAZORPAY_KEY_ID = "rzp_test_x"; expect((await buy()).status).toBe(409); who.email = OWNER; who.isAdmin = true; expect((await buy()).d.test).toBe(true); process.env.RAZORPAY_KEY_ID = "rzp_live_x"; delete process.env.SELLER_ADDRESS; expect((await buy()).status).toBe(409); });
  it("a deleted account keeps the payment in the books, without the address", async () => { const { d } = await buy(), p = paid(d.orderId, 49_900); await confirm(d.orderId, p); const open = (await buy()).d; deleteAccount(ASHA); expect(passesOf(ASHA)).toEqual([]); expect(getDb().prepare("SELECT user_email, amount, status FROM payments WHERE order_id = ?").get(d.orderId)).toEqual({ user_email: null, amount: 49_900, status: "paid" }); expect(settle({ id: "pay_late", order_id: open.orderId, amount: 49_900, currency: "INR", status: "captured" })).toBe(true); });
  it("only the owner gives plans or switches them", async () => { expect((await admin(req({ action: "gift", email: ASHA, plan: "pro" }))).status).toBe(403); who.email = OWNER; who.isAdmin = true; const d = await (await admin(req({ action: "gift", email: ASHA, plan: "plus" }))).json(); expect(d.plans[ASHA].plan).toBe("Plus"); expect(d.takings).toMatchObject({ paidInr: 0, count: 0 }); });
});

describe("sources", () => {
  it("those that bar paid use are off for customers, on for the owner, and open once cleared", () => {
    settingsRepo.saveIntegrationSettings(OWNER, { exaApiKey: "exa-key-12345678", apolloApiKey: "apollo-key-1234" } as never);
    for (const s of ["apollo", "remotive", "adzuna", "arbeitnow", "exa", "workday", "speedyapply 2027 internship"]) { expect(mayUse(s, ASHA), s).toBe(false); expect(mayUse(s, OWNER)).toBe(true); } for (const s of ["himalayas", "greenhouse", "institute"]) expect(mayUse(s, ASHA)).toBe(true);
    expect(withOwnerSearchKeys(ASHA)).toMatchObject({ exaApiKey: undefined, apolloApiKey: undefined }); process.env.SOURCES_CLEARED = "Exa, jina"; expect(withOwnerSearchKeys(ASHA).exaApiKey).toBeTruthy(); expect(withOwnerSearchKeys(ASHA).apolloApiKey).toBeUndefined(); setPlansOn(false); expect(mayUse("apollo", ASHA)).toBe(true);
  });
  it("a job from a board that asks for a link keeps its link", () => { const [j] = dedupeJobs([{ title: "Designer", company: "Acme", url: "https://himalayas.app/jobs/1", source: "himalayas", applyUrl: "https://boards.greenhouse.io/acme/jobs/1" }] as never[]) as { url: string }[]; expect(j.url).toBe("https://himalayas.app/jobs/1"); });
});

describe("from outside India", () => {
  const go = async (plan = "plus") => { const r = await POST(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify({ action: "buy", region: "world", plan, agreed: true }), headers: { origin: "https://app.example" } })); return { status: r.status, d: await r.json() }; };
  const pay = (session: string, product = "pdt_plus", o: object = {}) => { const id = `pay_w${++n}`; world[id] = { payment_id: id, status: "succeeded", total_amount: 1900, currency: "USD", checkout_session_id: session, product_cart: [{ product_id: product, quantity: 1 }], refund_status: null, ...o }; sessions[session] = id; return id; };
  const say = (type: string, payment_id: string, { secret = "dodo-secret-bytes", age = 0 } = {}) => { const raw = JSON.stringify({ type, data: { payment_id } }), t = String(Math.floor(Date.now() / 1000) - age); return dodoHook(new NextRequest("http://localhost/x", { method: "POST", body: raw, headers: { "webhook-id": "m1", "webhook-timestamp": t, "webhook-signature": `v1,${createHmac("sha256", secret).update(`m1.${t}.${raw}`).digest("base64")}` } })); };
  const session = (d: { url: string }) => d.url.split("/").pop()!;
  it("dollar prices, higher than at home, and still worth it after the highest tax and the fee", () => { expect(priceIn(PLANS.plus, "world")).toBe("$19"); expect(priceIn(PLANS.plus, "in")).toBe("₹499"); for (const id of PAID) { const p = PLANS[id]; expect(p.usd * 90).toBeGreaterThan(p.inr * 2); expect(worstNetUsd(p)).toBeGreaterThan((p.aiUsd + p.searches * 0.01) * 2); } });
  it("sends the buyer to Dodo's page at our price, and gives the plan once when it is really paid", async () => {
    const { d } = await go(); expect(d.url).toMatch(/^https:\/\/checkout\.dodopayments\.com\/cks_/); const sent = JSON.parse(sentTo.find(x => x.url.endsWith("/checkouts"))!.body!); expect(sent).toMatchObject({ product_cart: [{ product_id: "pdt_plus", quantity: 1 }], billing_currency: "USD", return_url: "https://app.example/plans?paid=1", feature_flags: { allow_discount_code: false } });
    expect((await (await POST(req({ action: "check" }))).json()).done).toBe(false); const p = pay(session(d)); expect((await say("payment.succeeded", p)).status).toBe(200); await say("payment.succeeded", p); const r = await (await POST(req({ action: "check" }))).json(); expect(r).toMatchObject({ done: true, me: { plan: "plus", payments: [{ amount: 1900, currency: "USD", via: "dodo", paymentId: p }] } }); expect(passesOf(ASHA)).toHaveLength(1);
  });
  it("found on coming back even when no message arrives", async () => { const { d } = await go("pro"); pay(session(d), "pdt_pro", { total_amount: 4900 }); expect((await (await POST(req({ action: "check" }))).json()).me.plan).toBe("pro"); });
  it("nothing for a forged or old message, another product, an unfinished payment or a visit that is not ours", async () => {
    const { d } = await go("pro"), id = session(d), ok = pay(id, "pdt_pro"); expect((await say("payment.succeeded", ok, { secret: "guess" })).status).toBe(400); expect((await say("payment.succeeded", ok, { age: 400 })).status).toBe(400); await say("payment.succeeded", pay(id, "pdt_plus")); await say("payment.succeeded", pay(id, "pdt_pro", { status: "processing" })); await say("payment.succeeded", pay("cks_else", "pdt_pro")); await say("payment.succeeded", pay(id, "pdt_pro", { total_amount: 0 })); expect(passesOf(ASHA)).toEqual([]);
  });
  it("a refund in full or a lost dispute ends the plan; a part does not", async () => { const { d } = await go(), p = pay(session(d)); await say("payment.succeeded", p); world[p].refund_status = "partial"; await say("refund.succeeded", p); expect(planOf(ASHA).plan.id).toBe("plus"); await say("dispute.opened", p); expect(planOf(ASHA).plan.id).toBe("plus"); world[p].refund_status = "full"; await say("refund.succeeded", p); expect(planOf(ASHA).plan.id).toBe("free"); const q = pay(session((await go()).d)); await say("payment.succeeded", q); expect(planOf(ASHA).plan.id).toBe("plus"); await say("dispute.lost", q); expect(planOf(ASHA).plan.id).toBe("free"); });
  it("sells nothing when Dodo has another price, adds tax or is in test mode, and India still works", async () => {
    shop.pdt_plus.price = 900; expect((await go()).status).toBe(409); shop.pdt_plus.price = 1900; shop.pdt_plus.tax_inclusive = false; expect((await go()).status).toBe(409); shop.pdt_plus.tax_inclusive = true; shop.pdt_plus.discount_bps = 100; expect((await go()).status).toBe(409); delete shop.pdt_plus.discount_bps; process.env.DODO_MODE = "test"; expect((await go()).status).toBe(409); expect((await buy()).status).toBe(200); expect(getDb().prepare("SELECT COUNT(*) AS n FROM payments WHERE provider = 'dodo'").get()).toEqual({ n: 0 });
  });
  it("a Dodo payment cannot settle a Razorpay order or the other way round", async () => { const { d } = await buy(); pay(d.orderId); await say("payment.succeeded", sessions[d.orderId]); expect(passesOf(ASHA)).toEqual([]); const w = session((await go()).d); expect(settle({ id: "x", order_id: w, amount: 1900, currency: "INR", status: "captured" })).toBe(false); });
  it("a database from before gets the new columns and keeps its payments", async () => { const db = getDb(); db.exec("DROP TABLE payments; CREATE TABLE payments (order_id TEXT PRIMARY KEY, user_email TEXT, plan TEXT NOT NULL, amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'created', payment_id TEXT UNIQUE, created_at TEXT NOT NULL, paid_at TEXT, refunded_at TEXT, test INTEGER NOT NULL DEFAULT 0); INSERT INTO payments (order_id, user_email, plan, amount, status, created_at) VALUES ('o1', 'asha@example.org', 'plus', 49900, 'paid', '2026')"); _resetDbForTesting(); expect(getDb().prepare("SELECT provider, currency, amount FROM payments").get()).toEqual({ provider: "razorpay", currency: "INR", amount: 49900 }); });
  it("keeps the exact signature form", () => { expect(signedDodo({ key: "", webhook: "whsec_c2VjcmV0", live: true, products: { plus: "", pro: "" } }, "{}", { id: "", time: "1", signature: "" })).toBe(false); });
});
