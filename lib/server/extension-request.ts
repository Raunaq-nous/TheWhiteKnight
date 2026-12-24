import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit } from "../rate-limit";
import type { FormRef } from "../apply-kit";
import { extensionUser } from "./services/apply-kit-service";

/** Who the extension speaks for and which form it is on, or the refusal to send back. */
export function extensionRequest(req: NextRequest): { email: string; ref: FormRef } | NextResponse {
  const email = extensionUser(req.headers.get("authorization"));
  if (!email) return NextResponse.json({ error: "Connect the extension again" }, { status: 401 });
  if (!checkRateLimit(`ext:${email}`, 120, 3600_000).allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const board = req.nextUrl.searchParams.get("board") ?? "", job = req.nextUrl.searchParams.get("job") ?? "";
  if (!/^[\w-]{1,80}$/.test(board) || !/^\d{1,20}$/.test(job)) return NextResponse.json({ error: "Not a form we know" }, { status: 400 });
  return { email, ref: { board: board.toLowerCase(), job } };
}
