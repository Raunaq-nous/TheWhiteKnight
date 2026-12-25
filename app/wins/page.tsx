"use client";
import { useEffect, useState } from "react";
import { Header, Footer, Hold, Thing, shapeOf, Say } from "../components";
import { KINDS, kindOf, type Kind } from "../../lib/scenes";
import { addWin, getWins, removeWin, winToProfile, type Win } from "../../lib/wins-store";

const day = (at: string) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

export default function WinsPage() {
  const [wins, setWins] = useState<Win[]>([]);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind | "">("");
  const [note, setNote] = useState("");

  useEffect(() => {
    const read = () => setWins(getWins());
    read();
    window.addEventListener("careeros-wins-change", read);
    return () => window.removeEventListener("careeros-wins-change", read);
  }, []);

  const copy = () => navigator.clipboard.writeText(wins.map(w => `- ${w.text} (${day(w.at)})`).join("\n")).then(() => setNote("Copied. Paste it into your review.")).catch(() => setNote("Your browser did not allow copying."));

  return (
    <>
      <Header />
      <main className="page slim stack">
        <form className="panel pad stack tight" onSubmit={e => { e.preventDefault(); if (text.trim()) { addWin(text, kind || undefined); setText(""); setKind(""); setNote(""); } }}>
          <label className="field"><span>What did you do, and what changed?</span><textarea rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="Moved the night shift start by 30 minutes. Late trucks fell from 9 to 3 a week." /></label>
          <label className="field"><span>What kind of moment was it? <small>(it counts towards your range)</small></span><select value={kind} onChange={e => setKind(e.target.value as Kind | "")}><option value="">Just a good week</option>{KINDS.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
          <div className="line"><button className="btn main" disabled={!text.trim()}>Keep it</button><small>A number makes it worth twice as much.</small></div>
        </form>
        {note && <p className="say good" role="status">{note}</p>}
        {wins.length > 0 ? (
          <section className="panel pad stack">
            <div className="line apart"><h2>{wins.length} {wins.length === 1 ? "win" : "wins"} so far</h2><button className="btn" onClick={copy}>Copy for a review</button></div>
            <ul className="rows">{wins.map(w => (
              <li key={w.id}>
                <Hold paint="orange" shape={shapeOf(w.id)} w={44} h={36} />
                <div className="grow stack tight"><p>{w.text}<br /><small>{day(w.at)}{w.kind && `, ${kindOf(w.kind).name.toLowerCase()}`}</small></p>
                  <div className="line">
                    {w.inProfile ? <span className="tag is-good">In your profile</span> : <button className="btn small" onClick={() => setNote(winToProfile(w.id) ? "Added to your current role. Your next drafts can use it." : "Add a role to your profile first.")}>Add to my profile</button>}
                    <button className="btn small plain" onClick={() => { if (confirm("Delete this win?")) removeWin(w.id); }}>Delete</button>
                  </div>
                </div>
              </li>
            ))}</ul>
          </section>
        ) : (
          <div className="wallpaper empty"><Thing name="clip" /><div className="stack tight"><h2><Say climb="Clip in as you go" chess="Write down every move" /></h2><p><Say climb="A climber clips the rope every few metres, so a fall is never far." chess="Chess players write down each move, so they can learn from the game later." /> Write one line each week and you will never face an empty review form.</p></div></div>
        )}
      </main>
      <Footer />
    </>
  );
}
