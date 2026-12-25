"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Header, Footer, Hold, shapeOf, Thing } from "../components";
import { MessageBox } from "../message-box";
import { HELP_LABEL, type HelpKind, type HelpMine, type Suggestion } from "../../lib/open-help";

type View = { run: { finishedAt: string | null; stage: string; error?: string; read: number; alive: number; errors: string[]; searched: string[] } | null; running: boolean; items: Suggestion[]; mine: HelpMine[] };
const PAINT: Record<HelpKind, string> = { code: "mint", data: "blue", research: "blue", design: "pink", writing: "yellow", translation: "yellow", testing: "mint", teaching: "orange", strategy: "orange", legal: "chalk" };

export default function HelpPage() {
  const [v, setV] = useState<View | null>(null);
  const [kind, setKind] = useState<HelpKind | "all">("all");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const call = useCallback(async (what: string, body?: object) => {
    setBusy(what); setError("");
    try {
      const r = await fetch("/api/help", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined), d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "That did not work");
      setV(d); return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(""); }
  }, []);
  useEffect(() => { void call("load"); }, [call]);
  useEffect(() => { if (!v?.running) return; const t = setInterval(() => void fetch("/api/help").then(r => (r.ok ? r.json() : null)).then(d => d && setV(d)).catch(() => {}), 4000); return () => clearInterval(t); }, [v?.running]);

  const items = v?.items ?? [], kinds = [...new Set(items.map(i => i.match.help))], shown = items.filter(i => kind === "all" || i.match.help === kind);
  const write = (id: string) => call(`write-${id}`, { action: "write", id }).then(ok => { if (ok) window.scrollTo({ top: 0, behavior: "smooth" }); });

  return (
    <>
      <Header />
      <main className="page stack">
        {error && <p className="say bad" role="alert">{error} {/profile/.test(error) && <Link href="/profile/edit/">Edit your profile</Link>}</p>}

        {v?.mine.filter(m => m.message).map(m => <Writing key={m.project.id} m={m} busy={busy} call={call} />)}

        <section className="panel pad line apart">
          <div className="grow">
            {v?.running ? <><h3>Looking...</h3><p role="status">{v.run?.stage}. It takes one to three minutes; you can leave this page.</p></>
              : !v?.run ? <><h3>Find projects that could use what you know</h3><p>It reads research papers, software directories and open projects, checks which are alive and take work from outside, then matches them to your own experience.</p></>
              : v.run.error ? <p>{v.run.error}</p>
              : <p>{v.run.read} projects read, {v.run.alive} alive and open, {items.length} matched to your work.<br /><small>Looked {new Date(v.run.finishedAt!).toLocaleDateString()} for {v.run.searched.slice(0, 6).join(", ")}.{v.run.errors.length > 0 && ` Could not read: ${v.run.errors.map(e => e.split(":")[0]).join(", ")}.`}</small></p>}
          </div>
          <button className="btn main" disabled={!!busy || !v || v.running} onClick={() => call("look", { action: "look" })}>{v?.running ? "Looking..." : v?.run ? "Look again" : "Find projects"}</button>
        </section>

        {items.length > 0 && <section className="stack">
          <div className="line apart"><h2>Where you could help</h2>{kinds.length > 1 && <div className="chips">{(["all", ...kinds] as const).map(k => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{k === "all" ? "All" : HELP_LABEL[k]}</button>)}</div>}</div>
          <div className="two" style={{ alignItems: "start" }}>{shown.map(p => <article key={p.id} className="panel stack tight">
            <div className="line start" style={{ gap: 14 }}><Hold paint={PAINT[p.match.help]} shape={shapeOf(p.id)} w={52} h={42} /><div className="grow"><small>{HELP_LABEL[p.match.help]}</small><h3>{p.name}</h3></div></div>
            <Who p={p} />
            <p>{p.match.how}</p>
            <Asked p={p} />
            <p className="fine">Because you wrote: &ldquo;{p.match.yours}&rdquo;</p>
            <div className="tags">{p.reasons.map(r => <span key={r} className="tag">{r}</span>)}</div>
            <details><summary>What it is, and a first step</summary><div className="stack tight" style={{ marginTop: 10 }}><p>{p.about}</p><p><b>Do this first:</b> {p.match.first}</p><p className="fine">Found in {p.foundIn}. {p.sourceUrl !== p.url && <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer">See it there</a>}</p></div></details>
            <div className="line"><button className="btn small main" disabled={!!busy} onClick={() => write(p.id)}>{busy === `write-${p.id}` ? "Writing..." : p.person ? "Write to them" : "Write an offer"}</button><a className="btn small" href={p.url} target="_blank" rel="noopener noreferrer">The project</a><button className="btn small" disabled={!!busy} onClick={() => call("save", { action: "state", id: p.id, state: "saved" })}>Save</button><button className="btn small plain" disabled={!!busy} onClick={() => call("hide", { action: "state", id: p.id, state: "hidden" })}>Not for me</button></div>
          </article>)}</div>
          <p className="fine">Software, data and science are covered best. Law, policy and strategy projects are rarely listed anywhere, so expect fewer.</p>
        </section>}
        {v?.run && !v.running && !v.run.error && !items.length && !v.mine.length && <div className="wallpaper empty"><Thing name="rope" /><div><h3>Nothing left on the list</h3><p>Look again in a week, or add more of your work to <Link href="/profile/edit/">your profile</Link>.</p></div></div>}

        {!!v?.mine.filter(m => !m.message).length && <section className="panel pad"><h2>Saved</h2><ul className="rows" style={{ marginTop: 16 }}>{v.mine.filter(m => !m.message).map(m => <li key={m.project.id}><div className="grow"><a href={m.project.url} target="_blank" rel="noopener noreferrer"><b>{m.project.name}</b></a><br /><small>{m.project.person ? `${m.project.person.name}${m.project.person.at ? `, ${m.project.person.at}` : ""}` : HELP_LABEL[m.project.match.help]}</small></div><button className="btn small" disabled={!!busy} onClick={() => write(m.project.id)}>{busy === `write-${m.project.id}` ? "Writing..." : "Write"}</button><button className="btn small plain" disabled={!!busy} onClick={() => call("none", { action: "state", id: m.project.id, state: "none" })}>Remove</button></li>)}</ul></section>}
      </main>
      <Footer />
    </>
  );
}

const Who = ({ p }: { p: Suggestion }) => p.person ? <p><b>{p.person.name}</b>{p.person.at ? `, ${p.person.at}` : ""}<br /><small>{p.person.role}{p.person.orcid && <>. <a href={`https://orcid.org/${p.person.orcid}`} target="_blank" rel="noopener noreferrer">Their research record</a></>}</small></p> : <p className="fine">Run by its maintainers. Write on the project&apos;s page.</p>;
function Asked({ p }: { p: Suggestion }) {
  const n = p.needs.find(x => x.id === p.match.needId);
  return n ? <p className="say">They asked: <a href={n.url} target="_blank" rel="noopener noreferrer">{n.text}</a>{n.date && <small>, {n.date}</small>}</p> : <p className="fine">They have not asked for this. It is our reading of the project: ask whether it would be welcome.</p>;
}

function Writing({ m, busy, call }: { m: HelpMine; busy: string; call: (w: string, b: object) => Promise<boolean> }) {
  const p = m.project, need = p.needs.find(n => n.id === p.match.needId), mail = !!p.person?.at;
  const [to, setTo] = useState<string | undefined>();
  const [looked, setLooked] = useState(false);
  useEffect(() => { if (mail) void fetch("/api/help", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "address", id: p.id }) }).then(r => (r.ok ? r.json() : null)).then(d => { if (d?.address) setTo(d.address); setLooked(true); }).catch(() => setLooked(true)); }, [mail, p.id]);
  const person = p.person?.name, search = person ? `https://www.google.com/search?${new URLSearchParams({ q: `${person} ${p.person?.at?.split(",")[0] ?? ""} contact` })}` : "";
  return <article className="panel pad on stack">
    <div className="line apart start turn"><div className="grow"><small>{m.state === "helping" ? "You are helping here" : "Your offer to help"}</small><h2>{p.name}</h2><Who p={p} /></div><a className="btn" href={p.url} target="_blank" rel="noopener noreferrer">The project</a></div>
    <Asked p={p} />
    <p><b>Do this first:</b> {p.match.first}{p.guide && <> Read <a href={p.guide.url} target="_blank" rel="noopener noreferrer">their guide for newcomers</a>.</>}{p.guide?.ai === "refuses" && <b className="is-bad"> It seems to refuse AI-written work. Write the message and the work yourself.</b>}{p.guide?.ai === "asks" && " It has rules about using AI: read them."}</p>
    <MessageBox kind="help" channel={mail ? "email" : "page"} page={{ url: need?.url ?? p.url, label: need ? "Copy and open their request" : "Copy and open the project" }} draft={m.message!.draft} toCheck={m.message!.toCheck} to={to} name={person} about={`Project: ${p.name}. ${p.about}`} onChange={text => void call("message", { action: "message", id: p.id, text })} onSent={() => void call("helping", { action: "state", id: p.id, state: "helping" })} />
    {mail && looked && !to && <p className="fine">Their address is not on the project&apos;s page. <a href={search} target="_blank" rel="noopener noreferrer">Find their university page</a>{p.person?.orcid && <> or <a href={`https://orcid.org/${p.person.orcid}`} target="_blank" rel="noopener noreferrer">their research record</a></>}, then type it in To.</p>}
    <div className="line"><button className="btn small" disabled={!!busy} onClick={() => call(`write-${p.id}`, { action: "write", id: p.id })}>{busy === `write-${p.id}` ? "Writing..." : "Write it again"}</button><button className="btn small plain" disabled={!!busy} onClick={() => call("none", { action: "state", id: p.id, state: "none" })}>Take it off</button></div>
  </article>;
}
