"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Header, Footer, Hold } from "../components";
import { Range } from "../range";
import { useLook } from "../use-look";
import { Then, Ways } from "../moment";
import { getProfile } from "../../lib/profile";
import { getModelSettings } from "../../lib/model-settings";
import { getGoal } from "../../lib/wins-store";
import { SCENES, kindOf, type Kind, type Scene, type Way } from "../../lib/scenes";
import { addOwnScene, addPlay, getOwnScenes, getPlays, hasLesson, keepLesson, range, removeOwnScene, type Play } from "../../lib/play-store";

const provider = () => { const s = getModelSettings(); return s.provider !== "together" ? { provider: s.provider, model: s.model, apiKey: s.apiKey } : undefined; };

function PlayIt() {
  const wanted = useSearchParams().get("kind");
  const chess = useLook() === "chess";
  const [own, setOwn] = useState<Scene[]>([]);
  const [plays, setPlays] = useState<Play[]>([]);
  const [map, setMap] = useState<ReturnType<typeof range>>([]);
  const [id, setId] = useState("");
  const [way, setWay] = useState<Way | null>(null);
  const [seen, setSeen] = useState<number[]>([]);
  const [mine, setMine] = useState("");
  const [coming, setComing] = useState("");
  const [busy, setBusy] = useState<"" | "answer" | "scene">("");
  const [error, setError] = useState("");
  const [kept, setKept] = useState(false);

  const read = useCallback(() => { setOwn(getOwnScenes()); setPlays(getPlays()); setMap(range()); }, []);
  const open = useCallback((s: Scene) => { setId(s.id); setWay(null); setSeen([]); setMine(""); setError(""); setKept(hasLesson(s)); }, []);

  useEffect(() => {
    read();
    const done = new Set(getPlays().map(p => p.scene)), all = [...getOwnScenes(), ...SCENES];
    const of = all.filter(s => s.kind === wanted);
    open(of.find(s => !done.has(s.id)) ?? of[0] ?? all.find(s => !done.has(s.id)) ?? all[0]);
    window.addEventListener("careeros-play-change", read);
    return () => window.removeEventListener("careeros-play-change", read);
  }, [wanted, read, open]);

  const all = useMemo(() => [...own, ...SCENES], [own]);
  const scene = all.find(s => s.id === id);
  const kind = scene && kindOf(scene.kind);
  const show = () => document.getElementById("moment")?.scrollIntoView({ block: "start" });

  const take = (w: Way, i?: number) => {
    if (!scene) return;
    // The first choice is the one that counts. Looking at the other ways is free.
    if (!way && !seen.length) addPlay({ scene: scene.id, title: scene.title, kind: scene.kind, chose: w.do });
    if (i !== undefined) setSeen([...new Set([...seen, i])]);
    setWay(w);
  };

  const call = async (body: object) => {
    const profile = getProfile();
    if (!profile) throw new Error("Set up your profile first.");
    const res = await fetch("/api/play", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile, goal: getGoal(), providerSettings: provider(), ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "That did not work. Please try again.");
    return data;
  };
  const say = async () => {
    if (!scene || !mine.trim()) return;
    setBusy("answer"); setError("");
    try { take((await call({ scene: { title: scene.title, story: scene.story }, answer: mine })).way); } catch (e: any) { setError(e.message); } finally { setBusy(""); }
  };
  const make = async () => {
    setBusy("scene"); setError("");
    try {
      const s: Scene = { ...(await call({ moment: coming })).scene, id: `own${Date.now()}`, mine: true };
      addOwnScene(s); open(s); setComing(""); show();
    } catch (e: any) { setError(e.message); } finally { setBusy(""); }
  };
  const next = () => {
    const done = new Set(plays.map(p => p.scene));
    open(all.find(s => !done.has(s.id) && s.id !== id) ?? all[(all.findIndex(s => s.id === id) + 1) % all.length]);
    show();
  };

  if (!scene || !kind) return <main className="page">Loading...</main>;
  const met = map.filter(k => k.lived || k.played).length;

  return (
    <main className="page stack wide">
      <section className="moment" id="moment">
        <div className="line"><Hold paint={kind.paint} shape={kind.shape} w={40} h={32} /><small>{kind.name}{scene.mine && ", from your own week"}</small></div>
        <h2>{scene.title}</h2>
        <p className="story">{scene.story}</p>
        {error && <p className="say bad" role="alert">{error}</p>}
        {!way ? (
          <>
            <h3>{scene.ask}</h3>
            <Ways scene={scene} tried={seen} onPick={i => take(scene.ways[i], i)} />
            <form className="line" onSubmit={e => { e.preventDefault(); say(); }}>
              <input className="grow" value={mine} onChange={e => setMine(e.target.value)} maxLength={400} aria-label="I would do something else" placeholder="I would do something else..." />
              <button className="btn" disabled={!mine.trim() || !!busy}>{busy === "answer" ? "Playing it out..." : "Play it out"}</button>
            </form>
          </>
        ) : (
          <>
            <p className="chose">{way.do}</p>
            <Then way={way} />
            <div className="well line apart"><p className="grow"><small>What to keep</small><br />{scene.lesson.text}</p>
              {kept ? <span className="tag is-good">In your book</span> : <button className="btn small" onClick={() => { keepLesson(scene); setKept(true); }}>Keep it in my book</button>}</div>
            <div className="line"><button className="btn main" onClick={next}>Next moment</button><button className="btn" onClick={() => setWay(null)}>Try it another way</button></div>
          </>
        )}
        <p className="fine">One way it could go, made up to show what each choice costs. It is practice, not a prediction.</p>
      </section>

      <section className="stack">
        <div><h2>Your range: {met} of {map.length}</h2><p style={{ marginTop: 8, maxWidth: "44em" }}>Ten years of one kind of moment is one kind of experience. {chess ? "A pawn that crosses eight squares becomes a queen, and each square here is a kind of moment you have met. Bright ones you lived, pale ones you practised." : "This counts how many kinds you have met. Faint ones you have practised, full ones you have lived."} Lived ones come from <Link href="/wins/">your wins</Link>.</p></div>
        {chess ? <Range map={map} current={scene.kind} onPick={k => { open(all.find(s => s.kind === k)!); show(); }} /> : (
        <div className="range">
          {map.map(k => (
            <button key={k.id} className={k.lived ? "" : k.played ? "tried" : "never"} aria-pressed={k.id === scene.kind} onClick={() => { open(all.find(s => s.kind === k.id)!); show(); }}>
              <Hold paint={k.paint} shape={k.shape} />{k.name}<small>{k.lived ? `${k.lived} lived` : k.played ? `${k.played} practised` : "not yet"}</small>
            </button>
          ))}
        </div>
        )}
      </section>

      <section className="cols">
        <form className="panel pad stack tight" onSubmit={e => { e.preventDefault(); make(); }}>
          <label className="field"><h2>What is coming up for you?</h2><textarea rows={3} value={coming} maxLength={700} onChange={e => setComing(e.target.value)} placeholder="On Monday I have to tell a client the launch is three weeks late." /></label>
          <div className="line"><button className="btn main" disabled={!coming.trim() || !!busy}>{busy === "scene" ? "Writing it..." : "Let me practise it"}</button><small>Leave out names you would not want to share with the AI model.</small></div>
          {own.length > 0 && <ul className="rows" style={{ marginTop: 14 }}>{own.map(s => <li key={s.id} style={{ alignItems: "center" }}><button className="btn plain grow" style={{ justifyContent: "flex-start", textAlign: "left" }} onClick={() => { open(s); show(); }}>{s.title}</button><button className="btn small plain" aria-label={`Delete ${s.title}`} onClick={() => { if (confirm("Delete this moment?")) { removeOwnScene(s.id); if (s.id === id) open(SCENES[0]); } }}>Delete</button></li>)}</ul>}
        </form>
        <div className="panel pad stack tight"><h2>What you chose</h2>
          {plays.length ? <ul className="rows">{plays.slice(0, 5).map(p => <li key={p.at}><Hold paint={kindOf(p.kind).paint} shape={kindOf(p.kind).shape} w={36} h={30} /><span className="grow"><b>{p.title}</b><br /><small>{p.chose}</small></span></li>)}</ul> : <p>Nothing yet. Your first choice in each moment is kept here, so you can see your habits.</p>}
        </div>
      </section>
    </main>
  );
}

export default function PlayPage() {
  return <><Header /><Suspense fallback={<main className="page">Loading...</main>}><PlayIt /></Suspense><Footer /></>;
}
