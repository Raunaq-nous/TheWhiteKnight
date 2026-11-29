import { NextRequest, NextResponse } from "next/server";
import type { ProviderSettings } from "../../../lib/ai-client";
import { parseJdFields } from "../../../lib/server/services/jd-parse-service";
export type { ParsedJDFields } from "../../../lib/server/services/jd-parse-service";
import { errorResponse } from "../../../lib/server/route-error";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const { text, providerSettings } = await req.json() as {
      text: string;
      providerSettings?: ProviderSettings;
    };

    if (!text) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }

    const fields = await parseJdFields(text, providerSettings);

    return NextResponse.json(fields);
  } catch (e: any) {
    return errorResponse(e, "/api/parse-jd", "Field parsing failed");
  }
}
