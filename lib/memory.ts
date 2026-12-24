// How a line fades from memory. S is the number of days until you would still know it nine times out of ten.
// A simple stand-in for a full scheduler, the same maths as the Hyper-Personalized Learning tool.

export type Answer = { line: string; at: string; ok: boolean };
export type Memory = { strength: number; know: number; next: number; due: boolean; asked: number };

const DAY = 864e5;
const FIRST = 2;

const know = (days: number, S: number) => (1 + (19 / 81) * (Math.max(0, days) / S)) ** -0.5;
const wait = (S: number) => Math.max(1, S);

/** What you still know of one line, at a moment in time. */
export function recall(line: string, learnedAt: string, log: Answer[], now = Date.now()): Memory {
  let S = FIRST, at = new Date(learnedAt).getTime(), asked = 0;
  for (const a of log) {
    if (a.line !== line) continue;
    const t = new Date(a.at).getTime(), days = (t - at) / DAY, r = know(days, S);
    // Answering twice in one sitting is practice. It does not make the memory last longer.
    if (!a.ok) S = Math.max(1, S * 0.4);
    else if (days >= 0.5) S = S * (1 + 1.4 * (1 + 4 * (1 - r)));
    at = t; asked++;
  }
  const next = at + wait(S) * DAY;
  return { strength: S, know: know((now - at) / DAY, S), next, due: now >= next, asked };
}

/** How many questions each of the next days will bring, if every one is answered on its day. */
export function forecast(lines: { id: string; learnedAt: string }[], log: Answer[], days = 28, now = Date.now()): number[] {
  const count = Array(days).fill(0);
  for (const l of lines) {
    const mine = log.filter(a => a.line === l.id);
    for (let d = 0; d < days; d++) {
      const then = now + d * DAY;
      if (!recall(l.id, l.learnedAt, mine, then).due) continue;
      count[d]++;
      mine.push({ line: l.id, at: new Date(then).toISOString(), ok: true });
    }
  }
  return count;
}
