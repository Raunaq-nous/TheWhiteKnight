// Fills a Greenhouse or Ashby form with the answers the person approved, then stops.
// There is no code here that submits a form or presses a submit button, and a
// test keeps it that way. A field that already has something in it is left alone.
(() => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const until = async (f, ms = 2500) => { for (const end = Date.now() + ms; Date.now() < end; await wait(50)) { const v = f(); if (v) return v; } return null; };
  const byId = id => document.getElementById(id);
  const same = (a, b) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();
  const digits = s => s.replace(/\D/g, "");

  function type(el, value, stay = false) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    if (!stay) el.blur();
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

  // ── Ashby ── every question sits in its own box, named by its field.
  const ashby = location.hostname === "jobs.ashbyhq.com";
  const TITLE = ".ashby-application-form-question-title";
  const boxes = () => [...document.querySelectorAll(".ashby-application-form-field-entry, fieldset")].filter(b => b.querySelector(TITLE));
  const idOf = b => b.dataset.fieldPath || b.querySelector(TITLE).getAttribute("for") || "";
  const boxOf = id => boxes().find(b => idOf(b) === id);
  const words = e => (e?.innerText ?? "").replace(/\s+/g, " ").trim();
  // The choices of a group with their words. Consent choices tucked under another question are not part of it.
  const choices = (b, kind) => [...b.querySelectorAll(`input[type=${kind}]`)].filter(i => i.id.includes("-labeled-")).map(i => ({ input: i, label: words(b.querySelector(`label[for="${CSS.escape(i.id)}"]`)) }));
  function kindOf(b) {
    if (b.querySelector(".ashby-application-form-input-yesno")) return "yesno";
    if (choices(b, "radio").length) return "radio";
    if (choices(b, "checkbox").length) return "checkbox";
    if (b.querySelector("input[type=file]")) return "file";
    if (b.querySelector("textarea")) return "long";
    if (b.querySelector("input[role=combobox]")) return "place";
    if (b.querySelector("input[type=date], [class*=datepicker i], [class*=dateinput i]")) return "date";
    if (b.querySelector("input[type=number]")) return "number";
    return b.querySelector("input[type=text], input[type=email], input[type=tel], input[type=url], input:not([type])") ? "text" : null;
  }
  function readAshby() {
    return boxes().flatMap(b => {
      const kind = kindOf(b), id = idOf(b), title = b.querySelector(TITLE);
      if (!kind || !id) return [];
      const options = kind === "yesno" ? ["Yes", "No"] : kind === "radio" || kind === "checkbox" ? choices(b, kind).map(c => c.label) : [];
      return [{ id, label: words(title), help: words(b.querySelector(".ashby-application-form-question-description")), required: /_required_/.test(title.className), type: { yesno: "one", radio: "one", checkbox: "many" }[kind] ?? kind, options: options.map(label => ({ label })) }];
    });
  }
  async function fillAshby(f) {
    const b = boxOf(f.id), kind = b && kindOf(b);
    if (!b || !kind) return "missed";
    if (kind === "yesno") {
      const all = [...b.querySelectorAll(".ashby-application-form-input-yesno > button[type=button][data-option]")], on = () => all.find(x => x.getAttribute("aria-pressed") === "true");
      if (on()) return same(on().textContent, f.answer) ? "filled" : "kept";
      const hit = all.filter(x => same(x.textContent, f.answer));
      if (hit.length === 1) hit[0].click();
      return await until(() => on() && same(on().textContent, f.answer), 1200) ? "filled" : "missed";
    }
    if (kind === "radio" || kind === "checkbox") {
      const all = choices(b, kind), want = [].concat(f.answer), hit = all.filter(c => want.some(w => same(w, c.label)));
      if (all.some(c => c.input.checked && !hit.includes(c))) return "kept";
      if (hit.length !== want.length) return "missed";
      for (const c of hit) if (!c.input.checked) { c.input.click(); await wait(40); }
      return hit.every(c => c.input.checked) ? "filled" : "missed";
    }
    if (kind === "place") {
      const box = () => b.querySelector("input[role=combobox]"), parts = String(f.answer).toLowerCase().split(/[,;]+/).map(x => x.trim()).filter(Boolean);
      if (box()?.value.trim()) return box().value.toLowerCase().includes(parts[0]) ? "filled" : "kept";
      // Ashby redraws the form while it saves the answers before this one, which empties a half-filled box: try again.
      for (let turn = 0; turn < 3 && box(); turn++) {
        await wait(700);
        type(box(), String(f.answer), true);
        // The suggestions arrive a moment later: wait for one that names every part of the answer.
        // Some forms offer only countries: then the country, word for word.
        const hit = await until(() => { const all = [...document.querySelectorAll("[role=option]")]; return all.find(o => parts.every(x => o.textContent.toLowerCase().includes(x))) ?? all.find(o => same(o.textContent, parts[parts.length - 1])); }, 3500);
        const chosen = hit && words(hit);
        if (hit) hit.click();
        if (hit && await until(() => same(box()?.value ?? words(b), chosen), 1500)) return "filled";
      }
      if (box()) type(box(), "");
      return "missed"; // typed words that are not a chosen place do not count on this form
    }
    const el = b.querySelector("textarea, input:not([type=radio], [type=checkbox], [type=file])");
    if (!el || kind === "date") return "missed";
    if (el.value.trim()) return el.value.trim() === String(f.answer).trim() ? "filled" : "kept";
    type(el, String(f.answer)); await wait(30);
    return el.value.trim() === String(f.answer).trim() ? "filled" : "missed";
  }

  // "filled", "kept" (something else was already there) or "missed".
  async function fillOne(f) {
    if (ashby) return fillAshby(f);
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
    const el = ashby ? boxOf(resume.field)?.querySelector("input[type=file]") : byId(resume.field);
    if (!el || el.type !== "file") return !ashby && document.body.innerText.includes(resume.fileName) ? "filled" : "missed";
    if (el.files.length) return "kept";
    const r = await chrome.runtime.sendMessage({ type: "resume" });
    if (!r?.base64) return "missed";
    const bytes = Uint8Array.from(atob(r.base64), c => c.charCodeAt(0)), dt = new DataTransfer();
    dt.items.add(new File([bytes], resume.fileName, { type: "application/pdf" }));
    el.files = dt.files;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    // Attached means the page shows the file in its own place and has not said that the upload failed.
    const failed = () => /failed to upload|upload failed|could(n't| not) (be )?upload/i.test(document.body.innerText);
    const shown = () => (ashby ? words(boxOf(resume.field)) : document.body.innerText).includes(resume.fileName);
    if (!await until(() => shown() || failed(), 8000) || failed()) return "missed";
    await wait(1500);
    return shown() && !failed() ? "filled" : "missed";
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
    if (!await until(() => document.readyState === "complete" && (ashby ? boxes().length > 1 : byId("first_name")), ashby ? 600000 : 30000)) return;
    const got = await chrome.runtime.sendMessage({ type: "plan" }).catch(() => null);
    if (!got || got.error === "not-connected") return;
    const ui = panel(), hide = () => ui.button("Hide", ui.close, true);
    if (got.error) return ui.show(node("h2", "Career OS"), node("p", got.error), hide());
    const plan = got.plan;
    if (!plan) {
      const again = () => ui.button("I have approved them", () => { ui.close(); void start(); });
      const waiting = () => ui.show(node("h2", "Now check your answers"), node("p", "Approve them in the Career OS tab, then come back here."), again(), hide());
      if (!ashby) return ui.show(node("h2", "No approved answers yet"), node("p", "Prepare and approve this form in Career OS, then come back here."), again(), hide());
      const questions = readAshby();
      const send = async b => {
        b.disabled = true; b.textContent = "Sending...";
        const r = await chrome.runtime.sendMessage({ type: "questions", questions }).catch(() => null);
        if (r?.ok) waiting(); else ui.show(node("h2", "That did not work"), node("p", r?.error === "not-connected" ? "Connect the extension again." : r?.error ?? "Your Career OS could not be reached."), hide());
      };
      return ui.show(node("h2", "Prepare my answers?"), node("p", `This sends the ${questions.length} questions on this form to your own Career OS. Nothing goes to the company.`), ui.button("Prepare my answers", send), again(), hide());
    }

    const fill = async b => {
      b.disabled = true; b.textContent = "Filling...";
      // Belt and braces: while filling, a form that tries to send itself is stopped.
      const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
      window.addEventListener("submit", stop, true);
      const done = [], kept = [], missed = [];
      const put = (label, r) => (r === "filled" ? done : r === "kept" ? kept : missed).push(label);
      for (const f of [...plan.fields].sort((x, y) => (x.type === "place") - (y.type === "place"))) put(f.label, await fillOne(f).catch(() => "missed"));
      if (plan.resume) put("Resume", await attach(plan.resume).catch(() => "missed"));
      window.removeEventListener("submit", stop, true);
      const parts = [node("h2", `${done.length} answers filled in`)];
      if (missed.length) parts.push(node("p", "I could not fill these. Please do them:"), list(missed));
      if (kept.length) parts.push(node("p", "These already had something in them, so I left them:"), list(kept));
      if (plan.yours.length) parts.push(node("p", "Only you can answer these:"), list(plan.yours));
      parts.push(node("p", "Read everything, check that your resume shows as attached, then press Submit yourself. Any questions about gender, race, disability or veteran status are yours and optional."));
      parts.push(ui.button("I have sent it", () => chrome.runtime.sendMessage({ type: "sent", slug: plan.slug })), hide());
      ui.show(...parts);
    };
    ui.show(node("h2", "Fill this form?"), node("p", `${plan.fields.length + (plan.resume ? 1 : 0)} answers you approved for ${plan.role} at ${plan.company}. ${plan.yours.length ? `${plan.yours.length} are left for you.` : ""}`),
      ...(ashby ? [node("p", "Ashby saves each answer and your resume with the company as they are filled in, before you press Submit.")] : []), ...(plan.aiRule ? [node("p", "This company has rules about using AI. Read them before you send this.")] : []), ui.button("Fill it in", fill), hide());
  }
  void start();
})();
