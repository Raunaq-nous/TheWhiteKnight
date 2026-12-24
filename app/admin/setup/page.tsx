"use client";

import { useState } from "react";
import { Logo } from "../../components";
import { plainErrorMessage } from "../../../lib/net-error";

export default function AdminSetupPage() {
  const [password, setPassword] = useState("");
  const [setupSecret, setSetupSecret] = useState("");
  const [result, setResult] = useState<{ ok?: boolean; error?: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/admin/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminPassword: password, setupSecret }),
      });
      const data = await res.json();
      setResult(data);
    } catch (e) {
      setResult({ error: plainErrorMessage(e, "Could not reach the server.") });
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="door">
      <div className="door-in">
        <span className="brand"><Logo /></span>
        <div className="door-body">
          <div><h1>Set up the admin account</h1><p style={{ marginTop: 12 }}>You do this once.</p></div>
          {result?.ok && <p className="say good" role="status">Admin account created. Go to <a href="/login">/login</a> and sign in.</p>}
          {result?.error && <p className="say bad" role="alert">{result.error}</p>}
          <form className="stack" onSubmit={handleSubmit}>
            <label className="field"><span>Setup secret <small>(ADMIN_SETUP_SECRET on the server)</small></span><input type="password" value={setupSecret} onChange={e => setSetupSecret(e.target.value)} required  /></label>
            <label className="field"><span>Your password <small>(min 8 chars)</small></span><input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
            <button type="submit" disabled={loading} className="btn main big full">{loading ? "Creating..." : "Create admin account"}</button>
          </form>

        </div>
      </div>
      <div className="door-art" role="img" aria-label="A person sits on a blue mat and looks up at a climbing wall" />
    </main>
  );
}
