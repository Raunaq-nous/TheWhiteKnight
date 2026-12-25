"use client";

import { useState } from "react";
import Link from "next/link";
import { DoorArt, Logo } from "../components";

/** A new password, from a link that works once. */
export default function ResetPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await fetch("/api/auth/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: new URLSearchParams(window.location.search).get("token"), password }) }), d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "That did not work. Try again.");
      window.history.replaceState(null, "", "/reset/"); setDone(true);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <main className="door">
      <div className="door-in">
        <span className="brand"><Logo /></span>
        <div className="door-body">
          <div><h1>{done ? "Your new password is set" : "Choose a new password"}</h1><p style={{ marginTop: 12 }}>{done ? "Every device was signed out." : "Use at least 8 characters."}</p></div>
          {error && <p className="say bad" role="alert">{error}</p>}
          {done ? <p><Link className="btn main big" href="/login/">Sign in</Link></p> : <form className="stack" onSubmit={save}>
            <label className="field"><span>New password</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={8} required autoComplete="new-password" /></label>
            <button type="submit" disabled={busy} className="btn main big full">{busy ? "Saving..." : "Save it"}</button>
          </form>}
        </div>
      </div>
      <DoorArt />
    </main>
  );
}
