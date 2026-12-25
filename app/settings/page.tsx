"use client";

import { useState, useEffect } from "react";
import { Header, Footer, LookPicker } from "../components";
import { MODEL_OPTIONS, getModelSettings, saveModelSettings, ModelProvider } from "../../lib/model-settings";
import { INTEGRATION_OPTIONS, getIntegrationSettings, saveIntegrationSettings, IntegrationSettings } from "../../lib/integration-settings";

import Link from "next/link";
import { inviteLink } from "../../lib/invite";
import { LOOKS, type Look } from "../../lib/look";

type InviteCode = { code: string; used: boolean; usedBy: string | null; createdAt: string };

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

  useEffect(() => {
    const s = getModelSettings();
    setSelectedProvider(s.provider);
    if (s.apiKey) {
      setApiKeys(prev => ({ ...prev, [s.provider]: s.apiKey! }));
    }
    setIntegrations(getIntegrationSettings());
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

  const handleIntSave = () => {
    saveIntegrationSettings(integrations);
    setIntSaved(true);
    setTimeout(() => setIntSaved(false), 2000);
  };

  const selectedOption = MODEL_OPTIONS.find(o => o.provider === selectedProvider)!;

  const handleSave = () => {
    const apiKey = selectedOption.requiresKey ? apiKeys[selectedProvider] : undefined;
    saveModelSettings({ provider: selectedProvider, model: selectedOption.model, apiKey });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const keyMissing = selectedOption.requiresKey && !apiKeys[selectedProvider];

  return (
    <>
      <Header />
      <main className="page slim stack">
        <section className="panel pad stack tight">
          <h2>How should it look?</h2><p>Change it any time. Your jobs, book and profile stay the same.</p>
          <LookPicker />
        </section>

        <section className="panel pad stack">
          <div><h2>Who does the reading and writing?</h2><p style={{ marginTop: 10 }}>All AI calls run on the server. Your API key is sent with each request but never stored there. DeepSeek is included by default. Bring your own key for Claude or OpenAI.</p></div>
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
                      <p className="fine">Stored in your browser only. Sent with each AI request. Never kept on our servers.</p>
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

        <section className="panel pad stack">
          <div><h2>What else can it use?</h2><p style={{ marginTop: 10 }}>All optional. Keys for finding people (Exa, Apollo), sending email (Resend) and checking addresses (Hunter). They are stored only in your browser. The free tiers are enough for most people.</p></div>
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

        <section className="panel pad stack tight">
          <h2>Where is your data?</h2>
          <p>All your data (profile, applications, skill plans) is stored in this browser. Nothing is sent to a server except the content of each AI request.</p>
        </section>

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
                    <b className="grow">{ic.code}</b>
                    {ic.used ? <small>Used by {ic.usedBy}</small> : <button className="btn small" onClick={() => copyInviteLink(ic.code)}>{copiedCode === ic.code ? "Copied!" : "Copy link"}</button>}
                    <span className={`tag ${ic.used ? "" : "is-good"}`}>{ic.used ? "Used" : "Open"}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="fine">No invite codes yet. Generate one to invite someone.</p>}
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
