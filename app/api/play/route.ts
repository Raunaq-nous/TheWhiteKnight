import { NextRequest, NextResponse } from "next/server";
import { chatJSON } from "../../../lib/ai-client";
import { playAnswerPrompt, playScenePrompt } from "../../../lib/prompts";
import { KINDS } from "../../../lib/scenes";

export const runtime = "nodejs";
export const maxDuration = 60;

const tidy = (s: unknown, most = 500) => String(s ?? "").replace(/\s*\u2014\s*/g, ", ").trim().slice(0, most);

export async function POST(req: NextRequest) {
  try {
    const { profile, goal, moment, scene, answer, providerSettings } = await req.json();
    if (!profile) return NextResponse.json({ error: "Set up your profile first." }, { status: 400 });

    if (scene && answer) {
      const out = await chatJSON<{ week: string; years: string }>(
        [{ role: "user", content: playAnswerPrompt(profile, tidy(scene.title, 120), tidy(scene.story, 900), tidy(answer, 600)) }], { temperature: 0.6, maxTokens: 900 }, providerSettings);
      if (!out.week || !out.years) throw new Error("It could not play that out. Please try again.");
      return NextResponse.json({ way: { do: tidy(answer, 600), week: tidy(out.week), years: tidy(out.years) } });
    }

    if (!tidy(moment)) return NextResponse.json({ error: "Say what is coming up." }, { status: 400 });
    const s = await chatJSON<any>(
      [{ role: "user", content: playScenePrompt(profile, tidy(goal, 200), tidy(moment, 800), KINDS.map(k => `${k.id}: ${k.name}`).join("; ")) }], { temperature: 0.6, maxTokens: 2500 }, providerSettings);
    const ways = (s.ways ?? []).slice(0, 3).map((w: any) => ({ do: tidy(w.do, 200), week: tidy(w.week), years: tidy(w.years) })).filter((w: any) => w.do && w.week && w.years);
    const lesson = { text: tidy(s.lesson?.text, 300), key: tidy(s.lesson?.key, 60), plain: tidy(s.lesson?.plain, 300), ask: tidy(s.lesson?.ask, 240) };
    if (ways.length < 2 || !s.story || !lesson.key || !lesson.text.includes(lesson.key) || !lesson.ask) throw new Error("The moment came back incomplete. Please try again.");
    return NextResponse.json({ scene: { kind: KINDS.some(k => k.id === s.kind) ? s.kind : "dark", title: tidy(s.title, 90), story: tidy(s.story, 900), ask: tidy(s.ask, 120) || "What do you do?", ways, lesson } });
  } catch (e: any) {
    return NextResponse.json({ error: e.message ?? "The moment could not be written" }, { status: 500 });
  }
}
