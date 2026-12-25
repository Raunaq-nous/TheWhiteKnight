import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../lib/session";
import { jobNews, messageNews, messageSent, ResultError, resultsFor } from "../../../lib/server/services/results-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";

export async function GET() {
  const s = await getSession();
  return s ? NextResponse.json(resultsFor(s.email)) : NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

// What the person reports: a message they sent, an answer they got, news on a job.
export async function POST(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const b = await req.json() as Record<string, unknown>, t = (k: string) => (typeof b[k] === "string" ? b[k] as string : ""), news = t("news");
    if (b.action === "sent") messageSent(s.email, t("appId"), { kind: t("kind"), to: t("to"), title: t("title") || undefined });
    else if (b.action === "message" && (news === "yes" || news === "no" || news === "waiting" || news === "unsent")) messageNews(s.email, t("appId"), t("id"), news);
    else if (b.action === "job" && (news === "talk" || news === "no" || news === "waiting")) jobNews(s.email, t("appId"), news);
    else return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    return NextResponse.json(resultsFor(s.email));
  } catch (e) {
    if (e instanceof ResultError) return NextResponse.json({ error: e.message }, { status: 404 });
    return errorResponse(e, "/api/results", "Could not save that");
  }
}
