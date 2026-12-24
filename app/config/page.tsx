import { Header, Footer, Hold } from "../components";

const buckets = [
  { name: "MBB Strategy", titles: "Project Leader, Engagement Manager, Associate Partner", seniority: "Senior+", geo: "India, Middle East", sectors: "Consulting", count: 3 },
  { name: "AI Product", titles: "Sr PM AI, Head of Product AI, Director Product", seniority: "Senior+", geo: "Global Remote, India, Middle East", sectors: "Tech, AI", count: 3 },
  { name: "Chief of Staff", titles: "Chief of Staff, Strategy Lead", seniority: "Director+", geo: "Global Remote, Middle East", sectors: "Tech, Consulting", count: 1 },
  { name: "Strategy Ops", titles: "VP Strategy, Director Strategy & Ops, Strategy Lead", seniority: "Senior+", geo: "India, Singapore, Middle East", sectors: "Tech, E-commerce", count: 3 },
];

const profile = {
  name: "Raunaq Rakesh",
  email: "raunaq1509@gmail.com",
  phone: "+91-7982271861",
  location: "Gurgaon, India",
  linkedin: "linkedin.com/in/raunaqrakesh",
  portfolio: "raunaqrakesh.com",
  github: "github.com/Raunaq-nous",
};

const portals = [
  { name: "LinkedIn Jobs", url: "linkedin.com/jobs", status: "active", lastScan: "2026-04-27" },
  { name: "Greenhouse", url: "greenhouse.io", status: "active", lastScan: "2026-04-27" },
  { name: "Lever", url: "lever.co", status: "active", lastScan: "2026-04-26" },
  { name: "Ashby", url: "ashbyhq.com", status: "configured", lastScan: "never" },
];

const NAMES: Record<string, string> = { name: "Name", email: "Email", phone: "Phone", location: "Location", linkedin: "LinkedIn", portfolio: "Portfolio", github: "GitHub" };

export default function ConfigPage() {
  return (
    <>
      <Header />
      <main className="page stack wide">
        <section className="stack">
          <div><h2>The kinds of job it looks for</h2><p style={{ marginTop: 8 }}>{buckets.length} set up. Each job you add is put in the kind it fits best.</p></div>
          <div className="cards">
            {buckets.map((b, i) => (
              <article key={b.name} className="panel stack tight">
                <div className="line apart start"><h3>{b.name}</h3><Hold paint={["yellow", "blue", "pink", "mint"][i % 4]} shape={i + 1} w={58} h={46} /></div>
                <dl className="about">
                  {[["Titles", b.titles], ["Seniority", b.seniority], ["Places", b.geo], ["Sectors", b.sectors]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                </dl>
                <p className="fine">{b.count} {b.count === 1 ? "application" : "applications"}</p>
              </article>
            ))}
          </div>
        </section>
        <div className="two">
          <section className="panel pad">
            <h2>The job sites it reads</h2>
            <ul className="rows" style={{ marginTop: 20 }}>
              {portals.map(p => (
                <li key={p.name} style={{ alignItems: "center" }}>
                  <div className="grow"><h3>{p.name}</h3><small>{p.url}</small></div>
                  <small>Last read: {p.lastScan}</small>
                  <span className={`tag ${p.status === "active" ? "is-good" : ""}`}>{p.status}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="panel pad">
            <h2>Who it is for</h2>
            <dl className="about" style={{ marginTop: 20 }}>
              {Object.entries(profile).map(([key, val]) => <div key={key}><dt>{NAMES[key] ?? key}</dt><dd>{val}</dd></div>)}
            </dl>
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
