"use client";

import { AccountBox } from "../account-box";
import { GmailBox } from "../gmail-box";
import { useState, useEffect } from "react";
import Link from "next/link";
import { Header, Footer, LookPicker } from "../components";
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

import { inviteLink } from "../../lib/invite";
import { LOOKS, type Look } from "../../lib/look";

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
  const [inviteFor, setInviteFor] = useState("");
  const [inviteLook, setInviteLook] = useState<Look>("climb");
  const [inviteFrom, setInviteFrom] = useState("");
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
    const url = inviteLink(window.location.origin, code, code === newCode ? inviteFor : "", inviteFrom, inviteLook);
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

  const keyMissing = selectedOption.requiresKey && !apiKeys[selectedProvider];

  const advanced = (
    <>
        <section className="panel pad stack">
          <div><h2>What else can it use?</h2><p style={{ marginTop: 10 }}>All optional. Keys for finding people (Exa, Apollo), sending email (Resend) and checking addresses (Hunter). They are kept in the app's own database, never in this browser. If you add none, the search still works.</p></div>
          <ul className="rows">
            {INTEGRATION_OPTIONS.map(opt => (
              <li key={opt.id}>
                <div className="grow stack tight">
                  <div className="line apart"><h3>{opt.label}</h3><span className="tag">{opt.pricing}</span></div>
                  <p>{opt.description}</p>
                  {(opt as any).secondaryKeyField && (
                    <input type="text" aria-label={`${opt.label}, ${(opt as any).secondaryKeyPlaceholder}`} value={(integrations[(opt as any).secondaryKeyField as keyof typeof integrations] as string) || ""}
                      onChange={e => setIntegrations(prev => ({ ...prev, [(opt as any).secondaryKeyField]: e.target.value }))} placeholder={(opt as any).secondaryKeyPlaceholder} />
                  )}
                  <div className="line">
                    <input className="grow" type="password" aria-label={`${opt.label} key`} value={(integrations[opt.keyField] as string) || ""} onChange={e => setIntegrations(prev => ({ ...prev, [opt.keyField]: e.target.value }))} placeholder={opt.keyPlaceholder} />
                    <a href={opt.keyLink} target="_blank" rel="noopener noreferrer">Get a key</a>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <details className="well"><summary>Read my job-alert emails</summary>
            <div className="stack tight" data-testid="imap-settings" style={{ marginTop: 12 }}>
              <p className="fine">It reads alert emails from LinkedIn, Naukri, iimjobs, Instahyre, Cutshort, Wellfound, Bayt, GulfTalent and Naukrigulf, and looks each job up on the company&apos;s own careers page. It can read the folder, never change it. Use an app password, and a separate folder if you can.</p>
              <div className="two">
                {([["imapHost", "Mail server", "imap.gmail.com", "text"], ["imapPort", "Port", "993", "number"], ["imapFolder", "Folder", "INBOX", "text"], ["imapUser", "Address", "you@example.com", "text"], ["imapPassword", "App password", "", "password"]] as const).map(([field, label, placeholder, type]) => (
                  <label className="field" key={field}><span>{label}</span><input type={type} value={(integrations[field] as string | number | undefined) ?? ""} onChange={e => setIntegrations(prev => ({ ...prev, [field]: field === "imapPort" ? (e.target.value ? Number(e.target.value) : undefined) : e.target.value }))} placeholder={placeholder} /></label>
                ))}
              </div>
            </div>
          </details>
          {isAdmin && <SourceStatus />}
          <div className="well stack tight">
            <h3>Who is the email from?</h3>
            <div className="two">
              <label className="field"><span>Your name</span><input type="text" value={integrations.senderName || ""} onChange={e => setIntegrations(prev => ({ ...prev, senderName: e.target.value }))} /></label>
              <label className="field"><span>Your address <small>(verified in Resend)</small></span><input type="email" value={integrations.senderEmail || ""} onChange={e => setIntegrations(prev => ({ ...prev, senderEmail: e.target.value }))} placeholder="you@yourdomain.com" /></label>
            </div>
            <p className="fine">The domain must be verified in Resend. Verify it at resend.com/domains before sending.</p>
          </div>
          <div className="line"><button className="btn main" onClick={handleIntSave}>Save integrations</button>{intSaved && <span className="is-good" role="status">Saved</span>}</div>
        </section>

        <section className="panel pad stack">
          <div><h2>The extra scan</h2><p style={{ marginTop: 10 }}>The list on <Link href="/today/">Today</Link> runs every morning by itself. This adds what your job-alert emails and other sources bring, scores it, and puts good ones under To approve. It never sends or submits anything.</p></div>
          {isAdmin && <div className="field"><b>Kinds of work to look for</b><CareerTrackPicker /></div>}
          <label className="check"><input type="checkbox" checked={automation.enabled} onChange={e => setAutomation(prev => ({ ...prev, enabled: e.target.checked }))} />Run it on a schedule</label>
          <div className="two">
            <label className="field"><span>How often</span><select value={automation.schedule} onChange={e => setAutomation(prev => ({ ...prev, schedule: e.target.value as AutomationSettings["schedule"] }))}>{(Object.keys(AUTOMATION_SCHEDULE_HOURS) as AutomationSettings["schedule"][]).map(s => <option key={s} value={s}>{AUTOMATION_SCHEDULE_LABELS[s]}</option>)}</select></label>
            <label className="field"><span>New jobs to score each time <small>(at most {MAX_JOBS_PER_RUN_CEILING})</small></span><input type="number" min={1} max={MAX_JOBS_PER_RUN_CEILING} value={automation.maxJobsPerRun} onChange={e => setAutomation(prev => ({ ...prev, maxJobsPerRun: Math.max(1, Math.min(MAX_JOBS_PER_RUN_CEILING, parseInt(e.target.value, 10) || 1)) }))} /></label>
          </div>
          <div className="line">
            <button className="btn main" onClick={handleAutomationSave}>Save</button>
            <button className="btn" onClick={handleRunNow} disabled={runningNow}>{runningNow ? "Running..." : "Run it now"}</button>
            {automationSaved && <span className="is-good" role="status">Saved</span>}
            {automation.lastRunAt && <small>Last run {new Date(automation.lastRunAt).toLocaleString()}</small>}
          </div>
          {runNowResult && <p className="say" role="status">{runNowResult}</p>}
          {automationRuns.length > 0 && <details><summary>Recent runs</summary><ul className="rows" style={{ marginTop: 12 }}>{automationRuns.slice(0, 10).map(run => (
            <li key={run.id}><span className={`tag ${run.status === "ok" ? "is-good" : run.status === "error" ? "is-bad" : ""}`}>{run.status}</span>
              <span className="grow" title={(run.filteredOut ?? []).map(f => `[${f.stage}] ${f.title}: ${f.reason}`).join("\n")}>{run.status === "ok" ? `${run.jobsFetched ?? "?"} read, ${run.jobsFound} matched, ${run.jobsAfterRecencyFilter ?? run.jobsFound} recent, ${run.jobsAfterLocationFilter ?? run.jobsFound} in your places, ${run.jobsSkippedDuplicate} already saved, ${run.jobsScored} scored, ${run.jobsStaged} to approve` : run.reason ?? ""}</span>
              <small>{new Date(run.startedAt).toLocaleString()}</small></li>))}</ul></details>}
        </section>
    </>
  );

  return (
    <>
      <Header />
      <main className="page slim stack">
        <section className="panel pad stack tight"><h2>How should it look?</h2><p>Change it any time. Your jobs, book and profile stay the same.</p><LookPicker /></section>
        {isAdmin && <><section className="panel pad stack">
          <div><h2>Who does the reading and writing?</h2><p style={{ marginTop: 10 }}>All AI calls run on the server. A model is included. Bring your own key only if you want Claude or OpenAI.</p></div>
          <div className="stack tight" role="radiogroup" aria-label="AI model">
            {MODEL_OPTIONS.map(opt => {
              const isSelected = selectedProvider === opt.provider;
              return (
                <div key={opt.provider} className={`well stack tight${isSelected ? " picked" : ""}`}>
                  <label className="line start turn" style={{ cursor: "pointer", gap: 15 }}>
                    <input type="radio" name="model" checked={isSelected} onChange={() => setSelectedProvider(opt.provider)} style={{ marginTop: 3 }} />
                    <span className="grow"><b>{opt.label}</b> <small>{opt.sublabel}</small><br />{opt.description}</span>
                    <span className="tag">{opt.pricing}</span>
                  </label>
                  {isSelected && opt.requiresKey && (
                    <div className="field">
                      <div className="line apart"><label htmlFor="key"><b>API key</b></label><a href={opt.keyLink} target="_blank" rel="noopener noreferrer">Get a key</a></div>
                      <input id="key" type="password" value={apiKeys[opt.provider] || ""} onChange={e => setApiKeys(prev => ({ ...prev, [opt.provider]: e.target.value }))} placeholder={opt.keyPlaceholder} />
                      <p className="fine">Kept in the app's own database, not in this browser.</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="line">
            <button className="btn main" onClick={handleSave} disabled={keyMissing}>Save settings</button>
            {saved && <span className="is-good" role="status">Saved</span>}
            {keyMissing && <span>Enter an API key to save</span>}
          </div>
        </section>

        <section className="panel pad stack"><h2>Which model does what?</h2><ModelGatewaySettings /></section></>}

        <AccountBox />

        <GmailBox />

        {isAdmin ? advanced : <details className="panel"><summary>Extra services and scans. You do not need any of these.</summary><div className="stack" style={{ marginTop: 18 }}>{advanced}</div></details>}

        {isAdmin && (
          <section className="panel pad stack">
            <div><h2>Invite someone</h2><p style={{ marginTop: 10 }}>They get a page made for them: what this is, things to try, and a button to come in. Each invite works once.</p></div>
            <div className="two">
              <label className="field"><span>Who is it for? <small>(first name)</small></span><input value={inviteFor} maxLength={30} onChange={e => setInviteFor(e.target.value)} placeholder="Maya" /></label>
              <label className="field"><span>Who is it from? <small>(your name)</small></span><input value={inviteFrom} maxLength={30} onChange={e => setInviteFrom(e.target.value)} /></label>
              <label className="field"><span>Which look do they see first?</span><select value={inviteLook} onChange={e => setInviteLook(e.target.value as Look)}>{LOOKS.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            </div>
            <div className="line"><button className="btn main" onClick={handleGenerateInvite} disabled={inviteLoading}>{inviteLoading ? "Generating..." : "Generate invite"}</button><small>Only you, the owner, can do this.</small></div>
            {newCode && (
              <div className="say good stack tight" role="status">
                <p>New invite code generated</p>
                <h3>{newCode}</h3>
                <p><button className="btn small" onClick={() => copyInviteLink(newCode)}>{copiedCode === newCode ? "Copied!" : "Copy invite link"}</button> <Link className="btn small" target="_blank" href={inviteLink("", newCode, inviteFor, inviteFrom, inviteLook)}>See the page they get</Link></p>
                <small style={{ wordBreak: "break-all" }}>Link: {inviteLink(typeof window !== "undefined" ? window.location.origin : "", newCode, inviteFor, inviteFrom, inviteLook)}</small>
              </div>
            )}
            <h3>Invites so far</h3>
            {inviteCodes.length > 0 ? (
              <ul className="rows">
                {inviteCodes.map(ic => (
                  <li key={ic.code} style={{ alignItems: "center" }}>
                    <b className="grow" style={{ flexBasis: 120 }}>{ic.code}</b>
                    {ic.used ? <small>Used by {ic.usedBy}</small> : <button className="btn small" onClick={() => copyInviteLink(ic.code)}>{copiedCode === ic.code ? "Copied!" : "Copy link"}</button>}
                    <span className={`tag ${ic.used ? "" : "is-good"}`}>{ic.used ? "Used" : "Open"}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="fine">No invite codes yet. Generate one to invite someone.</p>}
          </section>
        )}

        <section className="panel pad stack">
          <div><h2>Your backup</h2><p style={{ marginTop: 10 }}>{lastBackup ? `Last saved ${new Date(lastBackup).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}.` : "You have not saved a backup yet."}</p></div>
          <div className="line"><button className="btn main" onClick={handleExport} disabled={exporting}>{exporting ? "Saving..." : "Save all my data"}</button></div>
          <details><summary>Bring a backup in</summary>
            <div className="stack tight" style={{ marginTop: 12 }}>
              <div className="chips">{([["merge", "Add to what is here"], ["replace", "Replace everything here"]] as const).map(([m, l]) => <button key={m} className="chip" aria-pressed={importMode === m} onClick={() => setImportMode(m)}>{l}</button>)}</div>
              <div className="line"><input className="grow" type="file" accept=".json" aria-label="Backup file" onChange={e => setImportFile(e.target.files?.[0] ?? null)} /><button className="btn" disabled={!importFile} onClick={handleImport}>Bring it in</button></div>
            </div>
          </details>
          {importStatus && <p role="status" className={/failed|error/i.test(importStatus) ? "is-bad" : "is-good"}>{importStatus}</p>}
        </section>
      </main>
      <Footer />
    </>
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
    <div data-testid="source-status" style={{ border: "1px solid var(--border)", borderRadius: "var(--radius)", padding: 14, fontFamily: "var(--font-mono)", fontSize: "0.9rem" }}>
      <div className="label" style={{ marginBottom: 6 }}>Job sources</div>
      {paused.length > 0 && (
        <div style={{ marginBottom: 8 }}>
          <div className="label" style={{ fontSize: "0.9rem", color: "var(--error, #e55)", marginBottom: 4 }}>Paused (failed {data.pauseAfter ?? 3} RUNS IN A ROW; SKIPPED UNTIL RESUMED)</div>
          {paused.map(h => (
            <div key={h.key} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 2 }}>
              <span style={{ flex: 1, color: "var(--text-secondary)" }}>{h.label}: paused {h.pausedAt?.split("T")[0]}; last error: {h.lastError ?? "unknown"}</span>
              <button className="btn small" onClick={() => resume(h.key)}>Resume</button>
            </div>
          ))}
        </div>
      )}
      {failing.map(h => (
        <div key={h.key} style={{ color: "var(--accent)" }}>{h.label}: {h.consecutiveFailures} failed run(s) in a row; last error: {h.lastError ?? "unknown"}</div>
      ))}
      <div className="label" style={{ margin: "8px 0 6px", fontSize: "0.9rem" }}>Keys (server env) and monthly budgets</div>
      {data.sources.map(s => (
        <div key={s.source} style={{ color: s.keySet ? "var(--text-secondary)" : "var(--text-tertiary)" }}>
          {s.label}: {s.envKey ? `${s.envKey} ${s.keySet ? "set" : "not set"}` : "user keys"} · {s.used}/{s.cap ?? "unlimited"} calls this month
        </div>
      ))}
    </div>
  );
}
