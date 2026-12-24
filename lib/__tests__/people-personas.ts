// Two invented people the app must serve as well as its owner.
import { getSeedProfile, type Profile } from "../profile";

export const STUDENT_CV = `Asha Verma
Bangalore, India | asha@example.org | github.com/asha-codes
Third year B.Tech Computer Science student
EDUCATION
Lakeside Institute of Technology, B.Tech, Computer Science, 2024 - 2028, CGPA 8.7
EXPERIENCE
Teaching Assistant, Lakeside Institute of Technology, 2026
Ran weekly labs on data structures for 60 students
PROJECTS
Bus Radar: live map of campus buses built with React and Go, used by 400 students
Tiny Compiler: compiles a small language to WebAssembly in Rust
SKILLS
Go, React, Rust, PostgreSQL`;

export const student = (): Profile => ({
  ...getSeedProfile(), name: "Asha Verma", email: "asha@example.org", headline: "Third year B.Tech Computer Science student", location: "Bangalore, India", stage: "student", roleType: "engineering",
  education: [{ id: "e1", institution: "Lakeside Institute of Technology", degree: "B.Tech", field: "Computer Science", years: "2024 - 2028", gpa: "CGPA 8.7", achievements: "" }],
  experience: [{ id: "x1", company: "Lakeside Institute of Technology", role: "Teaching Assistant", tenure: "2026", location: "Bangalore", current: false, bullets: "Ran weekly labs on data structures for 60 students in Go" }],
  projects: [
    { id: "p1", name: "Bus Radar", description: "Live map of campus buses built with React and Go, used by 400 students.", stack: "React, Go", outcomes: "", kind: "side_build", kindConfirmed: true },
    { id: "p2", name: "Tiny Compiler", description: "Compiles a small language to WebAssembly in Rust.", stack: "Rust", outcomes: "", kind: "side_build", kindConfirmed: true },
  ],
  skills: { Languages: "Go, Rust, React" },
});

export const designer = (): Profile => ({
  ...getSeedProfile(), name: "Mira Sen", email: "mira@example.org", headline: "Head of Design, brand strategist and art director", location: "Mumbai, India", yearsOfExperience: "10", stage: "lead", roleType: "creative",
  education: [{ id: "e1", institution: "Harbour School of Design", degree: "B.Des", field: "Communication Design", years: "2012 - 2016" }],
  experience: [
    { id: "x1", company: "Papaya Labs", role: "Head of Design", tenure: "2022 - Present", location: "Mumbai", current: true, bullets: "Leads a team of six across brand and product\nRebuilt the brand and packaging for launch in 40 cities" },
    { id: "x2", company: "Studio Kite", role: "Art Director", tenure: "2016 - 2022", location: "Mumbai", current: false, bullets: "Directed identity and campaigns for food and fashion startups" },
  ],
  projects: [{ id: "p1", name: "Mango Post", description: "Identity and packaging for a letterpress stationery brand.", stack: "", outcomes: "", kind: "side_build", kindConfirmed: true }],
  skills: { Craft: "identity, packaging, campaigns" },
});
