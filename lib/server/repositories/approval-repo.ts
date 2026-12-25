import "server-only";
import { randomUUID, createHash } from "crypto";
import { getDb } from "../db";
import type { ApprovalRepository, Approval, ApprovalAction, ApprovalStatus } from "./types";
import { stagingBlock } from "../draft-confidentiality";

const EXPIRY_HOURS = 72;

function computeDigest(action: ApprovalAction): string {
  // Sort keys so digest is deterministic regardless of insertion order.
  return createHash("sha256")
    .update(JSON.stringify(action, Object.keys(action).sort()))
    .digest("hex");
}

type ApprovalRow = {
  id: string;
  user_email: string;
  action: string;
  status: string;
  token: string | null;
  payload_digest: string | null;
  expires_at: string | null;
  created_at: string;
  resolved_at: string | null;
  consumed_at: string | null;
};

function rowToApproval(row: ApprovalRow): Approval {
  return {
    id: row.id,
    userEmail: row.user_email,
    action: JSON.parse(row.action) as ApprovalAction,
    status: row.status as ApprovalStatus,
    token: row.token,
    payloadDigest: row.payload_digest,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    consumedAt: row.consumed_at,
  };
}

function isExpired(row: { expires_at: string | null }): boolean {
  return !!row.expires_at && row.expires_at < new Date().toISOString();
}

export const approvalRepo: ApprovalRepository = {
  create(userEmail, action) {
    // The one place anything is staged (the gate, automation, follow-ups, the
    // MCP tools): a draft that still contains a forbidden term, or that the
    // reviewer failed on confidentiality, is never stored.
    const blocked = stagingBlock(action);
    if (blocked) throw blocked;
    const id = randomUUID();
    const now = new Date().toISOString();
    const digest = computeDigest(action);
    const expiresAt = new Date(Date.now() + EXPIRY_HOURS * 60 * 60 * 1000).toISOString();
    getDb().prepare(`
      INSERT INTO approvals (id, user_email, action, status, payload_digest, expires_at, created_at)
      VALUES (?, ?, ?, 'pending', ?, ?, ?)
    `).run(id, userEmail, JSON.stringify(action), digest, expiresAt, now);
    return id;
  },

  list(userEmail, status?) {
    const db = getDb();
    const rows = status
      ? db.prepare("SELECT * FROM approvals WHERE user_email = ? AND status = ? ORDER BY created_at DESC").all(userEmail, status) as ApprovalRow[]
      : db.prepare("SELECT * FROM approvals WHERE user_email = ? ORDER BY created_at DESC").all(userEmail) as ApprovalRow[];
    return rows.map(rowToApproval);
  },

  get(userEmail, id) {
    const row = getDb().prepare(
      "SELECT * FROM approvals WHERE user_email = ? AND id = ?"
    ).get(userEmail, id) as ApprovalRow | undefined;
    return row ? rowToApproval(row) : undefined;
  },

  resolve(userEmail, id, decision) {
    const row = getDb().prepare(
      "SELECT * FROM approvals WHERE user_email = ? AND id = ?"
    ).get(userEmail, id) as ApprovalRow | undefined;
    // An approval that was given but not carried out yet can still be taken back; nothing else can be decided twice.
    if (!row || (row.status !== "pending" && !(row.status === "approved" && !row.consumed_at && decision === "reject"))) return undefined;
    if (isExpired(row)) return undefined;
    const existing = rowToApproval(row);
    const now = new Date().toISOString();
    const token = decision === "approve" ? randomUUID() : null;
    const status: ApprovalStatus = decision === "approve" ? "approved" : "rejected";
    getDb().prepare(`
      UPDATE approvals SET status = ?, token = ?, resolved_at = ? WHERE id = ?
    `).run(status, token, now, id);
    return { ...existing, status, token, resolvedAt: now };
  },

  consume(token, expected) {
    const row = getDb().prepare(
      "SELECT * FROM approvals WHERE token = ? AND status = 'approved' AND consumed_at IS NULL"
    ).get(token) as ApprovalRow | undefined;
    if (!row) return null;
    if (isExpired(row)) return null;
    const action = JSON.parse(row.action) as ApprovalAction;
    if (action.kind !== expected.kind) return null;
    if (expected.applicationId && action.applicationId !== expected.applicationId) return null;
    const now = new Date().toISOString();
    getDb().prepare("UPDATE approvals SET status = 'consumed', consumed_at = ? WHERE id = ?").run(now, row.id);
    return rowToApproval({ ...row, status: "consumed", consumed_at: now });
  },
};

/**
 * Mark an approval consumed without requiring a token. Only for internal service
 * use (e.g. followup-service marking a scheduled task as processed). Never expose
 * this to the agent or any MCP tool.
 */
export function markApprovalConsumed(id: string): void {
  const now = new Date().toISOString();
  getDb().prepare(
    "UPDATE approvals SET status = 'consumed', consumed_at = ? WHERE id = ?"
  ).run(now, id);
}

/**
 * Removes one approval record. Only for internal clean-up of records a
 * script created itself (the e2e smoke test); never exposed to the agent,
 * an MCP tool or a route.
 */
export function deleteApprovalRecord(userEmail: string, id: string): boolean {
  return getDb().prepare("DELETE FROM approvals WHERE user_email = ? AND id = ?").run(userEmail, id).changes > 0;
}

/** Compute the canonical digest for an action. Exported for executor tamper-check. */
export function computeActionDigest(action: ApprovalAction): string {
  return computeDigest(action);
}
