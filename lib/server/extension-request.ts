import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit } from "../rate-limit";
import { validRef, type FormRef } from "../apply-kit";
import { extensionUser } from "./services/apply-kit-service";

/** Who the extension speaks for and which form it is on, or the refusal to send back. */
export function extensionRequest(req: NextRequest): { email: string; ref: FormRef } | NextResponse {
  const email = extensionUser(req.headers.get("authorization"));
  if (!email) return NextResponse.json({ error: "Connect the extension again" }, { status: 401 });
  if (!checkRateLimit(`ext:${email}`, 120, 3600_000).allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const get = (k: string) => (req.nextUrl.searchParams.get(k) ?? "").toLowerCase(), ref = { system: get("system") || "greenhouse", board: get("board"), job: get("job") };
  if (!validRef(ref)) return NextResponse.json({ error: "Not a form we know" }, { status: 400 });
  return { email, ref: ref as FormRef };
}
