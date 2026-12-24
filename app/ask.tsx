"use client";
import { useEffect, useState } from "react";
import { answer, type Card } from "../lib/learn-store";

/** One question at a time. You say it in your head, then look, then tell it the truth. */
export function AskMe({ cards, onDone }: { cards: Card[]; onDone?: () => void }) {
  const [round] = useState(cards);
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [knew, setKnew] = useState(0);
  const card = round[at];

  useEffect(() => { setShown(false); }, [at]);

  if (!card) return (
    <div className="askme stack tight" role="status">
      <h2>{knew === round.length ? "You knew them all" : `You knew ${knew} of ${round.length}`}</h2>
      <p>{knew === round.length ? "Each one can now wait longer before it is asked again." : "The ones you missed come back sooner. That is how they stick."}</p>
      {onDone && <p><button className="btn main" onClick={onDone}>Done</button></p>}
    </div>
  );

  const say = (ok: boolean) => { answer(card.id, ok); if (ok) setKnew(knew + 1); setAt(at + 1); };
  const [before, after] = [card.text.slice(0, card.text.indexOf(card.key)), card.text.slice(card.text.indexOf(card.key) + card.key.length)];

  return (
    <div className="askme stack">
      <small>{card.chapter.skill}, question {at + 1} of {round.length}</small>
      <h2>{card.ask}</h2>
      {shown ? (
        <>
          <p className="told" role="status">{before}<mark>{card.key}</mark>{after}</p>
          <div className="line"><button className="btn main" onClick={() => say(true)}>I knew it</button><button className="btn" onClick={() => say(false)}>Not yet</button></div>
        </>
      ) : (
        <div><p style={{ marginBottom: 16 }}>Say it in your head first.</p><button className="btn main" onClick={() => setShown(true)}>Show the answer</button></div>
      )}
    </div>
  );
}
