// One email as the person will see it: subject, words, and the link that opens
// it in their own Gmail. Pure and client-safe.

export type MailMessage = { to: string; subject: string; text: string };

/** Drafts start with "Subject: ..."; the rest is the message. */
export function splitDraft(draft: string, subject = ""): { subject: string; text: string } {
  const m = draft.replace(/^\s+/, "").match(/^\**subject\**\s*:\**\s*([^\n]*)\n+/i);
  return { subject: (m ? m[1] : subject).replace(/\*+/g, "").replace(/\s+/g, " ").trim(), text: (m ? draft.replace(/^\s+/, "").slice(m[0].length) : draft).trim() };
}

export const validAddress = (s: string) => /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[a-z]{2,}$/i.test(s);

export const joinDraft = (subject: string, text: string) => (subject.trim() ? `Subject: ${subject.trim()}\n\n${text}` : text);

const URL_ROOM = 7500;
const enc = (s: string) => encodeURIComponent(s.replace(/\r?\n/g, "\r\n"));
/** For a mail app, which fills in the address, the subject and the words. It sends from its own account: no link can choose that. */
export const mailtoLink = (m: MailMessage) => `mailto:${m.to.split("@").map(encodeURIComponent).join("@")}?subject=${enc(m.subject)}&body=${enc(m.text)}`;
/** The Gmail app on an iPhone. */
export const gmailAppLink = (m: MailMessage) => `googlegmail:///co?to=${encodeURIComponent(m.to)}&subject=${enc(m.subject)}&body=${enc(m.text)}`;
/**
 * What opens the message filled in on this device. Gmail's web address only
 * works on a computer: on a phone it opens the inbox and drops the message.
 */
export function openerFor(m: MailMessage, device: { ua: string; touchMac?: boolean }, from?: string): { url: string; how: "tab" | "app" } | null {
  const ios = /iPhone|iPad|iPod/i.test(device.ua) || !!device.touchMac;
  if (ios) return { url: gmailAppLink(m), how: "app" };
  if (/Android/i.test(device.ua)) return { url: mailtoLink(m), how: "app" };
  const url = gmailLink(m, from);
  return url ? { url, how: "tab" } : null;
}

/** Opens the message in Gmail, ready to send. Null when it is too long for a link. */
export function gmailLink(m: MailMessage, account?: string): string | null {
  const q = new URLSearchParams({ view: "cm", fs: "1", ...(account ? { authuser: account } : {}), ...(m.to ? { to: m.to } : {}), su: m.subject, body: m.text });
  const url = `https://mail.google.com/mail/?${q.toString().replace(/\+/g, "%20")}`;
  return url.length <= URL_ROOM ? url : null;
}
