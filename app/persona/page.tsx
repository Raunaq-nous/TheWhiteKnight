import fs from "fs";
import path from "path";
import { Header, Footer } from "../components";
import { PersonaBrowser } from "./browser";
import { getSession } from "../../lib/session";
import Link from "next/link";

export default async function PersonaPage() {
  // The files belong to the owner of this installation. Someone they invited has their own facts, in their own browser.
  const owner = !!(await getSession())?.isAdmin;
  if (!owner) return (
    <>
      <Header />
      <main className="page"><div className="panel pad stack tight"><h2>It knows what you told it</h2><p>Everything it uses about you is on one page, and it stays in this browser.</p><p><Link href="/profile/" className="btn main">See what you have done</Link></p></div></main>
      <Footer />
    </>
  );

  // Server-side: enumerate files at request time
  const personaDir = path.join(process.cwd(), "persona");
  let coreFiles: string[] = [];
  let resumes: string[] = [];

  try {
    if (fs.existsSync(personaDir)) {
      coreFiles = fs.readdirSync(personaDir).filter(f => f.endsWith(".md"));
    }
    const resumesDir = path.join(personaDir, "resumes");
    if (fs.existsSync(resumesDir)) {
      resumes = fs.readdirSync(resumesDir).filter(f => f.endsWith(".md") || f.endsWith(".docx") || f.endsWith(".pdf"));
    }
  } catch (e) {
    console.error(e);
  }

  const expectedFiles = [
    { name: "master-cv.md", desc: "Canonical career data, all roles and achievements" },
    { name: "voice-samples.md", desc: "Examples of your actual writing tone" },
    { name: "github-projects.md", desc: "AI builds and open-source projects" },
    { name: "certifications.md", desc: "Professional certifications" },
    { name: "publications.md", desc: "IEEE papers and research publications" },
    { name: "website-content.md", desc: "Portfolio site content snapshot" },
  ];

  return (
    <>
      <Header />
      <main className="page"><PersonaBrowser coreFiles={coreFiles} resumes={resumes} expectedFiles={expectedFiles} /></main>
      <Footer />
    </>
  );
}
