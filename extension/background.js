// Talks to the person's own Career OS server. The page never sees the code or
// the address: it can only ask through fill.js, and which form it is comes from
// the browser (sender.url), not from the page.
const HOST = /^(job-boards|boards)(\.eu)?\.greenhouse\.io$/;

function formOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !HOST.test(u.hostname)) return null;
    const m = u.pathname.match(/^\/([\w-]+)\/jobs\/(\d+)/);
    if (m) return { board: m[1], job: m[2] };
    const board = u.searchParams.get("for"), job = u.searchParams.get("token");
    return u.pathname.startsWith("/embed/job_app") && board && job ? { board, job } : null;
  } catch { return null; }
}

async function ask(path, form) {
  const { server, code } = await chrome.storage.local.get(["server", "code"]);
  if (!server || !code) return { error: "not-connected" };
  const res = await fetch(`${server}/api/extension/${path}?board=${encodeURIComponent(form.board)}&job=${encodeURIComponent(form.job)}`, { headers: { Authorization: `Bearer ${code}` }, credentials: "omit", cache: "no-store" });
  return res.ok ? { res, server } : { error: res.status === 401 ? "not-connected" : `Your Career OS answered ${res.status}` };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const form = sender.id === chrome.runtime.id && sender.tab ? formOf(sender.url || "") : null;
  if (!form) return false;
  (async () => {
    try {
      if (msg.type === "plan") {
        const r = await ask("kit", form);
        return reply(r.error ? { error: r.error } : { plan: (await r.res.json()).plan });
      }
      if (msg.type === "resume") {
        const r = await ask("resume", form);
        if (r.error) return reply({ error: r.error });
        const bytes = new Uint8Array(await r.res.arrayBuffer());
        let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return reply({ base64: btoa(s) });
      }
      if (msg.type === "sent") {
        // Opens the job in Career OS, where the person says they applied. The extension cannot record it.
        const { server } = await chrome.storage.local.get("server");
        if (server) await chrome.tabs.create({ url: `${server}/application/?slug=${encodeURIComponent(String(msg.slug))}&sent=1` });
        return reply({ ok: true });
      }
      reply({ error: "unknown" });
    } catch { reply({ error: "Your Career OS could not be reached" }); }
  })();
  return true;
});
