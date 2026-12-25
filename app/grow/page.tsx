"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Header, Footer, Hold, shapeOf } from "../components";
import { changeDraft, EditBox } from "../edit-box";
import { OPP_KIND_LABEL, type Mine, type OppKind, type Opportunity } from "../../lib/opportunities";

type Pick = Opportunity & { fit: { score: number; reasons: string[] }; why?: string; poor?: boolean };
type View = { picks: Pick[]; mine: Mine[]; total: number; readAt: string };
const PAINT: Record<OppKind, string> = { competition: "yellow", hackathon: "pink", "open-source": "mint", research: "blue", fellowship: "orange", freelance: "chalk", practice: "stone", speaking: "pink" };

export default function GrowPage() {
  const [v, setV] = useState<View | null>(null);
  const [kind, setKind] = useState<OppKind | "all">("all");
  const [busy, setBusy] = useState("load");
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);

  const call = async (what: string, body?: object) => {
    setBusy(what); setError("");
    try {
      const r = await fetch("/api/opportunities", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined), d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "That did not work");
      setV(d); return d as View;
    } catch (e) { setError((e as Error).message); return null; } finally { setBusy(""); }
  };
  // The list appears at once; the reasons follow when they are written.
  useEffect(() => { void call("load").then(d => { if (d?.picks.some((p, i) => i < 12 && !p.why && !p.poor)) void call("why", { action: "explain" }).then(ok => { if (!ok) setError(""); }); }); }, []);

  const kinds = [...new Set(v?.picks.map(p => p.kind) ?? [])], shown = (v?.picks ?? []).filter(p => kind === "all" || p.kind === kind), doing = v?.mine.filter(m => m.state === "doing") ?? [], saved = v?.mine.filter(m => m.state === "saved") ?? [], done = v?.mine.filter(m => m.state === "done") ?? [];
  const act = (id: string, state: string, x: object = {}) => call(`${state}-${id}`, { action: "state", id, state, ...x });

  return (
    <>
      <Header />
      <main className="page stack">
        {error && <p className="say bad" role="alert">{error} {error.includes("profile") && <Link href="/start/">Set it up</Link>}</p>}
        {!v && busy && <p role="status">Looking through what is open...</p>}

        {doing.map(m => <article key={m.opp.id} className="panel pad on stack">
          <div className="line apart start turn"><div className="grow"><small>{OPP_KIND_LABEL[m.opp.kind]}, you are doing this</small><h2>{m.opp.name}</h2>{m.opp.deadline && <p>Closes {m.opp.deadline}. Check the date on the official page.</p>}</div><a className="btn" href={m.opp.url} target="_blank" rel="noopener noreferrer">Official page</a></div>
          {m.starter ? <>
            <div><h3>An idea to start from</h3><p>{m.starter.idea}</p><p className="fine" style={{ marginTop: 6 }}>{m.starter.whyYou}</p></div>
            <div><h3>Your first week</h3>{m.starter.steps.map((s, i) => <label key={i} className="check"><input type="checkbox" checked={s.done} onChange={e => { const on = e.target.checked; setV(x => x && { ...x, mine: x.mine.map(y => (y.opp.id === m.opp.id && y.starter ? { ...y, starter: { ...y.starter, steps: y.starter.steps.map((z, k) => (k === i ? { ...z, done: on } : z)) } } : y)) }); void call(`tick-${i}`, { action: "tick", id: m.opp.id, step: i, done: on }); }} /><span style={s.done ? { textDecoration: "line-through" } : undefined}>{s.text}</span></label>)}</div>
            {m.starter.draft && <details className="well"><summary>{m.starter.draft.title}</summary><div style={{ marginTop: 12 }}><StarterDraft m={m} save={text => call("draft", { action: "draft", id: m.opp.id, text })} /></div></details>}
          </> : <p><button className="btn main" disabled={!!busy} onClick={() => call(`start-${m.opp.id}`, { action: "start", id: m.opp.id })}>{busy === `start-${m.opp.id}` ? "Making your plan..." : "Help me start"}</button></p>}
          <div className="line"><button className="btn small" disabled={!!busy} onClick={() => act(m.opp.id, "done")}>I finished it</button><button className="btn small plain" disabled={!!busy} onClick={() => act(m.opp.id, "none")}>Stop</button></div>
        </article>)}

        {v && <section className="stack">
          <div className="line apart"><div><h2>For you</h2><p className="fine" style={{ marginTop: 6 }}>Chosen from {v.total} by your field, stage, place and skills.{busy === "why" ? " Writing why each one suits you..." : ""}</p></div>
            <div className="chips">{(["all", ...kinds] as const).map(k => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "all" ? "All" : OPP_KIND_LABEL[k]}</button>)}</div></div>
          <div className="two" style={{ alignItems: "start" }}>{shown.slice(0, more ? 60 : 8).map(o => <article key={o.id} className="panel stack tight">
            <div className="line start" style={{ gap: 14 }}><Hold paint={PAINT[o.kind]} shape={shapeOf(o.id)} w={52} h={42} /><div className="grow"><small>{OPP_KIND_LABEL[o.kind]}, {o.org}</small><h3>{o.name}</h3></div></div>
            <p>{o.why ?? o.proof}</p>
            <div className="tags">{o.fit.reasons.map(r => <span key={r} className="tag">{r}</span>)}{o.effort && <span className="tag">{o.effort}</span>}</div>
            <details><summary>What it is, and how people start</summary><div className="stack tight" style={{ marginTop: 10 }}><p><b>Who can enter:</b> {o.who}</p><p><b>You get:</b> {o.reward}</p><p><b>To show for it:</b> {o.proof}</p>{o.first_steps.length > 0 && <ul className="dots">{o.first_steps.map(s => <li key={s}>{s}</li>)}</ul>}{o.from !== "catalogue" && <p className="fine">From a live list ({o.from}). Check the details on the official page.</p>}</div></details>
            <div className="line"><button className="btn small main" disabled={!!busy && busy !== "why"} onClick={() => call(`start-${o.id}`, { action: "start", id: o.id }).then(d => { if (d) window.scrollTo({ top: 0 }); })}>{busy === `start-${o.id}` ? "Making your plan..." : "Help me start"}</button><a className="btn small" href={o.url} target="_blank" rel="noopener noreferrer">Official page</a><button className="btn small" disabled={!!busy && busy !== "why"} onClick={() => act(o.id, "saved")}>Save</button><button className="btn small plain" disabled={!!busy && busy !== "why"} onClick={() => act(o.id, "hidden")}>Not for me</button></div>
          </article>)}</div>
          {!more && shown.length > 8 && <p><button className="btn" onClick={() => setMore(true)}>Show {shown.length - 8} more</button></p>}
        </section>}

        {saved.length > 0 && <section className="panel pad"><h2>Saved for later</h2><ul className="rows" style={{ marginTop: 16 }}>{saved.map(m => <li key={m.opp.id}><div className="grow"><a href={m.opp.url} target="_blank" rel="noopener noreferrer"><b>{m.opp.name}</b></a><br /><small>{m.opp.deadline ? `Closes ${m.opp.deadline}` : m.opp.months ? `Usually ${m.opp.months}` : ""}</small></div><button className="btn small" disabled={!!busy} onClick={() => call(`start-${m.opp.id}`, { action: "start", id: m.opp.id })}>Help me start</button><button className="btn small plain" disabled={!!busy} onClick={() => act(m.opp.id, "none")}>Remove</button></li>)}</ul></section>}
        {done.length > 0 && <section className="panel pad"><h2>Finished</h2><ul className="rows" style={{ marginTop: 16 }}>{done.map(m => <Finished key={m.opp.id} m={m} save={result => act(m.opp.id, "done", { result })} />)}</ul></section>}
      </main>
      <Footer />
    </>
  );
}

function Finished({ m, save }: { m: Mine; save: (r: string) => void }) {
  const [text, setText] = useState(m.result ?? "");
  return <li><div className="grow stack tight"><b>{m.opp.name}</b><label className="field"><span>How did it go? <small>One line, as you would put it on your resume. For example: {m.opp.proof}</small></span><input value={text} onChange={e => setText(e.target.value)} /></label>
    <div className="line"><button className="btn small main" disabled={!text.trim() || text === m.result} onClick={() => save(text)}>Save</button>{m.result && <Link className="btn small" href="/profile/edit/?tab=Projects">Add it to your profile</Link>}</div></div></li>;
}

function StarterDraft({ m, save }: { m: Mine; save: (t: string) => void }) {
  const [text, setText] = useState(m.starter!.draft!.text);
  const [older, setOlder] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const put = (t: string) => { setText(t); save(t); };
  return <div className="stack tight">
    <textarea rows={Math.min(18, 4 + Math.ceil(text.length / 60))} value={text} onChange={e => setText(e.target.value)} onBlur={() => { if (text !== m.starter!.draft!.text) save(text); }} aria-label="The draft" />
    {m.starter!.toCheck.map(x => <p key={x} className="is-bad">{x}</p>)}
    <EditBox change={async instruction => { const r = await changeDraft({ kind: "document", text, instruction, about: `${m.opp.name}, ${m.opp.org}. ${m.opp.who}` }); setOlder(o => [...o, text]); put(r.text); return r.note ? `Changed, but one part was left out: ${r.note}` : r.toCheck.length ? `Changed. Check: ${r.toCheck.join("; ")}` : undefined; }} undo={older.length ? () => { put(older[older.length - 1]); setOlder(older.slice(0, -1)); } : undefined} ideas={["Make it shorter", "Less formal", "More about what I built"]} />
    <p className="fine">A first draft. Check whether the rules allow AI help.</p>
    <p><button className="btn small" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy"}</button></p>
  </div>;
}
