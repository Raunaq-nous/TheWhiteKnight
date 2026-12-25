"use client";
import Link from "next/link";
import { Logo, ThemeToggle } from "./components";

/** The top of a page anyone may read. */
export const OpenBar = () => <header className="bar"><Link href="/welcome/" className="brand" aria-label="Front page"><Logo /></Link><span style={{ marginRight: "auto" }} /><ThemeToggle /><Link className="btn" href="/login/">Sign in</Link></header>;
