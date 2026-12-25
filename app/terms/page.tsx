import Link from "next/link";
import { LegalPage, Reach } from "../legal-page";
import { FULL } from "../../lib/brand";
import { PASS_DAYS, PLANS, rupees } from "../../lib/plans";
export const dynamic = "force-dynamic";
export default function Terms() {
  return <LegalPage title="Terms">{s => <>
    <p>These are the rules between you and {s.name} (&ldquo;we&rdquo;) for using {FULL}. By joining you accept them.</p>
    <h2>Who may use it</h2><p>You must be 18 or older. One account is for one person. Keep your password to yourself.</p>
    <h2>What it does, and does not do</h2><p>It finds job postings that are public, compares them with what you told it, and writes drafts with an AI. It does not find you a job, and we do not promise interviews, offers or replies. We are not a recruiter or a placement agency, and employers do not pay us.</p>
    <p>AI makes mistakes. Read every score, resume and message before you use it. You decide what is sent and to whom, and you are responsible for it being true. Postings belong to the companies and sites that published them; check there before you apply.</p>
    <h2>Fair use</h2><p>Do not use it to send messages in bulk, to deceive anyone, to collect other people&apos;s details, to break the rules of other sites, or to resell it. We may pause an account that does, and we say why.</p>
    <h2>Your work is yours</h2><p>What you put in and what is written for you is yours. You let us store and process it only to run the service for you. See the <Link href="/privacy/">privacy notice</Link>.</p>
    <h2>Plans and payment</h2><p>Free costs nothing. {PLANS.plus.name} is {rupees(PLANS.plus.inr)} and {PLANS.pro.name} is {rupees(PLANS.pro.inr)}, each for {PASS_DAYS} days, if you pay from India. From anywhere else they are ${PLANS.plus.usd} and ${PLANS.pro.usd} US dollars. All taxes are included. You pay once; nothing renews by itself. Each plan has a fixed amount of AI for its {PASS_DAYS} days and for each day, shown on the <Link href="/plans/">Plans page</Link>. A new price never changes a plan you have already paid for. In India you buy from {s.name} and Razorpay takes the payment. Everywhere else you buy from Dodo Payments, which resells the plan, handles sales tax and sends the receipt under its own terms; {s.name} runs the service and answers for it. Refunds follow the <Link href="/refunds/">refund rules</Link>.</p>
    <h2>If we change or stop</h2><p>We may improve or remove parts. If we stop the service, or remove something you paid for, you get back the money for the days you have left, and time to download your data. We tell you about changes to these terms before they apply.</p>
    <h2>Responsibility</h2><p>We take care to keep it running and safe, but cannot promise it is always available or free of mistakes. As far as the law allows, what we owe you for any loss is limited to what you paid in the 12 months before it. Nothing here takes away rights the law gives you as a consumer.</p>
    <h2>Leaving</h2><p>You can download your data and delete your account in Settings at any time.</p>
    <h2>Law</h2><p>Indian law applies. If you live elsewhere as a consumer, you also keep every right the law of your own country gives you, and may go to its courts.</p><Reach s={s} />
  </>}</LegalPage>;
}
