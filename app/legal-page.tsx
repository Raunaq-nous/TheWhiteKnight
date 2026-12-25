import type { ReactNode } from "react";
import { Footer } from "./components";
import { OpenBar } from "./open-bar";
import { seller, type Seller } from "../lib/server/billing/seller";

/** A page of plain text that needs the seller's real name and address. Read from the server's settings at each visit. */
export function LegalPage({ title, updated = "25 December 2026", children }: { title: string; updated?: string; children: (s: Seller) => ReactNode }) {
  const s = seller();
  return <><OpenBar /><main className="page slim stack legal"><h1>{title}</h1>{s ? <><p className="fine">Last changed {updated}.</p>{children(s)}</> : <p>This page opens when the seller&apos;s name and address are set. Nothing is sold until then.</p>}</main><Footer /></>;
}
export const Reach = ({ s }: { s: Seller }) => <p><b>{s.name}</b><br />{s.address}<br />Email: <a href={`mailto:${s.email}`}>{s.email}</a><br />Phone: {s.phone}{s.gstin && <><br />GSTIN: {s.gstin}</>}</p>;
