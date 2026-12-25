import Link from "next/link";
import { LegalPage } from "../legal-page";
import { PASS_DAYS } from "../../lib/plans";
export const dynamic = "force-dynamic";
export default function Refunds() {
  return <LegalPage title="Refunds and cancelling">{s => <>
    <h2>Nothing to cancel</h2><p>A plan is one payment for {PASS_DAYS} days. It ends by itself. We never charge you again without you pressing Pay.</p>
    <h2>If you change your mind</h2><p>Ask within 14 days of paying. If you have used less than a quarter of the plan&apos;s AI, you get the whole amount back. Your Plans page shows how much you have used. If the law where you live gives you more than this, that applies.</p>
    <h2>If something went wrong on our side</h2><p>You get the whole amount back if you were charged twice, if you paid and the plan was not switched on, or if the paid parts did not work for more than 3 days of your plan and we could not fix it.</p>
    <h2>How</h2><p>Write to <a href={`mailto:${s.email}`}>{s.email}</a> with the payment number from your Plans page. We answer within 48 hours. The money goes back the way you paid, through Razorpay or Dodo Payments, usually within 5 to 7 working days after we approve it. The plan ends when the refund is made; the free part and your data stay.</p>
    <p>There is nothing to deliver by post: the plan is switched on as soon as the payment is confirmed. <Link href="/contact/">Contact and complaints</Link></p>
  </>}</LegalPage>;
}
