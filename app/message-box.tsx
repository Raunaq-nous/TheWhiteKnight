"use client";

import { useEffect, useRef, useState } from "react";
import { changeDraft, EditBox } from "./edit-box";
import { joinDraft, mailtoLink, openerFor, splitDraft, validAddress, type MailMessage } from "../lib/mail-message";
import { stillApplies } from "../lib/draft-flags";
import type { RefineKind } from "../lib/server/services/refine-service";

type Account = { connected: boolean; from: string };
let asked: Promise<Account> | null = null;
/** The person's own address and whether Gmail is connected, asked once per page. */
const account = () => (asked ??= fetch("/api/mail/gmail").then(r => (r.ok ? r.json() : null)).then(d => ({ connected: !!d?.connected, from: d?.from ?? "" })).catch(() => { asked = null; return { connected: false, from: "" }; }));
const device = () => ({ ua: navigator.userAgent, touchMac: /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 });
const EMAILS: RefineKind[] = ["email", "ceo", "help"];

/**
 * One message, the same everywhere: who it is from and to, its subject and
 * words, all editable; a box to say what should change; and one press that
 * opens it filled in, ready to send. With Gmail connected, "Send now" sends
 * it from here: one message, on one press, never by itself.
 */
export function MessageBox({ kind, draft, to, name, linkedinUrl, appId, about, hasResume, toCheck = [], onChange, onSent, onTo, channel, page, subjectIdea = "" }: {
  kind: RefineKind; draft: string; to?: string; name?: string; linkedinUrl?: string; appId?: string; about?: string; hasResume?: boolean; toCheck?: string[];
  /** Email or LinkedIn, when the kind does not say. */
  channel?: "email" | "linkedin" | "page";
  /** The subject when the draft came without one. */
  subjectIdea?: string;
  /** For "page": where it is posted. */
  page?: { url: string; label: string };
  /** The new words, "Subject: ..." first for an email. Called when they are changed. */
  onChange?: (draft: string) => void;
  /** After it went, or the person says it did: the final words and the address they went to. */
  onSent?: (final: string, to: string) => void;
  /** The person corrected the address. */
  onTo?: (to: string) => void;
}) {
  const onPage = channel === "page";
  const email = (channel ?? (EMAILS.includes(kind) ? "email" : "linkedin")) === "email";
  const first = splitDraft(draft);
  const [subject, setSubject] = useState(first.subject || subjectIdea);
  const [text, setText] = useState(first.text);
  const [toAddress, setTo] = useState(to ?? "");
  const [me, setMe] = useState<Account>({ connected: false, from: "" });
  const [from, setFrom] = useState("");
  const [older, setOlder] = useState<string[]>([]);
  // Every warning there has been, each with the text it was about: which of them still hold is worked out from the words.
  const [all, setAll] = useState<{ flag: string; about: string }[]>(toCheck.map(flag => ({ flag, about: draft })));
  const [resume, setResume] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [sent, setSent] = useState(false);
  const [gone, setGone] = useState(false);
  const mine = useRef(draft);

  useEffect(() => { if (email) void account().then(a => { setMe(a); setFrom(f => f || a.from); }); }, [email]);
  // A new draft from outside replaces this one; our own changes coming back do not.
  useEffect(() => { if (draft === mine.current) return; mine.current = draft; const n = splitDraft(draft); setSubject(n.subject || subjectIdea); setText(n.text); setOlder([]); setSent(false); setNote(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [draft]);
  useEffect(() => { setAll(toCheck.map(flag => ({ flag, about: draft }))); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [toCheck.join("|")]);
  useEffect(() => { if (to) setTo(to); }, [to]);

  const whole = (s = subject, t = text) => (email ? joinDraft(s, t) : t);
  const keep = (next: string) => { if (next === mine.current) return; mine.current = next; onChange?.(next); };
  const put = (d: string) => { const n = email ? splitDraft(d, subject) : { subject: "", text: splitDraft(d).text }; setSubject(n.subject); setText(n.text); keep(whole(n.subject, n.text)); };

  const change = async (instruction: string) => {
    // Locked while it is being changed, so nothing typed meanwhile is lost.
    setBusy("change");
    try {
    const before = whole(), r = await changeDraft({ kind, text: before, instruction, appId, about });
    setOlder(o => [...o, before]); put(r.text); setAll(a => [...a, ...r.toCheck.map(flag => ({ flag, about: r.text }))]); setChecked(false); setNote(null);
    return r.note ? `Changed, but one part was left out: ${r.note}` : undefined;
    } finally { setBusy(""); }
  };

  const prepare = async (how: "opened" | "draft") => {
    keep(whole());
    if (from.trim() && from.trim() !== me.from && !me.connected) { await fetch("/api/mail/gmail", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: from.trim() }) }).then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Your own address is not right."); }); setMe(m => ({ ...m, from: from.trim() })); asked = null; }
    const r = await fetch("/api/mail/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: toAddress.trim(), subject, text, appId, resume: how === "draft" && resume, how }) }), d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error ?? "That did not work. Try again.");
    return d as { message: MailMessage; already?: boolean; lastWrote?: string | null };
  };
  const wrote = (d: { lastWrote?: string | null }) => (d.lastWrote ? ` You last prepared a message to them on ${new Date(d.lastWrote).toLocaleDateString()}.` : "");

  const open = async () => {
    setBusy("open"); setNote(null);
    const here = device(), phone = openerFor({ to: "", subject: "", text: "" }, here)?.how === "app";
    // Opened at once, so the browser sees it as this press and does not block it.
    const tab = phone ? null : window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const d = await prepare("opened"), link = openerFor(d.message, here, from.trim() || undefined);
      if (!link) throw new Error("This message is too long to open that way. Copy it instead.");
      if (link.how === "app") window.location.href = link.url;
      else if (tab) tab.location.href = link.url;
      else throw new Error("Your browser blocked the new tab. Allow it for this site and press again.");
      setGone(true);
      setNote({ ok: true, text: `Opened, filled in. Read it there and press Send.${link.how === "app" && from ? ` Check that it is from ${from}.` : ""}${wrote(d)}` });
    } catch (e) { tab?.close(); setNote({ ok: false, text: (e as Error).message }); } finally { setBusy(""); }
  };
  const save = async () => {
    setBusy("save"); setNote(null);
    try { const d = await prepare("draft"); setGone(true); setNote({ ok: true, text: `${d.already ? "This one is already in your Gmail drafts." : `It is in your Gmail drafts${resume ? ", with your resume attached" : ""}.`} Open it there and press Send.${wrote(d)}` }); } catch (e) { setNote({ ok: false, text: (e as Error).message }); } finally { setBusy(""); }
  };
  const sendIt = async () => {
    setBusy("send"); setNote(null); keep(whole());
    try {
      const r = await fetch("/api/mail/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: toAddress.trim(), subject, text, appId, resume }) }), d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? "It is not certain that it was sent. Look in your Gmail Sent folder before trying again.");
      setGone(false); setSent(true); onSent?.(whole(), toAddress.trim());
      setNote({ ok: true, text: `Sent to ${toAddress.trim()} from ${me.from}${resume ? ", with your resume" : ""}. It is in your Gmail Sent folder.` });
    } catch (e) { setNote({ ok: false, text: e instanceof TypeError ? "The connection dropped. Look in your Gmail Sent folder before trying again." : (e as Error).message }); } finally { setBusy(""); }
  };
  const copy = async (thenOpen?: string) => {
    keep(whole());
    // The tab first: after waiting for the clipboard a phone may refuse to open it.
    const done = navigator.clipboard.writeText(text);
    if (thenOpen) window.open(thenOpen, "_blank", "noopener,noreferrer");
    try { await done; setGone(true); setNote({ ok: true, text: thenOpen && onPage ? "Copied, and the page is open. Paste it there as a comment." : thenOpen ? "Copied, and their profile is open. Press Message or Connect there, then paste. LinkedIn does not let apps fill it in for you." : "Copied." }); } catch { setNote({ ok: false, text: "Your browser did not allow copying. Press and hold the text to copy it." }); }
  };

  const now = whole(), checks = [...new Set(all.filter(x => stillApplies(x.flag, now, x.about)).map(x => x.flag))];
  const badTo = !!toAddress.trim() && !validAddress(toAddress.trim()), ready = !!text.trim() && (!email || (!!subject.trim() && !badTo));
  const search = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(name ?? "")}`;
  return (
    <div className="stack tight message-box">
      {email && <div className="mail-head">
        <label><span>From</span><input type="email" value={from} onChange={e => setFrom(e.target.value)} readOnly={me.connected} autoCapitalize="none" autoComplete="email" placeholder="Your address" /></label>
        <label><span>To</span><input type="email" value={toAddress} onChange={e => setTo(e.target.value)} onBlur={() => { const t = toAddress.trim(); if (t !== (to ?? "") && (!t || validAddress(t))) onTo?.(t); }} disabled={busy === "change"} autoCapitalize="none" autoComplete="off" placeholder={name ? `${name}'s address: not found yet` : "Their address"} aria-invalid={badTo} /></label>
        <label><span>Subject</span><input value={subject} disabled={busy === "change"} onChange={e => setSubject(e.target.value)} onBlur={() => keep(whole())} maxLength={250} placeholder="What it is about" /></label>
      </div>}
      <textarea value={text} disabled={busy === "change"} onChange={e => setText(e.target.value)} onBlur={() => keep(whole())} rows={Math.min(18, Math.max(6, Math.ceil(text.length / 38) + (text.match(/\n/g)?.length ?? 0)))} aria-label="The message" />
      {!email && !onPage && <small>{text.length} characters. A note sent with a connection request holds about 200, a message far more.</small>}
      {checks.length > 0 && <div className="say bad" role="alert"><b>Fix before sending</b><ul className="dots">{checks.map(x => <li key={x}>{x}</li>)}</ul>{email && me.connected && <label className="check"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} /><span>I have checked these</span></label>}</div>}
      <EditBox change={change} undo={older.length ? () => { const o = older[older.length - 1]; setOlder(older.slice(0, -1)); put(o); } : undefined} />
      <div className="line">
        {email ? <>
          {me.connected && <button type="button" className="btn small main" onClick={sendIt} disabled={!!busy || !ready || !toAddress.trim() || sent || (checks.length > 0 && !checked)}>{busy === "send" ? "Sending..." : sent ? "Sent" : "Send now"}</button>}
          <button type="button" className={me.connected ? "btn small" : "btn small main"} onClick={open} disabled={!!busy || !ready}>{busy === "open" ? "Opening..." : "Open in Gmail, ready to send"}</button>
          {me.connected && <button type="button" className="btn small" onClick={save} disabled={!!busy || !ready}>{busy === "save" ? "Saving..." : "Save to my drafts"}</button>}
          <button type="button" className="btn small" onClick={() => copy()} disabled={!text.trim()}>Copy</button>
          {me.connected && hasResume && <label className="check"><input type="checkbox" checked={resume} onChange={e => setResume(e.target.checked)} /><span>Attach my resume <small>(not with Open in Gmail)</small></span></label>}
        </> : onPage && page ? <>
          <button type="button" className="btn small main" onClick={() => copy(page.url)} disabled={!text.trim()}>{page.label}</button>
          <button type="button" className="btn small" onClick={() => copy()} disabled={!text.trim()}>Copy</button>
        </> : <>
          <button type="button" className="btn small main" onClick={() => copy(linkedinUrl || search)} disabled={!text.trim()}>{linkedinUrl ? "Copy and open their LinkedIn" : "Copy and find them on LinkedIn"}</button>
          <button type="button" className="btn small" onClick={() => copy()} disabled={!text.trim()}>Copy</button>
        </>}
      </div>
      {email && !toAddress.trim() && <p className="fine">No address was found for {name || "them"}. Type it in To if you know it, or add it in Gmail.</p>}
      {note && <p role={note.ok ? "status" : "alert"} className={note.ok ? "is-good" : "is-bad"}>{note.text}{note.ok && email && gone && <> <a href={mailtoLink({ to: toAddress.trim(), subject, text })}>Did not open? Use another mail app</a></>}</p>}
      {gone && onSent && !sent && <p><button type="button" className="btn small" onClick={() => { setSent(true); setNote(null); onSent(whole(), toAddress.trim()); }}>I have sent it</button></p>}
      {sent && !note && <p className="is-good" role="status">Noted.</p>}
    </div>
  );
}
