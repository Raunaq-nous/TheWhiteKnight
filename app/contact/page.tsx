import { LegalPage, Reach } from "../legal-page";
export const dynamic = "force-dynamic";
export default function Contact() {
  return <LegalPage title="Contact and complaints">{s => <>
    <p>This service is sold and run by:</p><Reach s={s} />
    <h2>Complaints</h2><p>{s.name} is also the grievance officer. Write to the address above and say what went wrong; add the payment number if it is about money. You get an answer that it arrived within 48 hours, and a decision within one month.</p>
  </>}</LegalPage>;
}
