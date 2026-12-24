import fs from "fs";
import path from "path";
import JSZip from "jszip";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../lib/session";
import { connectExtension, disconnectExtension, extensionStatus } from "../../../../lib/server/services/apply-kit-service";

export const runtime = "nodejs";
const FILES = ["manifest.json", "background.js", "fill.js", "popup.html", "popup.js", "icon-128.png"];

// GET: is it connected; ?download=1 gives the extension's files. POST makes a new code (shown once). DELETE ends every code.
export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (req.nextUrl.searchParams.get("download") !== "1") return NextResponse.json(extensionStatus(s.email));
  const zip = new JSZip();
  for (const f of FILES) zip.file(`career-os-extension/${f}`, fs.readFileSync(path.join(process.cwd(), "extension", f)));
  return new NextResponse(new Uint8Array(await zip.generateAsync({ type: "nodebuffer" })), { headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="career-os-extension.zip"' } });
}
export async function POST() {
  const s = await getSession();
  return s ? NextResponse.json({ code: connectExtension(s.email) }, { headers: { "Cache-Control": "no-store" } }) : NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
export async function DELETE() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  disconnectExtension(s.email);
  return NextResponse.json(extensionStatus(s.email));
}
