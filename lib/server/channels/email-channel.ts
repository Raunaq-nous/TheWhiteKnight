import "server-only";
import type { Channel, EmailPayload } from "./channel";

// Counts every attempt to send, so a smoke test can prove nothing was sent.
const counter = globalThis as unknown as { __careeros_email_send_attempts?: number };
export function emailSendAttempts(): number {
  return counter.__careeros_email_send_attempts ?? 0;
}

export function buildEmailChannel(apiKey: string, fromAddress: string): Channel {
  return {
    async sendEmail(payload: EmailPayload): Promise<{ messageId: string }> {
      counter.__careeros_email_send_attempts = (counter.__careeros_email_send_attempts ?? 0) + 1;
      const { Resend } = await import("resend");
      const resend = new Resend(apiKey);
      const result = await resend.emails.send({
        from: fromAddress,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        ...(payload.text ? { text: payload.text } : {}),
      });
      if (result.error) {
        throw new Error(result.error.message ?? "Resend send failed");
      }
      return { messageId: result.data!.id };
    },
  };
}
