import { NextRequest, NextResponse } from "next/server";
import { getSession } from "../../../../../lib/session";
import { settingsRepo, skillRepo } from "../../../../../lib/server/repositories";
import { normaliseIntegrationSettings } from "../../../../../lib/server/services/contact-search-service";
import { getGrowth, saveGrowth } from "../../../../../lib/server/growth";
import { verifyWorkdayTargets } from "../../../../../lib/server/services/workday-targets";

export const runtime = "nodejs";

type SettingsKey =
  | "model_settings"
  | "integration_settings"
  | "company_targets"
  | "batch_state"
  | "skill_plan"
  | "skill_status"
  | "automation_settings";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { key } = await params;
  if (key === "growth") return NextResponse.json(getGrowth(session.email));
  const data = readKey(session.email, key as SettingsKey);
  return NextResponse.json(data);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { key } = await params;
  let value = await req.json();
  if (key.startsWith("growth_")) {
    const wrong = saveGrowth(session.email, key.slice(7), value);
    return wrong ? NextResponse.json({ error: wrong }, { status: 400 }) : NextResponse.json({ ok: true });
  }
  if (key === "integration_settings" && value && typeof value === "object") {
    // Keys are trimmed on save; one with a space or line break inside is refused, never stored.
    const { settings, error } = normaliseIntegrationSettings(value);
    if (error) return NextResponse.json({ error: `Not saved. ${error}` }, { status: 400 });
    value = settings;
  }
  if (key === "company_targets" && Array.isArray(value)) {
    // Each new or changed Workday tenant is verified against its public careers page before it is saved.
    const { targets, reports } = await verifyWorkdayTargets(value, settingsRepo.getCompanyTargets(session.email));
    writeKey(session.email, key as SettingsKey, targets);
    return NextResponse.json({ ok: true, workday: reports });
  }
  writeKey(session.email, key as SettingsKey, value);
  return NextResponse.json({ ok: true });
}

function readKey(email: string, key: SettingsKey) {
  switch (key) {
    case "model_settings":       return settingsRepo.getModelSettings(email);
    case "integration_settings": return settingsRepo.getIntegrationSettings(email);
    case "company_targets":      return settingsRepo.getCompanyTargets(email);
    case "batch_state":          return settingsRepo.getBatchState(email);
    case "skill_plan":           return skillRepo.getPlan(email);
    case "skill_status":         return skillRepo.getStatuses(email);
    case "automation_settings":  return settingsRepo.getAutomationSettings(email);
    default: return null;
  }
}

function writeKey(email: string, key: SettingsKey, value: unknown) {
  switch (key) {
    case "model_settings":       settingsRepo.saveModelSettings(email, value as any); break;
    case "integration_settings": settingsRepo.saveIntegrationSettings(email, value as any); break;
    case "company_targets":      settingsRepo.saveCompanyTargets(email, value as any); break;
    case "batch_state":          settingsRepo.saveBatchState(email, value as any); break;
    case "skill_plan":           skillRepo.savePlan(email, value as any); break;
    case "skill_status": {
      const statuses = value as Record<string, any>;
      for (const [name, status] of Object.entries(statuses)) {
        skillRepo.setStatus(email, name, status);
      }
      break;
    }
    case "automation_settings": settingsRepo.saveAutomationSettings(email, value as any); break;
  }
}
