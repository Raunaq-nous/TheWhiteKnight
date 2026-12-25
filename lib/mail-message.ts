// One email as the person will see it: subject, words, and the link that opens
// it in their own Gmail. Pure and client-safe.

export type MailMessage = { to: string; subject: string; text: string };

/** Drafts start with "Subject: ..."; the rest is the message. */
export function splitDraft(draft: string, subject = ""): { subject: string; text: string } {
  const m = draft.replace(/^\s+/, "").match(/^\**subject\**\s*:\**\s*([^\n]*)\n+/i);
  return { subject: (m ? m[1] : subject).replace(/\*+/g, "").replace(/\s+/g, " ").trim(), text: (m ? draft.replace(/^\s+/, "").slice(m[0].length) : draft).trim() };
}

export const validAddress = (s: string) => /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[a-z]{2,}$/i.test(s);

const URL_ROOM = 7500;
/** Opens the message in Gmail, ready to send. Null when it is too long for a link. */
export function gmailLink(m: MailMessage, account?: string): string | null {
  const q = new URLSearchParams({ view: "cm", fs: "1", ...(account ? { authuser: account } : {}), ...(m.to ? { to: m.to } : {}), su: m.subject, body: m.text });
  const url = `https://mail.google.com/mail/?${q.toString().replace(/\+/g, "%20")}`;
  return url.length <= URL_ROOM ? url : null;
}
