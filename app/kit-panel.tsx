"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { answered, countKit, type ApplyKit, type KitItem } from "../lib/apply-kit";
import type { Application } from "../lib/store";

type View = { kit: ApplyKit | null; digest: string | null; supported?: boolean; openFirst?: string | null; sheetStarted?: boolean };
const FROM: Record<KitItem["from"], string> = { sheet: "Your answer sheet", profile: "Your profile", saved: "You answered this before", essay: "Draft, check it", you: "You", resume: "Your resume", skip: "Left empty" };

/** Every question on this job's form with its answer. The person approves it; the browser extension then fills exactly that. */
export function KitPanel({ app }: { app: Application }) {
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [unsaved, setUnsaved] = useState<Set<string>>(new Set());

  const call = useCallback(async (what: string, init?: RequestInit) => {
    setBusy(what); setError("");
    try {
      const r = await fetch(`/api/apply/kit${init ? "" : `?app=${encodeURIComponent(app.id)}`}`, init), d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "That did not work");
      setV(x => ({ ...x, ...d }));
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(""); }
  }, [app.id]);
  useEffect(() => { void call("load"); }, [call]);
  const post = (what: string, body: object) => call(what, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: what.split(":")[0], app: app.id, ...body }) });
  const dirty = (id: string, on: boolean) => setUnsaved(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });

  if (!v || v.supported === undefined) return error ? <p className="say bad" role="alert">{error}</p> : null;
  if (!v.supported) return <section className="panel pad"><h2>Filling the form for you</h2><p style={{ marginTop: 10 }}>This works for jobs on Greenhouse and Ashby so far, and this one is somewhere else. You can still get answers written below and copy them over.</p></section>;
  if (v.openFirst && !v.kit) return (
    <section className="panel pad stack"><div><h2>Fill the form for me</h2><p style={{ marginTop: 10 }}>{app.company} uses Ashby, which shows its questions only on the form. Open it, and the browser extension offers to prepare your answers. You check and approve them here, then it fills them in. You press Submit.</p></div>
      {!v.sheetStarted && <p className="say">Fill in your <Link href="/answers/">answer sheet</Link> first. Without it most questions are left for you.</p>}
      <div className="line"><a className="btn main" href={v.openFirst} target="_blank" rel="noopener noreferrer">Open the form</a><Link className="btn" href="/answers/#extension">Set up the extension</Link><button className="btn" onClick={() => call("load")} disabled={!!busy}>I have done that</button></div></section>);
  const kit = v.kit, n = kit && countKit(kit), shown = kit?.items.filter(i => i.from !== "skip") ?? [];
  const order = [shown.filter(i => !i.personal && i.from !== "resume" && (i.from === "essay" || i.from === "you")), shown.filter(i => i.personal), shown.filter(i => ["sheet", "profile", "saved", "resume"].includes(i.from))];

  return (
    <section className="panel pad stack">
      <div className="line apart">
        <div className="grow"><h2>{kit ? `${n!.ready} of ${n!.asked} answers ready` : "Fill the form for me"}</h2>
          <p className="fine" style={{ marginTop: 8 }}>{kit ? `Read from ${kit.company}'s own form on ${new Date(kit.readAt).toLocaleString()}.` : "It reads the questions on this job's form and answers what it can from your answer sheet and profile. You check it, then the browser extension fills it in. You press Submit."}</p></div>
        <button className={`btn${kit ? "" : " main"}`} onClick={() => post("build", {})} disabled={!!busy}>{busy === "build" ? "Working on your answers..." : kit ? "Prepare it again" : "Prepare my answers"}</button>
      </div>
      {error && <p className="say bad" role="alert">{error}</p>}
      {!v.sheetStarted && <p className="say">Fill in your <Link href="/answers/">answer sheet</Link> first. Without it most questions are left for you.</p>}
      {kit?.aiRule && <div className="say bad stack tight"><h3>{kit.company} has rules about using AI</h3><p>Read them before you apply. No answers were drafted for this form. Decide for yourself whether they also cover your resume, which was written with AI.</p><details><summary>What they say</summary><p style={{ marginTop: 8 }}>{kit.aiRule}</p></details></div>}
      {kit?.notes.map(x => <p key={x} className="fine">{x}</p>)}

      {kit && ["Check these", "Only you, on the form itself", "From what you already told us"].map((title, k) => order[k].length > 0 && (
        <div key={title} style={{ marginTop: 18 }}><h3 style={{ marginBottom: 14 }}>{title}</h3>
          <ul className="rows">{order[k].map(i => <li key={i.id}><Item i={i} kit={kit} busy={busy} onDirty={dirty} save={(answer, remember) => post(`answer:${i.id}`, { id: i.id, answer, remember })} /></li>)}</ul></div>
      ))}

      {kit && (kit.approvedAt
        ? <div className="say good stack tight" role="status"><h3>Approved</h3><p>Open the form. With the browser extension connected, press <b>Fill it in</b>, read it all, and press Submit yourself. Changing an answer here takes the approval away.</p>
            <div className="line"><a className="btn main" href={kit.applyUrl} target="_blank" rel="noopener noreferrer">Open the form</a><Link className="btn" href="/answers/#extension">Set up the extension</Link></div></div>
        : <div className="well stack tight"><p>{n!.yours ? `${n!.yours} needed answer${n!.yours === 1 ? " is" : "s are"} left for you. You can approve now and answer ${n!.yours === 1 ? "it" : "them"} on the form.` : "Every needed answer is ready."}{kit.resume.ready ? "" : ` ${kit.resume.note ?? ""}`}</p>
            {kit.system === "ashby" ? <p><b>Before you approve:</b> Ashby saves each answer, and your resume, with {kit.company} as they are filled in. That happens before you press Submit.</p> : kit.resume.ready && <p><b>Before you approve:</b> Greenhouse uploads your resume when it is attached, before you press Submit.</p>}
            <div className="line"><button className="btn main big" onClick={() => post("approve", { digest: v.digest })} disabled={!!busy || unsaved.size > 0}>{busy === "approve" ? "Making the resume file..." : "I have read these. Approve"}</button>{unsaved.size > 0 && <span className="is-mid">Save your changes first</span>}</div></div>)}
    </section>
  );
}

function Item({ i, kit, busy, save, onDirty }: { i: KitItem; kit: ApplyKit; busy: string; save: (a: string | string[], remember: boolean) => Promise<boolean>; onDirty: (id: string, on: boolean) => void }) {
  const [text, setText] = useState<string | string[]>(i.answer);
  const [remember, setRemember] = useState(false);
  useEffect(() => { setText(i.answer); onDirty(i.id, false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [i.answer, i.id]);
  const changed = JSON.stringify(text) !== JSON.stringify(i.answer);
  const put = (t: string | string[]) => { setText(t); onDirty(i.id, JSON.stringify(t) !== JSON.stringify(i.answer)); };
  const head = <div className="line apart"><b id={`q-${i.id}`}>{i.label}{i.required ? "" : " (optional)"}</b><span className={`tag${answered(i) || i.from === "resume" ? "" : " is-mid"}`}>{FROM[i.from]}</span></div>;
  const help = i.help && <details><summary>Their note</summary><p className="fine" style={{ marginTop: 6 }}>{i.help}</p></details>;
  if (i.personal) return <div className="grow stack tight">{head}<p className="fine">{i.why}</p>{help}</div>;
  if (i.from === "resume") return <div className="grow stack tight">{head}<p>{kit.resume.ready ? `${kit.resume.fileName}${kit.resume.pages ? `, ${kit.resume.pages} page${kit.resume.pages === 1 ? "" : "s"}` : ""}` : kit.resume.note}</p></div>;
  if (i.type === "file" || i.type === "date") return <div className="grow stack tight">{head}<p className="fine">{i.why}</p></div>;
  return (
    <div className="grow stack tight">
      {head}{i.why && <p className="fine">{i.why}</p>}{help}
      {i.type === "long" || i.from === "essay" ? <textarea rows={6} aria-labelledby={`q-${i.id}`} value={text as string} onChange={e => put(e.target.value)} />
        : i.type === "one" ? <select aria-labelledby={`q-${i.id}`} value={text as string} onChange={e => put(e.target.value)}><option value="">Leave it for the form</option>{i.options.map(o => <option key={o.value} value={o.label}>{o.label}</option>)}</select>
          : i.type === "many" ? <div role="group" aria-labelledby={`q-${i.id}`}>{i.options.map(o => <label key={o.value} className="check"><input type="checkbox" checked={(text as string[]).includes?.(o.label) ?? false} onChange={e => { const cur = Array.isArray(text) ? text : []; put(e.target.checked ? [...cur, o.label] : cur.filter(x => x !== o.label)); }} />{o.label}</label>)}</div>
            : <input aria-labelledby={`q-${i.id}`} value={text as string} onChange={e => put(e.target.value)} />}
      {i.toCheck?.map(x => <p key={x} className="is-bad">{x}</p>)}
      {changed && <div className="line"><button className="btn small main" disabled={!!busy} onClick={() => save(text, remember)}>Save</button><button className="btn small" onClick={() => put(i.answer)}>Undo</button>{i.type !== "many" && i.type !== "long" && <label className="check"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />Use this answer next time</label>}</div>}
    </div>
  );
}
