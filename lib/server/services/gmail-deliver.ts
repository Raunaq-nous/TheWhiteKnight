import "server-only";
// Sends ONE message from the person's own Gmail. Reached only through
// executeSend for an approval the person gave (send-service.ts).
import nodemailer from "nodemailer";
import { MailError, prepareMail, type Deliver, type MailResult } from "./gmail-service";

const smtp: Deliver = async ({ from, to, password, raw }) => {
  const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: from, pass: password }, connectionTimeout: 12_000, greetingTimeout: 12_000, socketTimeout: 40_000 });
  try { await t.sendMail({ envelope: { from, to: [to] }, raw }); } catch (e) {
    const x = e as Error & { code?: string; responseCode?: number; command?: string };
    if (x.code === "EAUTH") throw new MailError("Gmail did not accept the saved app password. Connect Gmail again in Settings.", 409);
    // Only a connection that never began is certain not to have sent anything.
    if (x.code === "EDNS" || (x.command === "CONN" && /^(ETIMEDOUT|ECONNECTION|ESOCKET|ECONNREFUSED)$/.test(x.code ?? ""))) throw new MailError("This server could not reach Gmail to send, so nothing was sent. Use Open in Gmail or Save to my drafts instead.", 502);
    if (x.responseCode && x.responseCode >= 500) throw new MailError("Gmail refused the message, so nothing was sent. Check the address.", 422);
    throw new MailError("Gmail did not confirm the message. Look in your Sent folder before trying again.", 502);
  } finally { t.close(); }
};
let deliver: Deliver = smtp;
export function _setDeliverForTesting(d: Deliver | null): void { deliver = d ?? smtp; }
export const deliverFromGmail = (email: string, m: { to: string; subject: string; text: string; appId?: string; resume?: boolean }): Promise<MailResult> => prepareMail(email, { ...m, how: "sent" }, { deliver });
