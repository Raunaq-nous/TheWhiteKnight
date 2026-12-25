import { NextRequest, NextResponse } from "next/server";
import { chatJSON } from "../../../lib/ai-client";
import { playAnswerPrompt, playScenePrompt } from "../../../lib/prompts";
import { getSession } from "../../../lib/session";
import { checkRateLimit } from "../../../lib/rate-limit";
import { errorResponse } from "../../../lib/server/route-error";
import { profileRepo } from "../../../lib/server/repositories";
import { getGrowth } from "../../../lib/server/growth";
import { KINDS } from "../../../lib/scenes";

export const runtime = "nodejs";
export const maxDuration = 60;

const tidy = (s: unknown, most = 500) => String(s ?? "").replace(/\s*\u2014\s*/g, ", ").trim().slice(0, most);

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!checkRateLimit(`play:${session.email}`, 30, 3600_000).allowed) return NextResponse.json({ error: "That is a lot in one hour. Try again later." }, { status: 429 });
    const { moment, scene, answer, providerSettings } = await req.json();
    const profile = profileRepo.get(session.email), goal = getGrowth(session.email).goal;
    if (!profile) return NextResponse.json({ error: "Set up your profile first." }, { status: 400 });

    if (scene && answer) {
      const out = await chatJSON<{ week: string; years: string }>(
        [{ role: "user", content: playAnswerPrompt(profile, tidy(scene.title, 120), tidy(scene.story, 900), tidy(answer, 600)) }], { temperature: 0.6, maxTokens: 900, task: "drafting" }, providerSettings);
      if (!out.week || !out.years) throw new Error("It could not play that out. Please try again.");
      return NextResponse.json({ way: { do: tidy(answer, 600), week: tidy(out.week), years: tidy(out.years) } });
    }

    if (!tidy(moment)) return NextResponse.json({ error: "Say what is coming up." }, { status: 400 });
    const s = await chatJSON<any>(
      [{ role: "user", content: playScenePrompt(profile, tidy(goal, 200), tidy(moment, 800), KINDS.map(k => `${k.id}: ${k.name}`).join("; ")) }], { temperature: 0.6, maxTokens: 2500, task: "drafting" }, providerSettings);
    const ways = (s.ways ?? []).slice(0, 3).map((w: any) => ({ do: tidy(w.do, 200), week: tidy(w.week), years: tidy(w.years) })).filter((w: any) => w.do && w.week && w.years);
    const lesson = { text: tidy(s.lesson?.text, 300), key: tidy(s.lesson?.key, 60), plain: tidy(s.lesson?.plain, 300), ask: tidy(s.lesson?.ask, 240) };
    if (ways.length < 2 || !s.story || !lesson.key || !lesson.text.includes(lesson.key) || !lesson.ask) throw new Error("The moment came back incomplete. Please try again.");
    return NextResponse.json({ scene: { kind: KINDS.some(k => k.id === s.kind) ? s.kind : "dark", title: tidy(s.title, 90), story: tidy(s.story, 900), ask: tidy(s.ask, 120) || "What do you do?", ways, lesson } });
  } catch (e) {
    return errorResponse(e, "/api/play", "The moment could not be written");
  }
}
