// The code is "address|key", made on the Answers page of Career OS.
const $ = id => document.getElementById(id);
async function show(note) {
  const { server, code } = await chrome.storage.local.get(["server", "code"]), on = !!(server && code);
  $("f").hidden = on; $("off").hidden = !on;
  $("state").textContent = note || (on ? `Connected to ${new URL(server).host}. Open a Greenhouse or Ashby application form and it offers to help.` : "In Career OS open You, then Answers, and make a connection code.");
}
$("f").addEventListener("submit", async e => {
  e.preventDefault();
  const m = $("code").value.trim().match(/^(https?:\/\/[^|\s/]+)\|([\w-]{40,60})$/);
  if (!m || (m[1].startsWith("http:") && !/^http:\/\/localhost(:\d+)?$/.test(m[1]))) return show("That is not a connection code. Copy the whole of it.");
  // Asks Chrome for this one address only.
  if (!await chrome.permissions.request({ origins: [`${m[1].replace(/:\d+$/, "")}/*`] })) return show("Chrome needs your permission to reach your Career OS.");
  await chrome.storage.local.set({ server: m[1], code: m[2] }); $("code").value = ""; void show();
});
$("off").addEventListener("click", async () => { await chrome.storage.local.clear(); void show("Disconnected."); });
void show();
