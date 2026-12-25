// Is this server ready for other people? npm run check:server
// Reads only. Prints no keys, names or addresses of anyone.
import fs from "fs"; import os from "os"; import net from "net"; import path from "path"; import { execFileSync } from "child_process";
import { loadEnv } from "./load-env";
loadEnv();
type Row = [ok: "ok" | "FIX" | "note", what: string, detail: string];
const rows: Row[] = [], add = (...r: Row) => rows.push(r), run = (c: string, a: string[]) => { try { return execFileSync(c, a, { stdio: ["ignore", "pipe", "ignore"], timeout: 15_000 }).toString().trim(); } catch { return ""; } };
const reach = (host: string, port: number) => new Promise<boolean>(r => { const s = net.connect({ host, port, timeout: 6000 }, () => { s.destroy(); r(true); }); s.on("error", () => r(false)); s.on("timeout", () => { s.destroy(); r(false); }); });
(async () => {
  const mem = fs.existsSync("/proc/meminfo") ? fs.readFileSync("/proc/meminfo", "utf-8") : "", gb = (k: string) => Number(mem.match(new RegExp(`^${k}:\\s+(\\d+)`, "m"))?.[1] ?? 0) / 1_048_576;
  const total = gb("MemTotal") || os.totalmem() / 2 ** 30, swap = gb("SwapTotal"), free = gb("MemAvailable");
  add(total >= 3.5 ? "ok" : total + swap >= 3.5 ? "note" : "FIX", "Memory", `${total.toFixed(1)} GB, ${free.toFixed(1)} GB free now, swap ${swap.toFixed(1)} GB. For a first group: 4 GB, or 2 GB with 2 GB of swap.`);
  add(os.cpus().length >= 2 ? "ok" : "note", "Processors", `${os.cpus().length}. Two or more keeps the app quick while the daily search runs.`);
  const d = fs.statfsSync("."), left = d.bavail * d.bsize / 2 ** 30; add(left >= 5 ? "ok" : "FIX", "Disk", `${left.toFixed(0)} GB free. Keep 5 GB.`);
  add(Number(process.versions.node.split(".")[0]) >= 20 ? "ok" : "FIX", "Node", process.versions.node);
  const office = run("soffice", ["--version"]); add(office ? "ok" : "FIX", "Resume PDFs", office || "LibreOffice is missing: resumes cannot be made.");
  add(/careeros/.test(run("pm2", ["jlist"])) ? "ok" : "note", "App process", "Run by pm2 as careeros.");
  const boot = run("systemctl", ["is-enabled", "pm2-careeros"]); add(boot === "enabled" ? "ok" : "FIX", "Starts after a reboot", boot || "not set up. As root: env PATH=$PATH pm2 startup systemd -u careeros --hp /home/careeros");
  const url = process.env.NEXT_PUBLIC_APP_URL ?? ""; add(/^https:\/\//.test(url) ? "ok" : "note", "Web address", url ? (/^https/.test(url) ? "https" : "Not https: sign-in does not work without it.") : "NEXT_PUBLIC_APP_URL is not set. Check yourself that the address starts with https.");
  if (/^https/.test(url)) { const h = await fetch(`${url.replace(/\/$/, "")}/api/health`, { signal: AbortSignal.timeout(10_000) }).then(r => r.ok, () => false); add(h ? "ok" : "FIX", "Answers from outside", h ? "yes" : "no answer at its own address"); }
  for (const [k, why] of [["ADMIN_EMAIL", "who the owner is"], ["CRON_SECRET", "the daily run"], ["OPENROUTER_API_KEY", "the AI"]] as const) add(process.env[k] ? "ok" : "FIX", k, process.env[k] ? "set" : `missing: ${why} needs it`);
  const envFile = [".env", ".env.local"].filter(f => fs.existsSync(f) && (fs.statSync(f).mode & 0o077)); add(envFile.length ? "FIX" : "ok", "Settings file is private", envFile.length ? `Others on this server can read it. Run: chmod 600 ${envFile.join(" ")}` : "yes");
  add(await reach("smtp.gmail.com", 465) ? "ok" : "note", "Can send through Gmail", "If this is not ok, the hosting company blocks sending: Send now will not work, Open in Gmail and Save to my drafts will.");
  const { getDb } = await import("../lib/server/db"), { listBackups } = await import("../lib/server/backup"), { gatewayStore } = await import("../lib/server/gateway-store"), { dailyAiUsd } = await import("../lib/server/usage"), db = getDb();
  add(db.pragma("quick_check", { simple: true }) === "ok" ? "ok" : "FIX", "Database", `${(fs.statSync(db.name).size / 1_048_576).toFixed(0)} MB`);
  add(path.resolve(db.name).startsWith(path.resolve(".next")) ? "FIX" : "ok", "Data is outside the build", "yes");
  const b = listBackups()[0], old = b ? (Date.now() - b.at.getTime()) / 86_400_000 : 99; add(old < 2 ? "ok" : "FIX", "Backup", b ? `last one ${old.toFixed(1)} days ago` : "none yet. Run: npm run backup");
  const n = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'user'").get() as { n: number }).n, cap = gatewayStore.getSettings().caps.openrouter, spent = gatewayStore.monthlySpend("openrouter");
  add(cap != null ? "ok" : "FIX", "Monthly AI limit", cap != null ? `$${cap}, $${spent.toFixed(2)} used this month` : "none set. Settings, Model gateway: set one before inviting people.");
  // How long real lists took here, with the real AI: what decides how many people one night can serve.
  const took = (db.prepare("SELECT data FROM singletons WHERE key = 'daily_run'").all() as { data: string }[]).map(r => JSON.parse(r.data) as { startedAt: string; finishedAt: string | null; scored?: number; error?: string }).filter(r => r.finishedAt && !r.error && r.scored).map(r => (new Date(r.finishedAt!).getTime() - new Date(r.startedAt).getTime()) / 60_000).sort((x, y) => x - y);
  if (took.length) { const mid = took[took.length >> 1], { listsAtOnce } = await import("../lib/server/services/daily-list-service"); add("note", "Job lists", `${mid.toFixed(0)} minutes each here (${took.length} timed), ${listsAtOnce()} at a time: about ${Math.floor(8 * 60 / Math.max(mid, 0.5) * listsAtOnce())} people in an 8 hour night.`); }
  const day = db.prepare("SELECT COUNT(*) AS days, COALESCE(SUM(c), 0) AS usd FROM (SELECT user_email, substr(at, 1, 10) AS d, SUM(cost_usd) AS c FROM ai_calls WHERE user_email IS NOT NULL GROUP BY 1, 2)").get() as { days: number; usd: number };
  if (day.days) add("note", "Real AI cost", `$${(day.usd / day.days).toFixed(2)} for one person on one day, over ${day.days} such days.`);
  const { plansOn } = await import("../lib/server/billing/passes"), { razorpayKeys, isTest } = await import("../lib/server/billing/razorpay"), { seller } = await import("../lib/server/billing/seller"), k = razorpayKeys();
  add(plansOn() ? "ok" : "FIX", "Plans", plansOn() ? "on: people without a plan cost nothing" : "off: everyone invited uses AI at your cost. Turn them on under People, Invite someone.");
  const { dodoKeys, priceProblem } = await import("../lib/server/billing/dodo"), dodo = dodoKeys(), wrong = dodo ? (await Promise.all((["plus", "pro"] as const).map(async p => { try { const w = await priceProblem(dodo, p); return w && `${p}: ${w}`; } catch (e) { return `${p}: ${(e as Error).message}`; } }))).filter(Boolean) : [];
  add(!dodo ? "note" : wrong.length ? "FIX" : dodo.live ? "ok" : "note", "Payments outside India", !dodo ? "closed: the DODO settings are not all set" : wrong.length ? `the price at Dodo Payments does not match the Plans page. ${wrong.join("; ")}` : dodo.live ? "live, and the prices match" : "test mode, and the prices match");
  add(k && !isTest(k) && seller() ? "ok" : "note", "Payments in India", !seller() ? "closed: SELLER_NAME, SELLER_EMAIL, SELLER_ADDRESS and SELLER_PHONE are not all set" : !k ? "closed: the three RAZORPAY settings are not all set" : isTest(k) ? "test keys: only the owner can try it" : "live");
  add("note", "People", plansOn() ? `${n} invited. What they may use follows their plan.` : `${n} invited. Each may use up to $${dailyAiUsd().toFixed(2)} of AI a day, so at most $${(n * dailyAiUsd() * 30).toFixed(0)} a month for them.`);
  add(/cron\/automation/.test(run("crontab", ["-l"])) ? "ok" : "note", "Daily run", "Looks for it in this user's crontab. If it is in root's, that is fine.");
  for (const [ok, what, detail] of rows) console.log(`${ok.padEnd(5)} ${what}: ${detail}`);
  const bad = rows.filter(r => r[0] === "FIX").length; console.log(bad ? `\n${bad} to fix before inviting more people.` : "\nReady for a first group.");
})().catch(e => { console.error((e as Error).message); process.exit(1); });
