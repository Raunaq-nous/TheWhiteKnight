"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Hold, Logo, Piece, Say, SellerLinks, ThemeToggle, Thing, type PieceName } from "../components";
import { Then, Ways } from "../moment";
import { FULL, LINE, NAME } from "../../lib/brand";
import { useLook } from "../use-look";
import { Range } from "../range";
import { KINDS, SCENES } from "../../lib/scenes";
import { WaitForm } from "../wait-form";
import { codeFrom, nameFrom } from "../../lib/invite";

/* The page an invited person sees first. Everything on it can be tried. The people and numbers in the examples are made up, and the page says so. */

const WANTS = [
  { want: "A new job", steps: [["Bring in one posting you like", "It gives you a mark out of 10, and the reasons for and against."], ["Get a resume for that posting", "Built from your own facts. You change what you do not like."], ["Write to one person there", "It finds who might be hiring and drafts the note. You send it."]] },
  { want: "A raise", steps: [["Write down three things that went well", "One line each, with the number if you have it."], ["See what the same work asks for elsewhere", "Bring in two postings like your job and compare."], ["Practise asking", "Play the talk before you have it, then keep what you learned."]] },
  { want: "A new field", steps: [["Put in what you have done so far", "The old field counts. It shows which parts carry over."], ["Save five jobs in the new field", "Together they show which skills you are missing."], ["Start on the biggest gap", "A chapter written for a person who knows your old field."]] },
  { want: "To get better where I am", steps: [["Say where you want to be in a year", "It stays at the top of your page, every day."], ["Read one page, answer three questions", "It asks again just before you would forget."], ["Keep one win a week", "In a year that is fifty lines for your review."]] },
];

const FACTS = [
  { fact: "I moved the night shift start by 30 minutes. Late trucks fell from 9 to 3 a week.", resume: "Cut late trucks from 9 to 3 a week by moving the night shift start 30 minutes.", talk: "Tell me about a problem you fixed. “Trucks were late nine times a week. I asked the drivers why.”", review: "Fewer late trucks: 9 a week in March, 3 a week in June." },
  { fact: "I taught six new people the returns desk in two weeks.", resume: "Trained six new hires on the returns desk in two weeks.", talk: "How do you lead? “I had six new people and two weeks. Here is what I did on day one.”", review: "Six new people working on their own after two weeks." },
];

const WORLDS = [
  { world: "a bakery", line: "Change the recipe in one shop and keep the old one in another. The shop you left alone is your ", key: "control" },
  { world: "a hospital", line: "Try the new sign-in on one ward and keep the old one on the next. The ward you left alone is your ", key: "control" },
  { world: "a football club", line: "Give one squad the new warm-up and leave the other as it was. The squad you left alone is your ", key: "control" },
];

const JOBS = [
  { job: "Operations Manager", at: "Lantern Foods", fit: 9.1, paint: "pink", shape: 1, why: "You have run a team of this size, in the same kind of place." },
  { job: "Product Manager", at: "Fernway", fit: 7.4, paint: "yellow", shape: 5, why: "You wrote the brief for a tool people use. They also want SQL, which you have not shown yet." },
  { job: "Head of Strategy", at: "Quillon", fit: 4.8, paint: "blue", shape: 7, why: "They ask for ten years in consulting. Spend the evening on another one." },
];

const QUESTIONS = [
  ["Is this only for finding a job?", "No. The jobs part is one of six. You can practise moments, use the learning book, keep your wins and look after your people without ever applying for anything."],
  ["Who can see what I put in?", "Everything is in your own account on this app's server. Nobody else who uses the app can see it there, and that includes the person who invited you: they only see that you joined, when you last signed in and what your AI use cost. Whoever runs the server does look after the machine it is stored on. You can take a copy or delete it all in Settings."],
  ["Where does the writing come from?", "From an AI model. When you ask for a draft, a score or a chapter, the text it needs is sent to that model and the answer comes back to you."],
  ["Does it make things up?", "The moments you practise are invented, and they say so. Drafts are written from your facts only, and you read each one before it goes anywhere. Models still make mistakes, so read it. In the book, a line says whether its source was checked word for word or not."],
  ["What if I change computers?", "Sign in on the new one. Your jobs, book, wins and profile are in your account, so your phone and computer show the same things. The day or night setting and the look are chosen on each device."],
  ["Does it cost anything?", "Finding jobs and keeping your own notes is free. Scores, resumes and drafts use an AI that costs money, so they are part of a paid plan. You pay for 30 days at a time and nothing renews by itself. See Plans at the foot of this page."],
];

const SCENE = SCENES[0];
const INK = (days: number) => (1 + (19 / 81) * (days / 6)) ** -0.5;

const LINEUP: PieceName[] = ["bishop", "knight", "pawn", "queen", "rook"];
const EXAMPLE = KINDS.map((k, i) => ({ ...k, lived: [1, 0, 1, 0, 0, 1, 0, 0][i], played: [0, 1, 0, 0, 0, 0, 1, 0][i] }));

function Welcome() {
  const q = useSearchParams();
  const code = codeFrom(q.get("invite")), name = nameFrom(q.get("for")), from = nameFrom(q.get("from"));
  const [way, setWay] = useState(-1);
  const [want, setWant] = useState(0);
  const [fact, setFact] = useState(0);
  const [world, setWorld] = useState(0);
  const [days, setDays] = useState(0);
  const [told, setTold] = useState(false);
  const [job, setJob] = useState(1);
  const [sent, setSent] = useState<"" | "yes" | "no">("");
  const come = `/register/?${new URLSearchParams({ ...(code && { invite: code }), ...(name && { for: name }) })}`;
  const know = INK(days), fading = know < 0.9;
  const enter = <Link className="btn main key big" href={come}>{code ? "Accept the invite" : "I have an invite code"}</Link>;

  const chess = useLook() === "chess";
  const ticket = (
      <div className="ticket">
        <div><small>{code ? "An invitation" : "By invitation"}</small><h2>{name ? `For ${name}` : code ? "For you" : "Ask for a place"}</h2>
          <p>{from ? `${from} thinks you should have this.` : code ? "Someone thinks you should have this." : "We let people in a few at a time. Leave your address and we will send you an invite."}{code ? " It works once, for one person." : ""}</p></div>
        {code && <b className="code" aria-label={`Invite code ${code}`}>{code}</b>}
        {code ? enter : <><WaitForm /><p className="fine"><Link href={come}>I have an invite code</Link></p></>}
      </div>
  );
  return (
    <div className="hi">
      <header className="bar">
        <span className="brand"><Logo /></span><span style={{ marginRight: "auto" }} />
        <ThemeToggle /><Link className="btn" href="/login/">Sign in</Link>
      </header>

      <main>
        <section className="hi-top">
          {chess ? <>
            <div className="line-up" aria-hidden="true">{LINEUP.map(p => <Piece key={p} name={p} />)}</div>
            <div className="hi-say">
              <div><h1>{LINE.chess}</h1><p>{name ? `${name}, this is a` : "A"} place to practise hard moments before they are real, learn what you are missing, and find work that is worth it.</p></div>
              {ticket}
            </div>
          </> : (
            <div>
              <h1>{LINE.climb}</h1>
              <p>It is what you have faced, and what you still know because of it. {name ? `${name}, practise` : "Practise"} the hard moments, learn what is missing, and play the long game.</p>
              {ticket}
            </div>
          )}
        </section>

        <section className="hi-row wide">
          <div className="say-it"><h2>Try one now</h2><p>Choose, then see this week and three years on. Meeting a moment here first means it is not the first time when it is real.</p></div>
          <div className="moment">
            <h2>{SCENE.title}</h2><p className="story">{SCENE.story}</p>
            {way < 0 ? <><h3>{SCENE.ask}</h3><Ways scene={SCENE} onPick={setWay} /></> : <><p className="chose">{SCENE.ways[way].do}</p><Then way={SCENE.ways[way]} /><div className="line"><button className="btn" onClick={() => setWay(-1)}>Try it another way</button><small>One way it could go. Practice, not a prediction.</small></div></>}
          </div>
        </section>

        {chess ? <section className="hi-long">
          <div className="hi-long-in"><h2>Experience should not be measured in years</h2><p>Ten years of the same week is one week of experience. What counts is how many kinds of moment you have met. A pawn that crosses eight squares becomes a queen. Here is an example.</p></div>
          <Range map={EXAMPLE} label="An example. Of eight kinds of moment, three are lived, two are practised and three are still ahead." />
        </section> : <section className="hi-row">
          <div className="say-it"><h2>Count what you met, not how long you sat</h2><p>Ten years of the same week is one week of experience. Your range shows the kinds of moment you have lived, the ones you have practised, and the ones still ahead.</p></div>
          <div className="try"><div className="range four" role="img" aria-label="An example. Of eight kinds of moment, three are lived, two are practised and three are still ahead.">{KINDS.map((k, i) => <span key={k.id} className={["", "tried", "", "never", "never", "", "tried", "never"][i]}><Hold paint={k.paint} shape={k.shape} />{k.name}</span>)}</div></div>
        </section>}

        <section className="hi-row wide">
          <h2>What do you want next?</h2>
          <div className="chips big" role="group" aria-label="What do you want next?">{WANTS.map((w, i) => <button key={w.want} className="chip" aria-pressed={i === want} onClick={() => setWant(i)}>{w.want}</button>)}</div>
          <ol className="week" aria-live="polite">{WANTS[want].steps.map(([a, b], i) => (
            <li key={a}><Hold paint={["yellow", "orange", "mint"][i]} shape={[2, 5, 1][i]} w={92} h={74} piece={(["pawn", "knight", "rook"] as const)[i]} /><small>{["This evening", "This week", "By Sunday"][i]}</small><h3>{a}</h3><p>{b}</p></li>
          ))}</ol>
        </section>

        <section className="hi-row">
          <div className="say-it"><h2>Say it once. Use it everywhere.</h2><p>Write down what you did, in your own words. It becomes the line on your resume, the story in the interview and the case for your raise. If you did not say it, it does not appear.</p>
            <div className="chips">{FACTS.map((f, i) => <button key={i} className="chip" aria-pressed={i === fact} onClick={() => setFact(i)}>{["The night shift", "The returns desk"][i]}</button>)}</div></div>
          <div className="try stack tight">
            <div className="fact"><small>What you wrote</small><p>{FACTS[fact].fact}</p></div>
            {([["On your resume", FACTS[fact].resume], ["In the interview", FACTS[fact].talk], ["In your review", FACTS[fact].review]]).map(([a, b]) => <div className="well" key={a}><small>{a}</small><p>{b}</p></div>)}
          </div>
        </section>

        <section className="hi-row flip">
          <div className="say-it"><h2>A book that knows what you will forget</h2><p>Your saved jobs show which skill to build. The book teaches it with examples from your own work. As days pass, each line fades on the page, and just before it is gone, it asks you.</p>
            <div className="chips">{WORLDS.map((w, i) => <button key={w.world} className="chip" aria-pressed={i === world} onClick={() => setWorld(i)}>I work in {w.world}</button>)}</div></div>
          <div className="try">
            <div className="ink big" style={{ "--know": `${Math.round(Math.max(0, Math.min(1, (know - 0.62) / 0.33)) * 100)}%` } as React.CSSProperties}>
              <p>{WORLDS[world].line}{fading && !told ? <button className="gap" onClick={() => setTold(true)}>what is it called?</button> : <b>{WORLDS[world].key}</b>}.</p>
            </div>
            <label className="how">{days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days later`}
              <input type="range" min="0" max="30" value={days} onChange={e => { setDays(+e.target.value); setTold(false); }} aria-valuetext={`${days} days later, you know it ${Math.round(know * 100)} times out of 100`} />
              <span className="fine">{fading ? (told ? "Right. Now it can wait two weeks before it asks again." : "It is fading. Time to ask you.") : "Move this and watch the line."}</span>
            </label>
          </div>
        </section>

        <section className="hi-row">
          <div className="say-it"><h2>Fewer applications. Better ones.</h2><p><Say climb="Every job becomes a hold on your wall." chess="Every job becomes a piece on your board." /> The bigger it is, the better you fit. You see why before you spend an evening on it.</p></div>
          <div className="try">
            <div className="holds">{JOBS.map((j, i) => (
              <button key={j.job} aria-pressed={i === job} onClick={() => setJob(i)}><Hold paint={j.paint} shape={j.shape} w={Math.round(j.fit * 15)} h={Math.round(j.fit * 12)} piece={(["queen", "knight", "pawn"] as const)[i]} /><span>{j.at}</span></button>
            ))}</div>
            <div className="well" aria-live="polite"><div className="line apart"><h3>{JOBS[job].job}</h3><h3>{JOBS[job].fit.toFixed(1)}</h3></div><p style={{ marginTop: 6 }}>{JOBS[job].why}</p></div>
          </div>
        </section>

        <section className="hi-row flip">
          <div className="say-it"><h2>Nothing leaves without your yes</h2><p>It can find a person, write the note and remind you to follow up. It never sends or applies by itself. You press the button, every time.</p></div>
          <div className="try stack tight">
            <small>A draft, waiting for you</small>
            <p className="draft">Hi Priya, I spent six years fixing late trucks and wrong orders. Your posting describes both. Could we talk for 20 minutes next week?</p>
            {sent ? <p role="status"><b>{sent === "yes" ? "Only now would it go." : "Then it goes nowhere."}</b> <button className="btn plain small" onClick={() => setSent("")}>Again</button></p>
              : <div className="line"><button className="btn main" onClick={() => setSent("yes")}>Yes, send it</button><button className="btn" onClick={() => setSent("no")}>No</button></div>}
          </div>
        </section>

        <p className="hi-note fine">The people, companies and numbers in these examples are made up.</p>

        <section className="hi-row wide">
          <h2>Your first evening</h2>
          <ol className="week four">
            {[["shoes", "Accept the invite", "An email address and a password."], ["chalkbag", "Answer six short questions", "Or load a photo of your resume and let it read."], ["sign", "Play one moment", "Pick the kind you have been avoiding."], ["guide", "Read your first page", "On one skill you want, told through your own work."]].map(([t, a, b]) => <li key={a}><Thing name={t} /><h3>{a}</h3><p>{b}</p></li>)}
          </ol>
        </section>

        <section className="hi-row">
          <div className="say-it"><h2>Fair questions</h2></div>
          <div className="faq">{QUESTIONS.map(([a, b]) => <details key={a}><summary>{a}</summary><p>{b}</p></details>)}</div>
        </section>

        <section className="hi-end">
          {chess && <Piece name="pawn" />}
          <div><h2>{name ? `Your turn, ${name}` : "Your turn"}</h2><p>Keep at it and you have your wins written down, a book you still remember and people who know your name.</p>{code ? enter : <WaitForm />}</div>
        </section>
      </main>
      <footer className="foot fine">{chess && <p className="word" aria-hidden="true">{FULL.toLowerCase()}</p>}{NAME}, {FULL}. By invitation. <SellerLinks /></footer>
    </div>
  );
}

export default function WelcomePage() {
  return <Suspense fallback={<main className="page">Loading...</main>}><Welcome /></Suspense>;
}
