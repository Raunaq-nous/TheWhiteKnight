// Fills a Greenhouse form with the answers the person approved, then stops.
// There is no code here that submits a form or presses a submit button, and a
// test keeps it that way. A field that already has something in it is left alone.
(() => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 2500) => { for (const end = Date.now() + ms; Date.now() < end; await wait(50)) { const v = f(); if (v) return v; } return null; };
  const byId = id => document.getElementById(id);
  const same = (a, b) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
  const digits = s => s.replace(/\D/g, "");

  function type(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
  }
  const press = el => { for (const t of ["mousedown", "mouseup"]) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: 0 })); };

  // A drop-down: opens it, takes the option whose words are exactly the answer, or none.
  async function choose(el, answer) {
    const control = el.closest(".select__control");
    if (!control) return false;
    const shown = () => control.querySelector(".select__single-value")?.textContent ?? "";
    if (shown()) return same(shown(), answer);
    el.focus(); press(control);
    const list = await until(() => byId(`react-select-${el.id}-listbox`) ?? control.parentElement?.querySelector("[role=listbox]"));
    const hits = [...(list?.querySelectorAll("[role=option]") ?? [])].filter(o => same(o.textContent, answer));
    if (hits.length === 1) hits[0].click();
    else el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const ok = !!(hits.length === 1 && await until(() => same(shown(), answer), 1200));
    el.blur();
    return ok;
  }

  // "filled", "kept" (something else was already there) or "missed".
  async function fillOne(f) {
    if (f.type === "many") {
      const boxes = f.values.map(v => byId(`${f.id}_${v}`));
      if (!boxes.length || boxes.some(b => !b || b.type !== "checkbox")) return "missed";
      for (const b of boxes) if (!b.checked) b.click();
      return boxes.every(b => b.checked) ? "filled" : "missed";
    }
    const el = byId(f.id), answer = String(f.answer);
    if (!el || !("value" in el) || ["hidden", "submit", "button", "file"].includes(el.type)) return "missed";
    if (el.getAttribute("role") === "combobox") return f.type === "one" && await choose(el, answer) ? "filled" : "missed";
    const phone = el.type === "tel", equal = () => (phone ? digits(el.value).length > 5 && digits(answer).endsWith(digits(el.value).replace(/^0+/, "").slice(-8)) : el.value.trim() === answer.trim());
    if (el.value.trim() && !(phone && /^\+\d{0,4}$/.test(el.value.trim()))) return equal() ? "filled" : "kept";
    type(el, answer);
    await wait(phone ? 250 : 20);
    return equal() ? "filled" : "missed";
  }

  async function attach(resume) {
    const el = byId(resume.field);
    if (!el || el.type !== "file") return document.body.innerText.includes(resume.fileName) ? "filled" : "missed";
    if (el.files.length) return "kept";
    const r = await chrome.runtime.sendMessage({ type: "resume" });
    if (!r?.base64) return "missed";
    const bytes = Uint8Array.from(atob(r.base64), c => c.charCodeAt(0)), dt = new DataTransfer();
    dt.items.add(new File([bytes], resume.fileName, { type: "application/pdf" }));
    el.files = dt.files;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return await until(() => document.body.innerText.includes(resume.fileName), 6000) ? "filled" : "missed";
  }

  // ── The panel ── in a closed shadow root; only a real click by the person starts anything.
  const node = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  function panel() {
    const host = document.createElement("div"), root = host.attachShadow({ mode: "closed" });
    const css = node("style", `:host{all:initial}section{position:fixed;right:16px;bottom:16px;z-index:2147483647;width:min(340px,calc(100vw - 32px));max-height:70vh;overflow:auto;background:#fbfaff;color:#23123d;border:2px solid #23123d;border-radius:22px;padding:18px 20px;font:15px/1.45 system-ui,sans-serif;box-shadow:0 18px 40px -16px #0007;box-sizing:border-box}h2{font-size:19px;margin:0 0 6px}p{margin:0 0 10px}ul{margin:0 0 12px;padding-left:18px}button{font:600 15px system-ui,sans-serif;min-height:44px;padding:8px 18px;border-radius:22px;border:1.5px solid #23123d;background:#23123d;color:#fff;cursor:pointer;margin:0 6px 6px 0}button.plain{background:none;color:#23123d}button:disabled{opacity:.5}button:focus-visible{outline:3px solid #4a24a8;outline-offset:2px}`);
    const box = node("section"); box.setAttribute("role", "region"); box.setAttribute("aria-label", "Career OS"); box.setAttribute("aria-live", "polite");
    root.append(css, box);
    // Greenhouse rebuilds the whole page while it loads, which removes anything added to it: put the panel back.
    const stay = () => { if (!host.isConnected) document.documentElement.append(host); };
    stay(); const keeper = setInterval(stay, 400);
    const button = (label, act, plain) => { const b = node("button", label, plain ? "plain" : ""); b.addEventListener("click", e => { if (e.isTrusted) act(b); }); return b; };
    return { box, show: (...parts) => box.replaceChildren(...parts), button, close: () => { clearInterval(keeper); host.remove(); } };
  }
  const list = xs => { const u = node("ul"); for (const x of xs) u.append(node("li", x.length > 140 ? `${x.slice(0, 139)}…` : x)); return u; };

  async function start() {
    if (!await until(() => document.readyState === "complete" && byId("first_name"), 30000)) return;
    const got = await chrome.runtime.sendMessage({ type: "plan" }).catch(() => null);
    if (!got || got.error === "not-connected") return;
    const ui = panel(), hide = () => ui.button("Hide", ui.close, true);
    if (got.error) return ui.show(node("h2", "Career OS"), node("p", got.error), hide());
    const plan = got.plan;
    if (!plan) return ui.show(node("h2", "No approved answers yet"), node("p", "Prepare and approve this form in Career OS first, then reload this page."), hide());

    const fill = async b => {
      b.disabled = true; b.textContent = "Filling...";
      const done = [], kept = [], missed = [];
      const put = (label, r) => (r === "filled" ? done : r === "kept" ? kept : missed).push(label);
      if (plan.resume) put("Resume", await attach(plan.resume).catch(() => "missed"));
      for (const f of plan.fields) put(f.label, await fillOne(f).catch(() => "missed"));
      const parts = [node("h2", `${done.length} answers filled in`)];
      if (missed.length) parts.push(node("p", "I could not fill these. Please do them:"), list(missed));
      if (kept.length) parts.push(node("p", "These already had something in them, so I left them:"), list(kept));
      if (plan.yours.length) parts.push(node("p", "Only you can answer these:"), list(plan.yours));
      parts.push(node("p", "Read everything, then press Submit yourself. Any questions about gender, race, disability or veteran status are yours and optional."));
      parts.push(ui.button("I have sent it", () => chrome.runtime.sendMessage({ type: "sent", slug: plan.slug })), hide());
      ui.show(...parts);
    };
    ui.show(node("h2", "Fill this form?"), node("p", `${plan.fields.length + (plan.resume ? 1 : 0)} answers you approved for ${plan.role} at ${plan.company}. ${plan.yours.length ? `${plan.yours.length} are left for you.` : ""}`),
      ...(plan.aiRule ? [node("p", "This company has rules about using AI. Read them before you send this.")] : []), ui.button("Fill it in", fill), hide());
  }
  void start();
})();
