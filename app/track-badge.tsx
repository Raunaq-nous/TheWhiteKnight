"use client";
// Shows a job's career track, or OFF-TRACK when no track fits with reasonable
// confidence (the resume then uses the general archetype). Hover for why.
import { OFF_TRACK, type TrackAssignment } from "../lib/career-tracks";
import { isPersonal } from "../lib/career-plan";
import { getProfile } from "../lib/profile";
import { trackLabel } from "../lib/track-fit";

export function TrackBadge({ track, compact = false }: { track: Pick<TrackAssignment, "id" | "closest" | "why" | "confidence"> | null | undefined; compact?: boolean }) {
  if (!track || isPersonal(getProfile())) return null;
  const off = track.id === OFF_TRACK;
  if (compact && !off) return null; // lists only flag the exception
  const title = off
    ? `Off-track: ${track.why ?? "no career track fits"}${track.closest ? ` (closest: ${trackLabel({ id: track.closest })})` : ""}. The resume uses the general archetype.`
    : `Career track: ${trackLabel(track)} (confidence ${track.confidence})`;
  return (
    <span
      data-testid={off ? "off-track-badge" : "track-badge"}
      className="label"
      title={title}
      style={{ border: `1px solid ${off ? "var(--error, #e55)" : "var(--border)"}`, color: off ? "var(--error, #e55)" : "var(--text-secondary)", padding: "1px 6px", borderRadius: "var(--radius)", whiteSpace: "nowrap" }}
    >
      {off ? "OFF-TRACK" : trackLabel(track).toUpperCase()}
    </span>
  );
}
