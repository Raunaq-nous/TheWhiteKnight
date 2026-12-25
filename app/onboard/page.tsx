"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Logo, Hold, LookPicker, type PieceName } from "../components";
import { saveProfile, blankProfile, readProfile, Profile, RoleType, ROLE_TYPES } from "../../lib/profile";

/** The setup is a climb too: six holds, from the floor to the top. x and y are places on the wall. */
const STEPS: { name: string; piece: PieceName; paint: string; shape: number; x: number; y: number }[] = [
  { name: "Role", piece: "pawn", paint: "chalk", shape: 1, x: 32, y: 88 },
  { name: "Identity", piece: "knight", paint: "yellow", shape: 5, x: 66, y: 74 },
  { name: "Targets", piece: "bishop", paint: "blue", shape: 3, x: 34, y: 59 },
  { name: "Narrative", piece: "rook", paint: "pink", shape: 7, x: 68, y: 44 },
  { name: "Compensation", piece: "queen", paint: "mint", shape: 6, x: 34, y: 29 },
  { name: "CV & Skills", piece: "king", paint: "orange", shape: 8, x: 64, y: 13 },
];

type RoleConfig = {
  skillCategories: { cat: string; placeholder: string }[];
  superpowerPlaceholder: string;
  exitStoryPlaceholder: string;
  targetRolePlaceholder: string;
  headlinePlaceholder: string;
};

const ROLE_CONFIGS: Record<RoleType, RoleConfig> = {
  "strategy-consulting": {
    skillCategories: [
      { cat: "Strategy", placeholder: "GTM, market entry, M&A, due diligence, OKRs" },
      { cat: "Frameworks", placeholder: "Porter's 5 Forces, MECE, hypothesis-driven analysis" },
      { cat: "Tools", placeholder: "Excel modeling, PowerPoint, SQL, Tableau" },
      { cat: "Industries", placeholder: "Fintech, SaaS, energy, consumer" },
    ],
    superpowerPlaceholder: "- Structure ambiguous problems from first principles\n- Build executive-ready decks under time pressure\n- Translate technical concepts for boardrooms",
    exitStoryPlaceholder: "Moving from project-based consulting to building inside a single company where I can own outcomes, not just recommendations.",
    targetRolePlaceholder: "Engagement Manager at MBB, Senior Strategy roles at top tech, Chief of Staff at scale-ups",
    headlinePlaceholder: "Strategy consultant with 7+ years across X, Y, Z",
  },
  "ai-tech": {
    skillCategories: [
      { cat: "AI / ML", placeholder: "LLMs, RAG, multi-agent, fine-tuning, evals" },
      { cat: "Programming", placeholder: "Python, TypeScript, Rust, Go" },
      { cat: "Frameworks", placeholder: "PyTorch, LangChain, vLLM, Anthropic SDK" },
      { cat: "Domain", placeholder: "Frontier models, applied research, agentic workflows" },
    ],
    superpowerPlaceholder: "- Ship agentic AI systems end-to-end\n- Bridge research and production engineering\n- Evaluate and de-risk model behavior",
    exitStoryPlaceholder: "Looking to work on frontier AI problems with direct production impact, ideally at a lab or AI-native company.",
    targetRolePlaceholder: "Forward Deployed Engineer, Applied AI, ML Engineer at Anthropic / OpenAI / scale-ups",
    headlinePlaceholder: "AI engineer building agentic systems in production",
  },
  "product": {
    skillCategories: [
      { cat: "Product", placeholder: "Discovery, roadmapping, OKRs, user research, A/B" },
      { cat: "Analytics", placeholder: "SQL, Amplitude, Mixpanel, growth metrics" },
      { cat: "Design", placeholder: "Figma, prototyping, UX principles" },
      { cat: "Domain", placeholder: "B2B SaaS, marketplaces, fintech, AI products" },
    ],
    superpowerPlaceholder: "- Convert ambiguous user pain into shippable specs\n- Run rigorous experimentation programs\n- Align engineering, design, and GTM",
    exitStoryPlaceholder: "Looking for a higher-stakes product surface where I can own a P&L line and ship with strong eng partners.",
    targetRolePlaceholder: "Senior PM, Group PM, Head of Product at growth-stage companies",
    headlinePlaceholder: "Product manager shipping AI-native B2B products",
  },
  "engineering": {
    skillCategories: [
      { cat: "Languages", placeholder: "TypeScript, Python, Go, Rust, Swift" },
      { cat: "Frameworks", placeholder: "Next.js, React, Node, Django, FastAPI" },
      { cat: "Infrastructure", placeholder: "AWS, Vercel, Postgres, Redis, K8s, CI/CD" },
      { cat: "Domain", placeholder: "Distributed systems, payments, infra, mobile" },
    ],
    superpowerPlaceholder: "- Take fuzzy specs to shipped, instrumented code\n- Design systems that scale without rewrites\n- Mentor and unblock other engineers",
    exitStoryPlaceholder: "Looking for higher technical leverage and cleaner ownership of a domain area.",
    targetRolePlaceholder: "Senior / Staff Engineer, Tech Lead, Founding Engineer at AI infra / dev tools companies",
    headlinePlaceholder: "Senior software engineer with deep experience in distributed systems",
  },
  "design": {
    skillCategories: [
      { cat: "Design", placeholder: "Brand, UI, UX, motion, interaction, prototyping" },
      { cat: "Tools", placeholder: "Figma, Adobe CS, Sketch, Framer, Webflow" },
      { cat: "Specialization", placeholder: "Brand systems, design systems, illustration, type" },
      { cat: "Industry", placeholder: "Consumer, SaaS, agency, fintech, fashion" },
    ],
    superpowerPlaceholder: "- Define visual systems from a brand brief\n- Bridge product design and brand expression\n- Ship craft-driven work fast",
    exitStoryPlaceholder: "Ready to own brand and product design at a smaller, more craft-driven company.",
    targetRolePlaceholder: "Senior Brand Designer, Design Lead, Head of Design at consumer brands or AI startups",
    headlinePlaceholder: "Senior brand and product designer with 7+ years in consumer SaaS",
  },
  "marketing": {
    skillCategories: [
      { cat: "Channels", placeholder: "Paid social, SEO, content, email, partnerships, lifecycle" },
      { cat: "Tools", placeholder: "HubSpot, Marketo, Mixpanel, Webflow, Customer.io" },
      { cat: "Specialization", placeholder: "Demand gen, brand, growth, product marketing" },
      { cat: "Industry", placeholder: "B2B SaaS, fintech, marketplaces, DTC" },
    ],
    superpowerPlaceholder: "- Build full-funnel programs from scratch\n- Find and scale a single high-leverage channel\n- Translate product into category-defining narratives",
    exitStoryPlaceholder: "Looking to own marketing as a function at a category-defining company.",
    targetRolePlaceholder: "Head of Marketing, Sr Growth, Sr PMM at AI-native B2B / fintech / SaaS",
    headlinePlaceholder: "Growth marketing leader with track record of scaling B2B SaaS",
  },
  "sales": {
    skillCategories: [
      { cat: "Markets", placeholder: "SMB, mid-market, enterprise, ABM" },
      { cat: "Tools", placeholder: "Salesforce, HubSpot, Outreach, Gong, LinkedIn Nav" },
      { cat: "Methodology", placeholder: "MEDDIC, Sandler, Challenger, value selling" },
      { cat: "Industry", placeholder: "B2B SaaS, fintech, infra, AI tools" },
    ],
    superpowerPlaceholder: "- Build and run end-to-end enterprise cycles\n- Open net-new logos in greenfield territories\n- Translate technical products into business value",
    exitStoryPlaceholder: "Looking to be in the room early at an AI-native company with a real product-market fit signal.",
    targetRolePlaceholder: "Sr AE, Strategic AE, Head of Sales, GTM Lead at AI infra / dev tools",
    headlinePlaceholder: "Enterprise AE with 7+ years closing B2B SaaS deals",
  },
  "finance": {
    skillCategories: [
      { cat: "Specialization", placeholder: "FP&A, IB, PE, VC, corporate dev, treasury" },
      { cat: "Tools", placeholder: "Excel, SQL, Tableau, Bloomberg, Capital IQ" },
      { cat: "Asset Class / Sector", placeholder: "Tech, healthcare, infra, real estate, credit" },
      { cat: "Domain", placeholder: "M&A, LBO, growth equity, public markets" },
    ],
    superpowerPlaceholder: "- Build clean models under time pressure\n- Source and underwrite deals end-to-end\n- Translate financials into operating decisions",
    exitStoryPlaceholder: "Moving from advisory / banking into operator-side finance at a growth-stage company.",
    targetRolePlaceholder: "VP Finance, Head of Strategic Finance, Corp Dev Lead at growth-stage tech",
    headlinePlaceholder: "Finance professional with 7+ years across IB and growth equity",
  },
  "operations": {
    skillCategories: [
      { cat: "Operations", placeholder: "Supply chain, expansion, vendor mgmt, process design" },
      { cat: "Tools", placeholder: "SQL, Looker, NetSuite, Notion, Asana" },
      { cat: "Specialization", placeholder: "Biz ops, RevOps, supply chain, customer ops" },
      { cat: "Industry", placeholder: "Marketplaces, e-commerce, logistics, SaaS" },
    ],
    superpowerPlaceholder: "- Scale fragile workflows into repeatable systems\n- Turn ambiguous metrics into actionable dashboards\n- Bridge product and ops",
    exitStoryPlaceholder: "Looking for a higher-leverage ops role where I can own a function end-to-end.",
    targetRolePlaceholder: "Head of Ops, BizOps Lead, COO at growth-stage marketplaces / SaaS",
    headlinePlaceholder: "Operator with 7+ years scaling marketplace operations",
  },
  "data": {
    skillCategories: [
      { cat: "Languages", placeholder: "Python, R, SQL, Scala" },
      { cat: "Tools", placeholder: "dbt, Snowflake, BigQuery, Looker, Tableau, Airflow" },
      { cat: "Specialization", placeholder: "Data science, analytics engineering, ML, BI" },
      { cat: "Domain", placeholder: "Product analytics, growth, fraud, recommendations" },
    ],
    superpowerPlaceholder: "- Turn raw data into clear product decisions\n- Build self-serve analytics that actually get used\n- Ship ML features into production",
    exitStoryPlaceholder: "Looking for a more central data role where my work directly drives roadmap.",
    targetRolePlaceholder: "Sr Data Scientist, Analytics Lead, Head of Data at growth-stage tech",
    headlinePlaceholder: "Data scientist with 7+ years driving product decisions through analytics",
  },
  "research": {
    skillCategories: [
      { cat: "Methods", placeholder: "Quantitative, qualitative, ethnography, experimental" },
      { cat: "Tools", placeholder: "Python, R, statistical software, qualitative software" },
      { cat: "Specialization", placeholder: "User research, market research, applied research" },
      { cat: "Domain", placeholder: "Behavioral, AI safety, HCI, market dynamics" },
    ],
    superpowerPlaceholder: "- Frame research questions that change product strategy\n- Run rigorous studies under tight timelines\n- Translate findings into stakeholder action",
    exitStoryPlaceholder: "Looking for a research role with closer ties to product and a faster feedback loop.",
    targetRolePlaceholder: "Sr Researcher, Research Lead, Head of Research at AI labs / consumer tech",
    headlinePlaceholder: "Research lead with 7+ years across applied AI and product research",
  },
  "creative": {
    skillCategories: [
      { cat: "Mediums", placeholder: "Long-form, video, podcast, social, editorial" },
      { cat: "Tools", placeholder: "Premiere, After Effects, Figma, CMS platforms" },
      { cat: "Specialization", placeholder: "Brand storytelling, content strategy, creative direction" },
      { cat: "Industry", placeholder: "Tech, fashion, media, consumer brands" },
    ],
    superpowerPlaceholder: "- Define a brand voice and stick to it across surfaces\n- Build content systems that scale without losing craft\n- Translate strategy into stories",
    exitStoryPlaceholder: "Looking for a brand or content lead role with full creative ownership.",
    targetRolePlaceholder: "Head of Brand, Creative Director, Editorial Lead at consumer / AI brands",
    headlinePlaceholder: "Creative director with 7+ years building brand voice and content",
  },
  "other": {
    skillCategories: [
      { cat: "Core Skills", placeholder: "Your 4-6 strongest skills" },
      { cat: "Tools", placeholder: "Tools and software you use daily" },
      { cat: "Specialization", placeholder: "What you uniquely combine" },
      { cat: "Domain", placeholder: "Industries or contexts where you've operated" },
    ],
    superpowerPlaceholder: "- 3-5 things you do better than 95% of people\n- One per line",
    exitStoryPlaceholder: "Why are you exploring? What kind of role / company / team are you looking for?",
    targetRolePlaceholder: "Describe the kinds of roles you want",
    headlinePlaceholder: "One line: your strongest professional angle",
  },
};

export default function OnboardPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState<Profile>(blankProfile());
  const [cvText, setCvText] = useState("");
  const [resumeFiles, setResumeFiles] = useState<string[]>([]);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const resumeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/auth/me").then(r => r.json()).then(d => {
      if (d.user?.email) {
        setProfile(p => ({ ...p, email: d.user.email }));
      }
    }).catch(() => {});
  }, []);

  const [loadError, setLoadError] = useState("");
  const savedInputRef = useRef<HTMLInputElement>(null);

  const handleLoadProfile = async (file?: File) => {
    if (!file) return;
    setLoadError("");
    try {
      saveProfile(readProfile(await file.text()));
      router.push("/");
    } catch (e: any) {
      setLoadError(e.message);
    }
  };

  const up = (field: keyof Profile, value: any) => setProfile(p => ({ ...p, [field]: value }));

  const handleResumeFiles = async (files: File[]) => {
    setUploadError("");
    if (files.length === 0) return;
    setUploadingResume(true);

    try {
      let combined = cvText.trim();
      const newNames: string[] = [];

      for (const f of files) {
        newNames.push(f.name);
        if (f.type === "text/plain" || f.name.endsWith(".txt") || f.name.endsWith(".md")) {
          const t = await f.text();
          combined = combined ? combined + "\n\n--- " + f.name + " ---\n\n" + t : t;
        } else if (f.type.startsWith("image/")) {
          const base64 = await new Promise<string>((res, rej) => {
            const r = new FileReader();
            r.onload = e => res(((e.target?.result as string) ?? "").split(",")[1] ?? "");
            r.onerror = () => rej(new Error("read failed"));
            r.readAsDataURL(f);
          });
          const resp = await fetch("/api/extract-resume", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ base64, mimeType: f.type }),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || "extraction failed");
          combined = combined ? combined + "\n\n--- " + f.name + " ---\n\n" + data.text : data.text;
        } else {
          throw new Error(`Unsupported file: ${f.name}. Use .txt, .md, or images (PNG, JPG). PDFs need to be screenshotted first.`);
        }
      }
      setCvText(combined);
      setResumeFiles(prev => [...prev, ...newNames]);
    } catch (e: any) {
      setUploadError(e.message || "Upload failed");
    } finally {
      setUploadingResume(false);
    }
  };

  const handleFinish = () => {
    const now = new Date().toISOString();
    const final: Profile = {
      ...profile,
      voiceNotes: cvText
        ? `CV raw text:\n${cvText.slice(0, 8000)}`
        : profile.voiceNotes,
      createdAt: now,
      updatedAt: now,
    };
    saveProfile(final);
    router.push("/");
  };

  const canNext = () => {
    if (step === 0) return !!profile.roleType;
    if (step === 1) return profile.name.trim() && profile.email.trim();
    if (step === 2) return profile.locationsOpenTo.trim();
    return true;
  };

  const cfg = profile.roleType ? ROLE_CONFIGS[profile.roleType] : ROLE_CONFIGS["other"];

  const text = (value: string, onChange: (v: string) => void, label: React.ReactNode, placeholder: string, note?: string, rows?: number) => (
    <label className="field"><span>{label}</span>
      {rows ? <textarea rows={rows} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} /> : <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />}
      {note && <span className="fine">{note}</span>}
    </label>
  );
  const skill = (key: string) => (typeof profile.skills[key] === "string" ? profile.skills[key] : "");
  const setSkill = (key: string) => (value: string) => up("skills", { ...profile.skills, [key]: value });
  const optional = (label: string) => <>{label} <small>(optional)</small></>;

  return (
    <main className="setup">
      <div className="setup-wall">
        <span className="brand"><Logo /></span>
        <ol>
          {STEPS.map((s, i) => (
            <li key={s.name} style={{ left: `${s.x}%`, top: `${s.y}%` }} className={i > step ? "todo" : ""} aria-current={i === step ? "step" : undefined}>
              <Hold paint={s.paint} shape={s.shape} piece={s.piece} /><span>{s.name}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="setup-in stack">
        <p>Step {step + 1} of {STEPS.length}</p>

        {step === 0 && (
          <div className="stack tight">
            <p className="line">Have a saved profile? <button type="button" className="btn small" onClick={() => savedInputRef.current?.click()}>Load the file</button></p>
            <input ref={savedInputRef} type="file" accept=".json,application/json" onChange={e => { handleLoadProfile(e.target.files?.[0]); e.target.value = ""; }} hidden />
            {loadError && <p className="say bad" role="alert">{loadError}</p>}
          </div>
        )}

        {step === 0 && (
          <>
            <div><h1>What kind of role are you in?</h1><p style={{ marginTop: 14 }}>The next questions fit your answer. You can change it later.</p></div>
            <div className="kinds">{ROLE_TYPES.map(r => <button key={r.id} onClick={() => up("roleType", r.id)} aria-pressed={profile.roleType === r.id}><b>{r.label}</b><small>{r.description}</small></button>)}</div>
            <div className="stack tight"><h3>How should it look?</h3><LookPicker /></div>
          </>
        )}

        {step === 1 && (
          <>
            <h1>Who are you?</h1>
            <div className="two">
              {([
                ["name", "Full name", "Your name"],
                ["email", "Email", "you@example.com"],
                ["phone", "Phone", "+91-9999999999", 1],
                ["location", "Where you live", "City, Country", 1],
                ["linkedin", "LinkedIn", "linkedin.com/in/yourname", 1],
                ["portfolio", "Portfolio or website", "yoursite.com", 1],
                ["github", "GitHub", "github.com/yourname", 1],
                ["yearsOfExperience", "Years of experience", "7", 1],
              ] as [keyof Profile, string, string, number?][]).map(([key, label, placeholder, opt]) => <div key={key}>{text((profile[key] as string) || "", v => up(key, v), opt ? optional(label) : label, placeholder)}</div>)}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h1>What do you want next?</h1>
            {text(profile.locationsOpenTo, v => up("locationsOpenTo", v), "Where would you work?", "e.g. London, Berlin, Remote", "Cities or regions, separated by commas.")}
            {text(profile.voiceNotes, v => up("voiceNotes", v), optional("Which roles are you after?"), cfg.targetRolePlaceholder, "In your own words. It is used to score how well a job fits.", 4)}
          </>
        )}

        {step === 3 && (
          <>
            <h1>What is your story?</h1>
            {text(profile.headline, v => up("headline", v), optional("You in one line"), cfg.headlinePlaceholder, "Lead with your strongest angle. No em dashes.")}
            {text(skill("Superpowers"), setSkill("Superpowers"), optional("What are you unusually good at? Three to five things"), cfg.superpowerPlaceholder, undefined, 5)}
            {text(skill("ExitStory"), setSkill("ExitStory"), optional("Why are you looking?"), cfg.exitStoryPlaceholder, "Used in cover letters and messages to hiring managers. Keep it positive and forward-looking.", 3)}
          </>
        )}

        {step === 4 && (
          <>
            <h1>What should it pay?</h1>
            {text(skill("CompTarget"), setSkill("CompTarget"), optional("What you want"), "e.g. INR 80L+ / USD 120K+ / AED 40K+ monthly")}
            {text(skill("CompFloor"), setSkill("CompFloor"), optional("The least you would consider"), "e.g. INR 60L / USD 90K")}
            <label className="field"><span>{optional("Remote or on site?")}</span>
              <select value={skill("Remote")} onChange={e => setSkill("Remote")(e.target.value)}>
                <option value="">Select...</option>
                <option value="remote-only">Remote only</option>
                <option value="remote-first">Remote-first preferred</option>
                <option value="hybrid">Hybrid OK</option>
                <option value="onsite">Onsite OK</option>
                <option value="flexible">Flexible / depends on role</option>
              </select>
            </label>
          </>
        )}

        {step === 5 && (
          <>
            <h1>What have you done?</h1>
            <div className="field">
              <div className="line apart"><b>Your resume or portfolio</b><button type="button" onClick={() => resumeInputRef.current?.click()} disabled={uploadingResume} className="btn small">{uploadingResume ? "Reading..." : "Add files"}</button></div>
              <input ref={resumeInputRef} type="file" accept=".txt,.md,image/*" multiple onChange={e => { handleResumeFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} hidden />
              <p className="fine">.txt, .md or images: screenshots, or photos of a paper resume. Several files are fine. The text is read out for you.</p>
              {resumeFiles.length > 0 && <div className="tags">{resumeFiles.map((n, i) => <span key={i} className="tag">{n}</span>)}</div>}
              {uploadError && <p className="say bad" role="alert">{uploadError}</p>}
            </div>
            {text(cvText, setCvText, <>The text of your resume {cvText && <small>({cvText.length} characters)</small>}</>, "Paste your full CV here, or add files above.", undefined, 10)}
            <h2>Your main skills</h2>
            <p className="fine">Separate them with commas.</p>
            {cfg.skillCategories.map(({ cat, placeholder }) => <div key={cat}>{text(skill(cat), setSkill(cat), cat, placeholder)}</div>)}
          </>
        )}

        <div className="line apart" style={{ marginTop: 14 }}>
          {step > 0 ? <button className="btn big" onClick={() => setStep(s => s - 1)}>Back</button> : <span />}
          {step < STEPS.length - 1
            ? <button className="btn main big" onClick={() => setStep(s => s + 1)} disabled={!canNext()}>Next</button>
            : <button className="btn main big" onClick={handleFinish}>Finish and start</button>}
        </div>
        <p className="fine">You can change all of this later, under You.</p>
      </div>
    </main>
  );
}
