import "server-only";
// Keeps what the results are made of: messages the person says they sent, and
// the answers they report. The app reads nobody's mail, so it asks.

import { randomUUID } from "crypto";
import { computeResults, MESSAGE_LABEL, type MessageKind, type Results, type StageChange, type Status } from "../../results";
import type { Application } from "../../store";
import { applicationRepo } from "../repositories";
import { getDb } from "../db";

/** Stage changes from before the app kept them on the job, taken from the feedback log. */
export function withPastChanges(email: string, apps: Application[]): Application[] {
  const rows = getDb().prepare("SELECT at, data FROM feedback_events WHERE user_email = ? AND kind = 'status_change' ORDER BY id").all(email) as { at: string; data: string }[];
  const by = new Map<string, StageChange[]>();
  for (const r of rows) { const d = JSON.parse(r.data) as { applicationId?: string; to?: string }; if (d.applicationId && d.to) by.set(d.applicationId, [...(by.get(d.applicationId) ?? []), { status: d.to as Status, at: r.at }]); }
  return apps.map(a => { const kept = a.history ?? [], past = (by.get(a.id) ?? []).filter(h => !kept.length || h.at < kept[0].at); return past.length ? { ...a, history: [...past, ...kept] } : a; });
}
export const resultsFor = (email: string, now = new Date()): Results => computeResults(withPastChanges(email, applicationRepo.list(email)), now);

export class ResultError extends Error {}
const find = (email: string, id: string) => { const a = applicationRepo.getById(email, id); if (!a) throw new ResultError("That job is not on your wall."); return a; };

export function messageSent(email: string, appId: string, x: { kind: string; to: string; title?: string }, now = new Date()): void {
  const a = find(email, appId), to = x.to.trim().slice(0, 120) || "Someone", kind = x.kind as MessageKind;
  if (!(kind in MESSAGE_LABEL)) throw new ResultError("Unknown kind of message.");
  const at = now.toISOString(), had = a.outreach ?? [];
  if (had.some(m => m.kind === kind && m.to === to && m.at.slice(0, 10) === at.slice(0, 10))) return; // the same press twice
  applicationRepo.update(email, appId, { outreach: [...had, { id: randomUUID(), at, kind, to, ...(x.title ? { title: x.title.slice(0, 160) } : {}), problem: !!a.outreachBrief?.angles?.length }].slice(-100) });
}
/** "unsent": it was copied but never went out, so it is taken off. "waiting": ask again in a week. */
export function messageNews(email: string, appId: string, id: string, news: "yes" | "no" | "waiting" | "unsent", now = new Date()): void {
  const a = find(email, appId), at = now.toISOString();
  if (!a.outreach?.some(m => m.id === id)) throw new ResultError("That message is not on this job.");
  applicationRepo.update(email, appId, { outreach: news === "unsent" ? a.outreach.filter(m => m.id !== id) : a.outreach.map(m => (m.id !== id ? m : news === "waiting" ? { ...m, askedAt: at } : { ...m, reply: news, repliedAt: at })) });
}
export function jobNews(email: string, appId: string, news: "talk" | "no" | "waiting", now = new Date()): void {
  find(email, appId);
  applicationRepo.update(email, appId, news === "waiting" ? { newsAskedAt: now.toISOString() } : { status: news === "talk" ? "interview" : "rejected" });
}
