"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Header, Footer } from "../components";
import { MODEL_OPTIONS, getModelSettings, saveModelSettings, ModelProvider } from "../../lib/model-settings";
import { ModelGatewaySettings } from "../model-gateway-settings";
import { CareerTrackPicker } from "../career-track-picker";
import { INTEGRATION_OPTIONS, getIntegrationSettings, saveIntegrationSettings, IntegrationSettings } from "../../lib/integration-settings";
import {
  AutomationSettings,
  AutomationRunLog,
  AUTOMATION_SCHEDULE_LABELS,
  AUTOMATION_SCHEDULE_HOURS,
  DEFAULT_AUTOMATION_SETTINGS,
  MAX_JOBS_PER_RUN_CEILING,
  getAutomationSettings,
  saveAutomationSettings,
} from "../../lib/automation-settings";

type InviteCode = { code: string; used: boolean; usedBy: string | null; createdAt: string };
const LAST_BACKUP_KEY = "careeros_last_backup_at";

export default function SettingsPage() {
  const [selectedProvider, setSelectedProvider] = useState<ModelProvider>("together");
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({ anthropic: "", openai: "" });
  const [saved, setSaved] = useState(false);
  const [integrations, setIntegrations] = useState<IntegrationSettings>({});
  const [intSaved, setIntSaved] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [inviteCodes, setInviteCodes] = useState<InviteCode[]>([]);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [automation, setAutomation] = useState<AutomationSettings>(DEFAULT_AUTOMATION_SETTINGS);
  const [automationSaved, setAutomationSaved] = useState(false);
  const [automationRuns, setAutomationRuns] = useState<AutomationRunLog[]>([]);
  const [runningNow, setRunningNow] = useState(false);
  const [runNowResult, setRunNowResult] = useState<string | null>(null);

  useEffect(() => {
    const s = getModelSettings();
    setSelectedProvider(s.provider);
    if (s.apiKey) {
      setApiKeys(prev => ({ ...prev, [s.provider]: s.apiKey! }));
    }
    setIntegrations(getIntegrationSettings());
    setAutomation(getAutomationSettings());
    setLastBackup(localStorage.getItem(LAST_BACKUP_KEY));
    loadAutomationRuns();
    fetch("/api/auth/me").then(r => r.json()).then(d => {
      if (d.user?.isAdmin) {
        setIsAdmin(true);
        fetch("/api/admin/invite").then(r => r.json()).then(d2 => {
          if (d2.codes) setInviteCodes(d2.codes);
        }).catch(() => {});
      }
    }).catch(() => {});
  }, []);

  const handleGenerateInvite = async () => {
    setInviteLoading(true);
    setNewCode(null);
    try {
      const res = await fetch("/api/admin/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
      const data = await res.json();
      if (data.code) {
        setNewCode(data.code);
        setInviteCodes(prev => [{ code: data.code, used: false, usedBy: null, createdAt: new Date().toISOString() }, ...prev]);
      }
    } catch {
      /* ignore */
    } finally {
      setInviteLoading(false);
    }
  };

  const copyInviteLink = (code: string) => {
    const url = `${window.location.origin}/register?invite=${code}`;
    navigator.clipboard.writeText(url).then(() => { setCopiedCode(code); setTimeout(() => setCopiedCode(null), 2000); }).catch(() => {});
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch("/api/data/export", { credentials: "include" });
      if (!res.ok) { setImportStatus("Export failed: " + res.status); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.headers.get("content-disposition")?.match(/filename="(.+)"/)?.[1] ?? "careeros-export.json";
      a.click();
      URL.revokeObjectURL(url);
      const now = new Date().toISOString();
      localStorage.setItem(LAST_BACKUP_KEY, now);
      setLastBackup(now);
    } catch (e: any) {
      setImportStatus("Export error: " + e.message);
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async () => {
    if (!importFile) return;
    setImportStatus("Reading file...");
    try {
      const text = await importFile.text();
      const data = JSON.parse(text);
      const res = await fetch("/api/data/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ data, mode: importMode }),
      });
      const result = await res.json();
      if (!res.ok) { setImportStatus("Import failed: " + (result.error ?? res.status)); return; }
      setImportStatus(`Imported: ${result.imported?.applications ?? 0} applications, ${result.imported?.contacts ?? 0} contacts. Reload to see changes.`);
      setImportFile(null);
    } catch (e: any) {
      setImportStatus("Import error: " + e.message);
    }
  };

  const handleIntSave = () => {
    saveIntegrationSettings(integrations);
    setIntSaved(true);
    setTimeout(() => setIntSaved(false), 2000);
  };

  async function loadAutomationRuns() {
    try {
      const res = await fetch("/api/automation/runs", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.runs) setAutomationRuns(data.runs);
    } catch {
      /* best-effort */
    }
  }

  const handleAutomationSave = async () => {
    await saveAutomationSettings(automation);
    setAutomationSaved(true);
    setTimeout(() => setAutomationSaved(false), 2000);
  };

  const handleRunNow = async () => {
    setRunningNow(true);
    setRunNowResult(null);
    try {
      const res = await fetch("/api/automation/run", { method: "POST", credentials: "include" });
      const data = await res.json();
      if (!res.ok) {
        setRunNowResult(data.error ?? "Run failed");
      } else {
        const r = data.run;
        setRunNowResult(
          r.status === "skipped" ? `Skipped: ${r.reason}` :
          r.status === "error" ? `Error: ${r.reason ?? r.errors?.[0] ?? "unknown"}` :
          `Found ${r.jobsFound}, scored ${r.jobsScored}, staged ${r.jobsStaged} for approval, ${r.jobsSkippedDuplicate} already in pipeline.`
        );
        setAutomation(prev => ({ ...prev, lastRunAt: r.status === "ok" ? new Date().toISOString() : prev.lastRunAt }));
        await loadAutomationRuns();
      }
    } catch (e: any) {
      setRunNowResult(e.message ?? "Run failed");
    } finally {
      setRunningNow(false);
    }
  };

  const selectedOption = MODEL_OPTIONS.find(o => o.provider === selectedProvider)!;

  const handleSave = () => {
    const apiKey = selectedOption.requiresKey ? apiKeys[selectedProvider] : undefined;
    saveModelSettings({ provider: selectedProvider, model: selectedOption.model, apiKey });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <Header />
      <main className="container" style={{ paddingTop: 24, paddingBottom: 64, flex: 1, maxWidth: 700 }}>
        <div className="section-header">
          <span className="section-title">SETTINGS</span>
          <Link href="/" className="btn" style={{ textDecoration: "none" }}>BACK</Link>
        </div>

        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 24 }}>
          <div className="label" style={{ marginBottom: 16 }}>AI MODEL</div>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: 20, lineHeight: 1.5 }}>
            All AI calls run on the server — your API key is sent with each request but never stored server-side. A serverless Together model is included by default; bring your own key for Claude or OpenAI.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {MODEL_OPTIONS.map(opt => {
              const isSelected = selectedProvider === opt.provider;
              return (
                <div
                  key={opt.provider}
                  onClick={() => setSelectedProvider(opt.provider)}
                  style={{
                    border: `1px solid ${isSelected ? "var(--accent)" : "var(--border)"}`,
                    borderRadius: "var(--radius)",
                    padding: 16,
                    cursor: "pointer",
                    background: isSelected ? "color-mix(in srgb, var(--champagne) 4%, transparent)" : "var(--bg-primary)",
                    transition: "border-color 0.15s",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{
                        width: 14, height: 14, borderRadius: "50%",
                        border: `2px solid ${isSelected ? "var(--accent)" : "var(--border)"}`,
                        background: isSelected ? "var(--accent)" : "transparent",
                        flexShrink: 0,
                      }} />
                      <div>
                        <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.875rem", color: "var(--text-primary)" }}>{opt.label}</span>
                        <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.625rem", color: "var(--text-tertiary)", marginLeft: 8 }}>{opt.sublabel}</span>
                      </div>
                    </div>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.625rem", color: opt.requiresKey ? "var(--text-tertiary)" : "var(--success)" }}>
                      {opt.pricing}
                    </span>
                  </div>
                  <p style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginLeft: 24, lineHeight: 1.5 }}>
                    {opt.description}
                  </p>

                  {isSelected && opt.requiresKey && (
                    <div style={{ marginTop: 12, marginLeft: 24 }} onClick={e => e.stopPropagation()}>
                      <label className="label" style={{ display: "block", marginBottom: 6, fontSize: "0.625rem" }}>
                        API KEY
                        {" "}
                        <a href={opt.keyLink} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", textDecoration: "none" }}>
                          Get key →
                        </a>
                      </label>
                      <input
                        type="password"
                        value={apiKeys[opt.provider] || ""}
                        onChange={e => setApiKeys(prev => ({ ...prev, [opt.provider]: e.target.value }))}
                        placeholder={opt.keyPlaceholder}
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          background: "var(--bg-primary)",
                          border: "1px solid var(--border)",
                          color: "var(--text-primary)",
                          fontFamily: "var(--font-mono)",
                          fontSize: "0.75rem",
                          borderRadius: "var(--radius)",
                        }}
                      />
                      <p style={{ fontSize: "0.625rem", color: "var(--text-tertiary)", marginTop: 6, lineHeight: 1.4 }}>
                        Stored in your browser only. Sent with each AI request. Never persisted on our servers.
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: 24, display: "flex", gap: 16, alignItems: "center" }}>
            <button
              className="btn btn-primary"
              onClick={handleSave}
              disabled={selectedOption.requiresKey && !apiKeys[selectedProvider]}
              style={{ padding: "12px 24px" }}
            >
              SAVE SETTINGS
            </button>
            {saved && (
              <span style={{ color: "var(--success)", fontSize: "0.875rem", fontFamily: "var(--font-mono)" }}>
                SAVED
              </span>
            )}
            {selectedOption.requiresKey && !apiKeys[selectedProvider] && (
              <span style={{ color: "var(--text-tertiary)", fontSize: "0.75rem", fontFamily: "var(--font-mono)" }}>
                Enter API key to save
              </span>
            )}
          </div>
        </div>

        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 24 }}>
          <div className="label" style={{ marginBottom: 16 }}>MODEL GATEWAY</div>
          <ModelGatewaySettings />
        </div>

        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 24 }}>
          <div className="label" style={{ marginBottom: 16 }}>INTEGRATIONS</div>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: 20, lineHeight: 1.5 }}>
            Optional API keys for contact discovery (Exa, Apollo), email sending (Resend), email verification (Hunter) and the job-alert inbox. Keys are stored in your own CareerOS database, never in browser storage. Free tiers are sufficient for most users.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {INTEGRATION_OPTIONS.map(opt => (
              <div key={opt.id} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6, gap: 12 }}>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.8125rem", color: "var(--text-primary)" }}>{opt.label}</span>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.625rem", color: "var(--success)", whiteSpace: "nowrap" }}>{opt.pricing}</span>
                </div>
                <p style={{ fontSize: "0.7rem", color: "var(--text-secondary)", marginBottom: 8, lineHeight: 1.5 }}>{opt.description}</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {(opt as any).secondaryKeyField && (
                    <input
                      type="text"
                      value={(integrations[(opt as any).secondaryKeyField as keyof typeof integrations] as string) || ""}
                      onChange={e => setIntegrations(prev => ({ ...prev, [(opt as any).secondaryKeyField]: e.target.value }))}
                      placeholder={(opt as any).secondaryKeyPlaceholder}
                      style={{ width: "100%", padding: "6px 10px", background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.75rem", borderRadius: "var(--radius)" }}
                    />
                  )}
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="password"
                      value={(integrations[opt.keyField] as string) || ""}
                      onChange={e => setIntegrations(prev => ({ ...prev, [opt.keyField]: e.target.value }))}
                      placeholder={opt.keyPlaceholder}
                      style={{ flex: 1, padding: "6px 10px", background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.75rem", borderRadius: "var(--radius)" }}
                    />
                    <a href={opt.keyLink} target="_blank" rel="noopener noreferrer" style={{ fontSize: "0.625rem", color: "var(--accent)", textDecoration: "none", fontFamily: "var(--font-mono)", whiteSpace: "nowrap" }}>GET KEY →</a>
                  </div>
                </div>
              </div>
            ))}
            <div data-testid="imap-settings" style={{ border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 14 }}>
              <div className="label" style={{ marginBottom: 6 }}>JOB-ALERT INBOX (IMAP, READ-ONLY)</div>
              <p style={{ fontSize: "0.7rem", color: "var(--text-secondary)", marginBottom: 8, lineHeight: 1.5 }}>
                Autopilot reads alert emails from LinkedIn, Naukri, iimjobs, Instahyre, Cutshort, Wellfound, Bayt, GulfTalent and Naukrigulf. Those portals are never fetched: each job is looked up on the company&apos;s own careers board. The folder is opened read-only. Use an app password, and a dedicated folder if you can.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 8 }}>
                {([
                  ["imapHost", "imap.gmail.com", "text"], ["imapPort", "993", "number"], ["imapFolder", "INBOX", "text"],
                  ["imapUser", "you@example.com", "text"], ["imapPassword", "App password", "password"],
                ] as const).map(([field, placeholder, type]) => (
                  <input
                    key={field}
                    type={type}
                    value={(integrations[field] as string | number | undefined) ?? ""}
                    onChange={e => setIntegrations(prev => ({ ...prev, [field]: field === "imapPort" ? (e.target.value ? Number(e.target.value) : undefined) : e.target.value }))}
                    placeholder={placeholder}
                    style={{ padding: "6px 10px", background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.75rem", borderRadius: "var(--radius)" }}
                  />
                ))}
              </div>
            </div>
            <SourceStatus />
            <div style={{ borderTop: "1px solid var(--border-light)", paddingTop: 14 }}>
              <div className="label" style={{ marginBottom: 8 }}>SENDER IDENTITY (FOR EMAIL SEND)</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input
                  type="text"
                  value={integrations.senderName || ""}
                  onChange={e => setIntegrations(prev => ({ ...prev, senderName: e.target.value }))}
                  placeholder="Your Name"
                  style={{ padding: "6px 10px", background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.75rem", borderRadius: "var(--radius)" }}
                />
                <input
                  type="email"
                  value={integrations.senderEmail || ""}
                  onChange={e => setIntegrations(prev => ({ ...prev, senderEmail: e.target.value }))}
                  placeholder="you@yourdomain.com (verified in Resend)"
                  style={{ padding: "6px 10px", background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.75rem", borderRadius: "var(--radius)" }}
                />
              </div>
              <p style={{ fontSize: "0.625rem", color: "var(--text-tertiary)", marginTop: 6, lineHeight: 1.4 }}>
                Sender domain must be verified in Resend. Verify at resend.com/domains before sending.
              </p>
            </div>
          </div>
          <div style={{ marginTop: 20, display: "flex", gap: 12, alignItems: "center" }}>
            <button className="btn btn-primary" onClick={handleIntSave} style={{ padding: "10px 20px" }}>SAVE INTEGRATIONS</button>
            {intSaved && <span style={{ color: "var(--success)", fontSize: "0.75rem", fontFamily: "var(--font-mono)" }}>SAVED</span>}
          </div>
        </div>

        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: 24 }}>
          <div className="label" style={{ marginBottom: 16 }}>AUTOMATION</div>
          <div style={{ marginBottom: 16 }}>
            <div className="label" style={{ marginBottom: 8 }}>CAREER TRACKS TO SCAN FOR</div>
            <CareerTrackPicker />
          </div>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", marginBottom: 20, lineHeight: 1.5 }}>
            On a schedule, scans your enabled target companies (see the Companies page) for new postings, scores each against your profile, drafts a cover letter for good-fit jobs, and stages them in your approval queue. It never sends or submits anything — every staged job waits for your review at /approvals, exactly like manual scoring does.
          </p>

          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.8125rem", fontFamily: "var(--font-mono)" }}>
              <input
                type="checkbox"
                checked={automation.enabled}
                onChange={e => setAutomation(prev => ({ ...prev, enabled: e.target.checked }))}
              />
              Enable scheduled automation
            </label>
          </div>

          <div style={{ marginBottom: 16 }}>
            <div className="label" style={{ marginBottom: 8 }}>SCHEDULE</div>
            <select
              value={automation.schedule}
              onChange={e => setAutomation(prev => ({ ...prev, schedule: e.target.value as AutomationSettings["schedule"] }))}
              style={{ padding: "6px 10px", background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.75rem", borderRadius: "var(--radius)" }}
            >
              {(Object.keys(AUTOMATION_SCHEDULE_HOURS) as AutomationSettings["schedule"][]).map(s => (
                <option key={s} value={s}>{AUTOMATION_SCHEDULE_LABELS[s]}</option>
              ))}
            </select>
            <p style={{ fontSize: "0.625rem", color: "var(--text-tertiary)", marginTop: 6, lineHeight: 1.4 }}>
              A server cron pings this app frequently; this schedule controls how often it actually runs. Target companies come from the Companies page — enable/disable them there.
            </p>
          </div>

          <div style={{ marginBottom: 16 }}>
            <div className="label" style={{ marginBottom: 8 }}>MAX NEW JOBS SCORED PER RUN</div>
            <input
              type="number"
              min={1}
              max={MAX_JOBS_PER_RUN_CEILING}
              value={automation.maxJobsPerRun}
              onChange={e => setAutomation(prev => ({ ...prev, maxJobsPerRun: Math.max(1, Math.min(MAX_JOBS_PER_RUN_CEILING, parseInt(e.target.value, 10) || 1)) }))}
              style={{ width: 80, padding: "6px 10px", background: "var(--bg-primary)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-mono)", fontSize: "0.75rem", borderRadius: "var(--radius)" }}
            />
            <p style={{ fontSize: "0.625rem", color: "var(--text-tertiary)", marginTop: 6, lineHeight: 1.4 }}>
              Caps how many new postings get scored (and, for good-fit ones, drafted) in a single run, to respect API rate limits and keep each run fast. Anything beyond the cap isn't lost — it's picked up automatically on the next run. Small batches keep a run finishing well inside the cron HTTP timeout — hard ceiling of {MAX_JOBS_PER_RUN_CEILING} regardless of what's entered here.
            </p>
          </div>

          <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
            <button className="btn btn-primary" onClick={handleAutomationSave} style={{ padding: "10px 20px" }}>SAVE AUTOMATION SETTINGS</button>
            {automationSaved && <span style={{ color: "var(--success)", fontSize: "0.75rem", fontFamily: "var(--font-mono)" }}>SAVED</span>}
          </div>

          <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12, borderTop: "1px solid var(--border-light)", paddingTop: 16 }}>
            <button className="btn" onClick={handleRunNow} disabled={runningNow} style={{ padding: "8px 16px", fontSize: "0.75rem" }}>
              {runningNow ? "RUNNING..." : "RUN NOW"}
            </button>
            {automation.lastRunAt && (
              <span style={{ fontSize: "0.6875rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)" }}>
                Last run: {new Date(automation.lastRunAt).toLocaleString()}
              </span>
            )}
          </div>
          {runNowResult && (
            <p style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginBottom: 12, fontFamily: "var(--font-mono)" }}>{runNowResult}</p>
          )}

          {automationRuns.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div className="label" style={{ marginBottom: 8 }}>RECENT RUNS</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {automationRuns.slice(0, 10).map(run => (
                  <div key={run.id} style={{ fontSize: "0.6875rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)", display: "flex", justifyContent: "space-between", gap: 8, borderBottom: "1px solid var(--border-light)", paddingBottom: 4 }}>
                    <span style={{ color: run.status === "ok" ? "var(--success)" : run.status === "error" ? "var(--error, #e55)" : "var(--text-tertiary)" }}>
                      {run.status.toUpperCase()}
                    </span>
                    <span>{new Date(run.startedAt).toLocaleString()}</span>
                    <span title={(run.filteredOut ?? []).map(f => `[${f.stage}] ${f.title}: ${f.reason}`).join("\n")}>
                      {run.status === "ok"
                        ? `fetched ${run.jobsFetched ?? "?"} → keyword ${run.jobsFound} → recency ${run.jobsAfterRecencyFilter ?? run.jobsFound} → location ${run.jobsAfterLocationFilter ?? run.jobsFound} → dedup ${run.jobsAfterLocationFilter !== undefined ? run.jobsAfterLocationFilter - run.jobsSkippedDuplicate : run.jobsFound - run.jobsSkippedDuplicate} → scored ${run.jobsScored} → staged ${run.jobsStaged}`
                        : run.reason ?? ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginBottom: isAdmin ? 24 : 0 }}>
          <div className="label" style={{ marginBottom: 12 }}>DATA</div>
          <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", lineHeight: 1.5 }}>
            All your data (profile, applications, skill plans) is stored in your browser's local storage. Nothing is sent to a server except the content of each AI request.
          </p>
        </div>

        {isAdmin && (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div>
                <div className="label">INVITE CODES</div>
                <div style={{ fontSize: "0.7rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", marginTop: 2 }}>ADMIN ONLY</div>
              </div>
              <button className="btn btn-primary" onClick={handleGenerateInvite} disabled={inviteLoading} style={{ padding: "8px 16px" }}>
                {inviteLoading ? "GENERATING..." : "GENERATE INVITE"}
              </button>
            </div>

            {newCode && (
              <div style={{ background: "rgba(0,200,100,0.08)", border: "1px solid var(--success)", borderRadius: "var(--radius)", padding: "12px 16px", marginBottom: 16 }}>
                <div className="label" style={{ fontSize: "0.625rem", color: "var(--success)", marginBottom: 4 }}>NEW INVITE CODE GENERATED</div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: "1.25rem", color: "var(--success)", letterSpacing: "0.15em", marginBottom: 8 }}>{newCode}</div>
                <button className="btn" style={{ fontSize: "0.625rem", padding: "4px 10px", borderColor: "var(--success)", color: "var(--success)" }} onClick={() => copyInviteLink(newCode)}>
                  {copiedCode === newCode ? "COPIED!" : "COPY INVITE LINK"}
                </button>
                <div style={{ fontSize: "0.625rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", marginTop: 6 }}>
                  Link: {typeof window !== "undefined" ? window.location.origin : ""}/register?invite={newCode}
                </div>
              </div>
            )}

            <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)", marginBottom: 10, lineHeight: 1.5 }}>
              Share the invite link with the person you want to invite. They use it to register at <code style={{ background: "var(--bg-primary)", padding: "1px 4px", fontSize: "0.7rem" }}>/register</code>. Each code can only be used once.
            </div>

            {inviteCodes.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {inviteCodes.map(ic => (
                  <div key={ic.code} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", background: "var(--bg-primary)", borderRadius: "var(--radius)", border: "1px solid var(--border-light)" }}>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.875rem", letterSpacing: "0.1em", color: ic.used ? "var(--text-tertiary)" : "var(--text-primary)", flex: 1 }}>{ic.code}</span>
                    {ic.used ? (
                      <span style={{ fontSize: "0.625rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)" }}>USED by {ic.usedBy}</span>
                    ) : (
                      <button className="btn" style={{ fontSize: "0.5rem", padding: "3px 8px" }} onClick={() => copyInviteLink(ic.code)}>
                        {copiedCode === ic.code ? "COPIED!" : "COPY LINK"}
                      </button>
                    )}
                    <span style={{ fontSize: "0.5rem", color: ic.used ? "var(--error)" : "var(--success)", fontFamily: "var(--font-mono)", textTransform: "uppercase" }}>{ic.used ? "USED" : "OPEN"}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", fontSize: "0.75rem" }}>NO INVITE CODES YET. GENERATE ONE TO INVITE A USER.</p>
            )}
          </div>
        )}

        {/* Export / Import */}
        <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 24, marginTop: 24 }}>
          <div className="label" style={{ marginBottom: 16 }}>DATA EXPORT / IMPORT</div>

          {/* Backup reminder */}
          {lastBackup ? (
            <div style={{ fontSize: "0.625rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", marginBottom: 12 }}>
              Last export: {new Date(lastBackup).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
            </div>
          ) : (
            <div style={{ background: "color-mix(in srgb, var(--champagne) 8%, transparent)", border: "1px solid color-mix(in srgb, var(--champagne) 30%, transparent)", borderRadius: "var(--radius)", padding: "8px 12px", marginBottom: 12, fontSize: "0.625rem", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
              No export on record. Export a backup so you can restore data if needed.
            </div>
          )}

          <button
            className="btn btn-primary"
            style={{ marginBottom: 20 }}
            onClick={handleExport}
            disabled={exporting}
          >
            {exporting ? "EXPORTING..." : "EXPORT ALL DATA"}
          </button>

          <div className="label" style={{ fontSize: "0.5625rem", marginBottom: 8 }}>IMPORT FROM JSON BACKUP</div>
          <div style={{ fontSize: "0.625rem", color: "var(--text-tertiary)", fontFamily: "var(--font-mono)", marginBottom: 8, lineHeight: 1.5 }}>
            Merge: adds/updates records; safe to re-run. Replace: wipes all data first, then restores.<br />
            Note: cross-origin migration (e.g. Vercel demo to local) requires export then import — localStorage auto-migration only works same-origin.
          </div>

          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            {(["merge", "replace"] as const).map(m => (
              <button key={m} className={`btn${importMode === m ? " btn-primary" : ""}`}
                style={{ fontSize: "0.5rem", padding: "3px 10px" }}
                onClick={() => setImportMode(m)}>
                {m.toUpperCase()}
              </button>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="file"
              accept=".json"
              onChange={e => setImportFile(e.target.files?.[0] ?? null)}
              style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", color: "var(--text-primary)", flex: 1 }}
            />
            <button
              className="btn"
              style={{ fontSize: "0.625rem", padding: "6px 12px" }}
              disabled={!importFile}
              onClick={handleImport}
            >
              IMPORT
            </button>
          </div>

          {importStatus && (
            <div style={{ marginTop: 10, fontSize: "0.625rem", fontFamily: "var(--font-mono)", color: importStatus.startsWith("Import") && !importStatus.includes("failed") && !importStatus.includes("error") ? "var(--success)" : "var(--error)" }}>
              {importStatus}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}

// Which job-source keys the server has (names only, never values) and each
// keyed source's monthly budget usage.
function SourceStatus() {
  type Health = { key: string; label: string; consecutiveFailures: number; lastError: string | null; lastFailedAt: string | null; pausedAt: string | null };
  const [data, setData] = useState<{ sources: { source: string; label: string; envKey?: string; keySet: boolean; used: number; cap: number | null }[]; health?: Health[]; pauseAfter?: number } | null>(null);
  const load = () => fetch("/api/sources").then(r => (r.ok ? r.json() : null)).then(setData).catch(() => {});
  useEffect(() => { load(); }, []);
  if (!data) return null;
  const resume = async (key: string) => {
    await fetch("/api/sources", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resume: key }) }).catch(() => {});
    load();
  };
  const paused = (data.health ?? []).filter(h => h.pausedAt);
  const failing = (data.health ?? []).filter(h => !h.pausedAt);
  return (
    <div data-testid="source-status" style={{ border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 14, fontFamily: "var(--font-mono)", fontSize: "0.7rem" }}>
      <div className="label" style={{ marginBottom: 6 }}>JOB SOURCES</div>
      {paused.length > 0 && (
        <div style={{ marginBottom: 8 }}>
          <div className="label" style={{ fontSize: "0.5625rem", color: "var(--error, #e55)", marginBottom: 4 }}>PAUSED (FAILED {data.pauseAfter ?? 3} RUNS IN A ROW; SKIPPED UNTIL RESUMED)</div>
          {paused.map(h => (
            <div key={h.key} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 2 }}>
              <span style={{ flex: 1, color: "var(--text-secondary)" }}>{h.label}: paused {h.pausedAt?.split("T")[0]}; last error: {h.lastError ?? "unknown"}</span>
              <button className="btn" style={{ fontSize: "0.5625rem", padding: "2px 8px" }} onClick={() => resume(h.key)}>RESUME</button>
            </div>
          ))}
        </div>
      )}
      {failing.map(h => (
        <div key={h.key} style={{ color: "var(--accent)" }}>{h.label}: {h.consecutiveFailures} failed run(s) in a row; last error: {h.lastError ?? "unknown"}</div>
      ))}
      <div className="label" style={{ margin: "8px 0 6px", fontSize: "0.5625rem" }}>KEYS (SERVER ENV) AND MONTHLY BUDGETS</div>
      {data.sources.map(s => (
        <div key={s.source} style={{ color: s.keySet ? "var(--text-secondary)" : "var(--text-tertiary)" }}>
          {s.label}: {s.envKey ? `${s.envKey} ${s.keySet ? "set" : "not set"}` : "user keys"} · {s.used}/{s.cap ?? "unlimited"} calls this month
        </div>
      ))}
    </div>
  );
}
