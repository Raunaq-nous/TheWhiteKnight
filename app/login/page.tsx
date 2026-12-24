"use client";

import { useState } from "react";
import Link from "next/link";
import { Logo } from "../components";
import { plainErrorMessage } from "../../lib/net-error";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "Login failed"); return; }
      // A full load: the saved data is read again as this person before any page looks at it.
      // Without it a returning person looks like a new one and is sent back to setup.
      window.location.assign("/");
    } catch (e) {
      setError(plainErrorMessage(e, "Could not reach the server. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="door">
      <div className="door-in">
        <span className="brand"><Logo /></span>
        <div className="door-body">
          <div><h1>Ready to climb?</h1><p style={{ marginTop: 12 }}>Sign in to your Career Operating System.</p></div>
          {error && <p className="say bad" role="alert">{error}</p>}
          <form className="stack" onSubmit={handleSubmit}>
            <label className="field"><span>Email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
            <label className="field"><span>Password</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" /></label>
            <button type="submit" disabled={loading} className="btn main big full">{loading ? "Signing in..." : "Sign in"}</button>
          </form>
          <p>Have an invite code? <Link href="/register">Create an account</Link></p>
        </div>
      </div>
      <div className="door-art" role="img" aria-label="A person sits on a blue mat and looks up at a climbing wall" />
    </main>
  );
}
