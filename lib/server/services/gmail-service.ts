import "server-only";
// THE PERSON'S OWN GMAIL. This file can do one thing to a mailbox: add a draft.
// It never reads a message. Sending is in gmail-send.ts, for one message the
// person pressed Send on. The connection is an app password they make for this and can end at
// any time in their Google account.
//
// Every message passes the confidentiality gate first, is written down, and
// at most NEW_PEOPLE_A_DAY people who were never written to before are taken
// in a day: more than that from a personal account looks like spam.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import fs from "fs";
import path from "path";
import { ImapFlow } from "imapflow";
import { gmailLink, validAddress, type MailMessage } from "../../mail-message";
import { detectResumeArchetype, resolveConfiguredMaxPages } from "../../resume-archetype";
import { applicationRepo, profileRepo } from "../repositories";
import { getDb } from "../db";
import { screenDraft } from "../draft-confidentiality";
import { withStage } from "../personal";
import { runResumeExport } from "../resume-export-pipeline";
import { getUserSingleton, setUserSingleton } from "../user-singletons";

export const NEW_PEOPLE_A_DAY = 10;
const ACCOUNT = "gmail_account", FROM = "mail_from", LOG = "mail_log", LOG_KEPT = 1000;
export class MailError extends Error { constructor(message: string, readonly status = 400) { super(message); } }

// ── The app password, locked with a key kept in a file beside the database ──
// so that a copy of the database alone (a backup, say) does not open anyone's mail.
function key(): Buffer {
  const db = getDb().name, file = path.join(path.dirname(path.resolve(db)), ".mail-key");
  try { return Buffer.from(fs.readFileSync(file, "utf-8").trim(), "hex"); } catch { /* made below */ }
  try { fs.writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" }); } catch { /* another request made it first */ }
  return Buffer.from(fs.readFileSync(file, "utf-8").trim(), "hex");
}
function lock(s: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key(), iv), body = Buffer.concat([c.update(s, "utf-8"), c.final()]);
  return [iv, c.getAuthTag(), body].map(b => b.toString("base64")).join(".");
}
function unlock(s: string): string {
  const [iv, tag, body] = s.split(".").map(x => Buffer.from(x, "base64")), d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString("utf-8");
}

// ── The mailbox ──
export type Mailbox = { connect(): Promise<void>; list(): Promise<{ path: string; specialUse?: string }[]>; append(path: string, raw: Buffer, flags: string[]): Promise<unknown>; logout(): Promise<void> };
export type OpenMailbox = (address: string, password: string) => Mailbox;
const gmail: OpenMailbox = (user, pass) => new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user, pass }, logger: false, greetingTimeout: 12_000, socketTimeout: 30_000 }) as unknown as Mailbox;

async function withDrafts<T>(address: string, password: string, open: OpenMailbox, f: (box: Mailbox, drafts: string) => Promise<T>): Promise<T> {
  const box = open(address, password);
  // Without a listener a dropped connection would end the whole server process.
  (box as unknown as { on?: (e: string, f: () => void) => void }).on?.("error", () => {});
  try { await box.connect(); } catch (e) {
    const x = e as Error & { authenticationFailed?: boolean };
    throw x.authenticationFailed ? new MailError("Gmail did not accept that address and app password. Make a new app password and try again. Your normal Google password does not work here.") : new MailError("Gmail could not be reached. Try again in a minute.", 502);
  }
  try {
    const drafts = (await box.list()).find(m => m.specialUse === "\\Drafts")?.path;
    if (!drafts) throw new MailError("Your Drafts folder is hidden from other apps. In Gmail open Settings, Labels, and tick \"Show in IMAP\" next to Drafts.");
    return await f(box, drafts);
  } finally { await box.logout().catch(() => {}); }
}

type Account = { address: string; secret: string; at: string };
export async function connectGmail(email: string, address: string, appPassword: string, open: OpenMailbox = gmail): Promise<{ connected: true; address: string }> {
  const a = address.trim().toLowerCase(), p = appPassword.replace(/\s+/g, "");
  if (!validAddress(a)) throw new MailError("That is not an email address.");
  if (!/^[a-z]{16}$/i.test(p)) throw new MailError("An app password is 16 letters. Make one in your Google account; your normal password does not work here.");
  await withDrafts(a, p, open, async () => {});
  setUserSingleton(email, ACCOUNT, { address: a, secret: lock(p), at: new Date().toISOString() } satisfies Account);
  return { connected: true, address: a };
}
export function disconnectGmail(email: string): void { getDb().prepare("DELETE FROM singletons WHERE user_email = ? AND key = ?").run(email, ACCOUNT); }
/** Never includes the password, in any form. */
/** The address messages are opened from: the connected one, else the one they chose, else the one in their profile. */
export function mailFrom(email: string): string {
  const a = getUserSingleton<Account>(email, ACCOUNT)?.address ?? getUserSingleton<string>(email, FROM) ?? profileRepo.get(email)?.email ?? email;
  return validAddress(a.trim()) ? a.trim() : "";
}
export function setMailFrom(email: string, address: string): void {
  if (!validAddress(address.trim())) throw new MailError("That is not an email address.");
  setUserSingleton(email, FROM, address.trim().toLowerCase());
}
export function gmailStatus(email: string): { connected: boolean; address: string | null } {
  const a = getUserSingleton<Account>(email, ACCOUNT);
  return { connected: !!a, address: a?.address ?? null };
}

// ── The message ──
const oneLine = (s: string) => s.replace(/[\r\n\0]+/g, " ").trim();
const word = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : (Buffer.from(s, "utf-8").toString("base64").length > 0 ? chunks(s).map(c => `=?UTF-8?B?${Buffer.from(c, "utf-8").toString("base64")}?=`).join("\r\n ") : ""));
const chunks = (s: string) => { const out: string[] = []; let cur = ""; for (const ch of s) { if (Buffer.byteLength(cur + ch) > 42) { out.push(cur); cur = ""; } cur += ch; } if (cur) out.push(cur); return out; };
const b64 = (b: Buffer) => b.toString("base64").replace(/.{1,76}/g, "$&\r\n").trimEnd();
export function buildMessage(m: MailMessage & { from: string; file?: { name: string; pdf: Buffer } }, now = new Date()): Buffer {
  const head = [`From: ${oneLine(m.from)}`, ...(m.to ? [`To: ${oneLine(m.to)}`] : []), `Subject: ${word(oneLine(m.subject))}`, `Date: ${now.toUTCString().replace("GMT", "+0000")}`, "MIME-Version: 1.0"];
  const text = ["Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", b64(Buffer.from(m.text.replace(/\r?\n/g, "\r\n"), "utf-8"))];
  if (!m.file) return Buffer.from([...head, ...text, ""].join("\r\n"));
  const mark = `careeros-${randomBytes(12).toString("hex")}`, name = oneLine(m.file.name).normalize("NFKD").replace(/[^\x20-\x7e]|["\\]/g, "") || "Resume.pdf";
  return Buffer.from([...head, `Content-Type: multipart/mixed; boundary="${mark}"`, "", `--${mark}`, ...text, `--${mark}`, `Content-Type: application/pdf; name="${name}"`, "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; filename="${name}"`, "", b64(m.file.pdf), `--${mark}--`, ""].join("\r\n"));
}

// ── Writing it down ──
export type MailEntry = { at: string; to: string; subject: string; how: "draft" | "opened" | "sent"; appId?: string; digest: string };
export const mailLog = (email: string): MailEntry[] => getUserSingleton<MailEntry[]>(email, LOG) ?? [];
const digest = (m: MailMessage, resume: boolean) => createHash("sha256").update(JSON.stringify([m.to.toLowerCase(), m.subject, m.text, resume])).digest("hex").slice(0, 32);

export type MailRequest = MailMessage & { appId?: string; resume?: boolean; how: "draft" | "opened" | "sent" };
export type Deliver = (m: { from: string; to: string; password: string; raw: Buffer }) => Promise<void>;
export const SENT_A_DAY = 40;
export type MailResult = { how: "draft" | "opened" | "sent"; link: string | null; /** As checked: what the message box must open. */ message: MailMessage; already?: boolean; lastWrote?: string | null };

/** One message, chosen by the person on a signed-in page: into their Drafts, or opened in Gmail. Nothing is sent. */
export async function prepareMail(email: string, r: MailRequest, opts: { now?: Date; open?: OpenMailbox; exporter?: typeof runResumeExport; deliver?: Deliver } = {}): Promise<MailResult> {
  const now = opts.now ?? new Date(), m = { to: r.to.trim(), subject: oneLine(r.subject).slice(0, 250), text: r.text.trim() };
  if (m.to && !validAddress(m.to)) throw new MailError("The address to write to is not right.");
  if (!m.text) throw new MailError("The message is empty.");
  if (m.text.length > 20_000) throw new MailError("The message is too long.");
  if (!m.subject) throw new MailError("Give it a subject first.");
  const s = screenDraft(`${m.subject}\n${m.text}`);
  if (!s.ok) throw new MailError(`It names something confidential: ${s.labels.join(", ")}. Change that first.`);
  const cut = s.text.indexOf("\n"); m.subject = s.text.slice(0, cut); m.text = s.text.slice(cut + 1);

  const log = mailLog(email), id = digest(m, !!r.resume), to = m.to.toLowerCase(), earlier = to ? log.filter(x => x.to === to) : [];
  const account = getUserSingleton<Account>(email, ACCOUNT), link = gmailLink(m, mailFrom(email) || undefined);
  if (r.how === "sent") {
    if (!m.to) throw new MailError("Add the address to send to.");
    if (log.some(x => x.digest === id && x.how === "sent")) throw new MailError("You already sent exactly this to them.", 409);
    if (log.filter(x => x.how === "sent" && x.at.slice(0, 10) === now.toISOString().slice(0, 10)).length >= SENT_A_DAY) throw new MailError(`That is ${SENT_A_DAY} emails today. More than that can get your account limited by Google.`);
  }
  if (log.some(x => x.digest === id && x.how === r.how)) return { how: r.how, link, message: m, already: true };
  const day = now.toISOString().slice(0, 10), firsts = new Map<string, string>();
  for (const x of log) if (x.to && !firsts.has(x.to)) firsts.set(x.to, x.at.slice(0, 10));
  if (to && !earlier.length && [...firsts.values()].filter(d => d === day).length >= NEW_PEOPLE_A_DAY) throw new MailError(`That is ${NEW_PEOPLE_A_DAY} new people today. More than that from a personal address starts to look like spam, so carry on tomorrow.`, 429);

  if (r.how === "draft" || r.how === "sent") {
    if (!account) throw new MailError("Connect Gmail in Settings first.", 409);
    let password: string;
    try { password = unlock(account.secret); } catch { throw new MailError("The saved Gmail connection can no longer be opened. Connect it again in Settings.", 409); }
    const file = r.resume ? await resumeFile(email, r.appId, opts.exporter ?? runResumeExport) : undefined;
    const raw = buildMessage({ ...m, from: account.address, file }, now);
    if (r.how === "sent") {
      if (!opts.deliver) throw new MailError("Sending is not available here.", 500);
      await opts.deliver({ from: account.address, to: m.to, password, raw });
    } else await withDrafts(account.address, password, opts.open ?? gmail, async (box, drafts) => { if (!await box.append(drafts, raw, ["\\Draft", "\\Seen"])) throw new MailError("Gmail did not take the draft. Try again.", 502); });
  }
  const entry: MailEntry = { at: now.toISOString(), to, subject: m.subject, how: r.how, ...(r.appId ? { appId: r.appId } : {}), digest: id };
  setUserSingleton(email, LOG, [...mailLog(email), entry].slice(-LOG_KEPT));
  const app = r.appId ? applicationRepo.getById(email, r.appId) : undefined;
  if (app) applicationRepo.update(email, app.id, { emailEvents: [...(app.emailEvents ?? []), { channel: "gmail", status: r.how, to: m.to, subject: m.subject, at: entry.at }] });
  return { how: r.how, link, message: m, lastWrote: earlier.at(-1)?.at ?? null };
}

async function resumeFile(email: string, appId: string | undefined, exporter: typeof runResumeExport): Promise<{ name: string; pdf: Buffer }> {
  const app = appId ? applicationRepo.getById(email, appId) : undefined, raw = profileRepo.get(email);
  if (!app?.resumeContent || !raw) throw new MailError("There is no resume for this job yet. Make it first, or leave the resume out.");
  const p = withStage(email, raw), archetype = app.resumeArchetype ?? detectResumeArchetype(p, app);
  const out = await exporter({ resumeContent: app.resumeContent, archetype, maxPages: resolveConfiguredMaxPages(p, app, archetype), profile: p });
  if (!out.ok) throw new MailError(`The resume did not pass its checks: ${String(out.body.error ?? "open it to see why").slice(0, 300)}`, 422);
  return { name: `${p.name.trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "Resume"}-Resume.pdf`, pdf: out.pdfBuffer };
}
