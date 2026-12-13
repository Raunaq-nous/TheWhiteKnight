// A fictional profile with every piece of Part B data: header links, five
// roles (Global Strategy Consultancy-shaped with tagged consulting and AI-build bullets; the others
// untagged, as in the current profile), independent builds, sector
// experience, skills, certifications, education with achievements and
// publications. No real data; the bullets come from the live-shaped fixture.
import { liveShapedProfile } from "./live-shaped-profile";
import type { Profile } from "../../profile";

export function fullStructureProfile(): Profile {
  const base = liveShapedProfile();
  return {
    ...base,
    name: "Test Candidate",
    // The years the person states, used verbatim in the profile paragraph.
    yearsOfExperience: "10+",
    email: "candidate@example.com",
    phone: "+91 00000 00000",
    location: "Mumbai, India",
    portfolio: "https://example.github.io/candidate-portfolio",
    linkedin: "https://www.linkedin.com/in/test-candidate",
    github: "https://github.com/test-candidate",
    // Only the Global Strategy Consultancy-shaped role carries AI-build tags, as in the current profile.
    experience: base.experience.map((e, i) => (i === 0 ? e : { ...e, bulletTags: undefined })),
    projects: [
      { id: "p1", name: "Ledger Lens", description: "A reconciliation assistant that matches invoices to purchase orders and flags exceptions for review.", stack: "Python", outcomes: "", repoUrl: "" , kind: "side_build", kindConfirmed: true },
      { id: "p2", name: "Grid Planner", description: "A scheduling tool that sequences maintenance windows for distributed solar assets.", stack: "TypeScript", outcomes: "", repoUrl: "" , kind: "side_build", kindConfirmed: true },
      { id: "p3", name: "Deal Room Notes", description: "A note-taking agent that turns diligence interviews into tagged, searchable findings.", stack: "Python", outcomes: "", repoUrl: "" , kind: "side_build", kindConfirmed: true },
      { id: "p4", name: "Tariff Watch", description: "A tracker that compares published utility tariffs across regions and alerts on changes.", stack: "Python", outcomes: "", repoUrl: "" , kind: "side_build", kindConfirmed: true },
      { id: "p5", name: "Pitch Parser", description: "A parser that extracts market sizing assumptions from investor decks into a comparison table.", stack: "TypeScript", outcomes: "", repoUrl: "" , kind: "side_build", kindConfirmed: true },
      // Employer tools mixed into projects, as in the live profile, with no kind set:
      // each is proposed as an employer tool; unconfirmed, it never renders in INDEPENDENT BUILDS.
      { id: "t1", name: "Capital Projects Intelligence Toolkit", description: "Knowledge system with AI agents for benchmarking and risk analysis.", stack: "", outcomes: "", repoUrl: "" },
      { id: "t2", name: "Document Intelligence (RAG)", description: "Agentic retrieval and knowledge graphs for source-cited natural language search across contract and regulatory libraries.", stack: "", outcomes: "", repoUrl: "" },
      { id: "t3", name: "Aranca Research Copilot", description: "Drafts first-pass research notes for analysts.", stack: "", outcomes: "", repoUrl: "" },
    ] as Profile["projects"],
    sectorExperience: [
      { id: "s1", sector: "Energy and utilities", items: "Solar, nuclear, oil and gas, power grids" },
      { id: "s2", sector: "Infrastructure", items: "Ports, logistics, capital programs" },
      { id: "s3", sector: "Technology", items: "Telecom, enterprise software, networking" },
      { id: "s4", sector: "Industrials", items: "Cement, chemicals, fertiliser" },
      { id: "s5", sector: "Financial services", items: "Private equity, growth equity" },
    ],
    skills: {
      Strategy: "Market entry, due diligence, pricing, capital programs, benchmarking",
      "AI and technology": "Agentic retrieval, knowledge graphs, risk simulation, Azure",
      Finance: "IRR analysis, CapEx and OpEx modelling, investment cases",
    },
    certifications: [
      { id: "c1", name: "Project Management Professional", issuer: "PMI", date: "2022" },
    ],
    education: [
      { id: "ed1", institution: "Example Institute of Technology", degree: "B.Tech", field: "Mechanical Engineering", years: "2012 - 2016", gpa: "", achievements: "Led the student satellite control team." },
    ],
    publications: [
      { id: "pub1", title: "Notes on industrial AI adoption", publication: "Example Business Daily", year: "2024" },
      { id: "pub2", title: "Governing digital programs", publication: "Example Tech Review", year: "2025" },
    ],
  };
}
