import type { MessageKind } from "./results";

/** Notes a message the person says they sent, so its answer can be asked about later. */
export async function noteSent(appId: string | undefined, kind: MessageKind, to: string | undefined, title?: string): Promise<boolean> {
  if (!appId) return false;
  const r = await fetch("/api/results", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "sent", appId, kind, to: to ?? "", title }) }).catch(() => null);
  return !!r?.ok;
}
