"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getProfile, Profile } from "../../lib/profile";

const NAMES = { name: "Name", email: "Email", phone: "Phone", location: "Location", linkedin: "LinkedIn", portfolio: "Portfolio", github: "GitHub" } as const;

/** The person using this browser, read from their own saved profile. */
export function WhoItIsFor() {
  const [profile, setProfile] = useState<Profile | null | undefined>();
  useEffect(() => setProfile(getProfile()), []);
  if (profile === undefined) return null;
  if (!profile) return <p style={{ marginTop: 20 }}>No profile yet. <Link href="/onboard/">Set it up</Link></p>;
  return (
    <dl className="about" style={{ marginTop: 20 }}>
      {(Object.keys(NAMES) as (keyof typeof NAMES)[]).filter(k => profile[k]).map(k => <div key={k}><dt>{NAMES[k]}</dt><dd>{profile[k]}</dd></div>)}
    </dl>
  );
}
