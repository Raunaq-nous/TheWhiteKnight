"use client";

import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Logo } from "../components";
import { nameFrom } from "../../lib/invite";
import { Suspense } from "react";

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const name = nameFrom(searchParams.get("for"));
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const code = searchParams.get("invite");
    if (code) setInviteCode(code.toUpperCase());
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, inviteCode }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "Registration failed"); return; }
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="door">
      <div className="door-in">
        <span className="brand"><Logo /></span>
        <div className="door-body">
          <div><h1>{name ? `Come in, ${name}` : "Come in"}</h1><p style={{ marginTop: 12 }}>You need an invite code to create an account. Six short questions follow, then it is yours.</p></div>
          {error && <p className="say bad" role="alert">{error}</p>}
          <form className="stack" onSubmit={handleSubmit}>
            <label className="field"><span>Invite code</span><input type="text" value={inviteCode} onChange={e => setInviteCode(e.target.value.toUpperCase())} required placeholder="XXXXXXXX" /></label>
            <label className="field"><span>Email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
            <label className="field"><span>Password <small>(min 8 chars)</small></span><input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></label>
            <button type="submit" disabled={loading} className="btn main big full">{loading ? "Creating account..." : "Create account"}</button>
          </form>
          <p className="fine">Your email and a scrambled copy of your password are kept on our server so you can sign in. Your profile and jobs stay in your browser.</p>
          <p>Already have an account? <Link href="/login">Sign in</Link></p>
        </div>
      </div>
      <div className="door-art" role="img" aria-label="A person sits on a mat and looks up at a climbing wall" />
    </main>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<main className="page">Loading...</main>}>
      <RegisterForm />
    </Suspense>
  );
}
