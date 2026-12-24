import { NextRequest, NextResponse } from "next/server";
import { chatJSON } from "../../../lib/ai-client";
import { exaSearch } from "../../../lib/exa-client";
import { chapterPrompt, retellPrompt } from "../../../lib/prompts";

export const runtime = "nodejs";
export const maxDuration = 60;

type Raw = { text?: string; key?: string; plain?: string; ask?: string; source?: number; quote?: string };

const squash = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();
const tidy = (s: unknown, most = 400) => String(s ?? "").replace(/\s*\u2014\s*/g, ", ").trim().slice(0, most);

export async function POST(req: NextRequest) {
  try {
    const { profile, skill, level, milestone, world, lines, exaApiKey, providerSettings } = await req.json();
    if (!profile || !skill) return NextResponse.json({ error: "Missing profile or skill" }, { status: 400 });

    // The same lines, told through another part of the reader's life. Ids stay, so nothing already learned is lost.
    if (Array.isArray(lines) && lines.length) {
      const out = await chatJSON<{ lines: { id: string; text: string; key: string }[] }>(
        [{ role: "user", content: retellPrompt(profile, tidy(skill, 120), tidy(world, 160), lines) }], { temperature: 0.4, maxTokens: 2500 }, providerSettings);
      const told = (out.lines ?? []).map(l => ({ id: String(l.id), text: tidy(l.text), key: tidy(l.key, 60) })).filter(l => l.key && l.text.includes(l.key));
      if (!told.length) throw new Error("It could not tell this again. Try another subject.");
      return NextResponse.json({ lines: told });
    }

    // Pages to check against. Without a search key, or when the search fails, the chapter says it is not checked.
    let pages: { title: string; url: string; text: string }[] = [];
    if (exaApiKey) {
      try {
        const found = await exaSearch(`${skill}: a clear introduction to the basics`, exaApiKey, { numResults: 4 });
        pages = found.filter(r => /^https?:\/\//.test(r.url) && r.text).map(r => ({ title: tidy(r.title || r.url, 140), url: r.url, text: r.text!.slice(0, 3000) }));
      } catch { pages = []; }
    }

    const out = await chatJSON<{ title: string; world: string; lines: Raw[] }>(
      [{ role: "user", content: chapterPrompt(profile, tidy(skill, 120), tidy(level, 40), tidy(milestone, 300), tidy(world, 160), pages) }], { temperature: 0.4, maxTokens: 3500 }, providerSettings);

    const good = (out.lines ?? []).slice(0, 7).flatMap(l => {
      const text = tidy(l.text), key = tidy(l.key, 60);
      if (!key || !text.includes(key) || !l.ask) return [];
      const page = typeof l.source === "number" ? pages[l.source - 1] : undefined;
      const quote = tidy(String(l.quote ?? "").replace(/^["\u201c]|["\u201d]$/g, ""), 300);
      // A quote counts only when those exact words are on the page.
      const real = page && quote.length >= 15 && squash(page.text).includes(squash(quote));
      return [{ text, key, plain: tidy(l.plain), ask: tidy(l.ask, 240), ...(real ? { source: { title: page.title, url: page.url, quote } } : {}) }];
    });
    if (good.length < 3) throw new Error("The chapter came back incomplete. Please try again.");
    return NextResponse.json({ title: tidy(out.title, 90) || skill, world: tidy(out.world, 90), lines: good });
  } catch (e: any) {
    return NextResponse.json({ error: e.message ?? "The chapter could not be written" }, { status: 500 });
  }
}
