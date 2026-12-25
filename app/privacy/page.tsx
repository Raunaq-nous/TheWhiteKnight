import Link from "next/link";
import { LegalPage, Reach } from "../legal-page";
import { peopleOpen } from "../../lib/server/usage";
import { KEEP_BACKUPS } from "../../lib/server/backup";
import { SESSION_DAYS } from "../../lib/server/auth";
export const dynamic = "force-dynamic";
export default function Privacy() {
  return <LegalPage title="Privacy notice">{s => <>
    <p>What this app keeps about you, why, and who else sees it. {s.name} is responsible for it.</p>
    <h2>What is kept, and why</h2>
    <ul className="dots">
      <li><b>Your email address and a scrambled password</b>, so you can sign in.</li>
      <li><b>What you put in</b>: your resume, work history, answers, wins, saved jobs, contacts, messages and drafts, to find jobs for you and write your drafts.</li>
      <li><b>Your Gmail address and app password</b>, only if you connect Gmail. It is stored locked, and used to add drafts and to send what you press Send on. It is never used to read your mail.</li>
      <li><b>The address and password of a mailbox for job alerts</b>, only if you connect one in Settings. The job-alert emails in it are read to find jobs.</li>
      <li><b>How much AI you used and when</b>, for the limits of your plan.</li>
      <li><b>What you paid, when, and the payment number</b>. We never receive your card or bank details.</li>
      <li><b>Your email address on the waiting list</b>, if you asked for an invite, until you join or ask us to remove it.</li>
    </ul>
    <p>Some job forms ask about health, caste, religion, disability or similar. This app does not ask for these, fill them in or keep them. Please do not write them into your profile.</p>
    <h2>Who else receives something</h2>
    <ul className="dots">
      <li><b>AI companies</b>, through OpenRouter: the part of your profile, the posting or the draft that a request needs. They may work in other countries than yours.</li>
      <li><b>Razorpay</b>, if you pay from India, or <b>Dodo Payments</b>, from anywhere else: your email address and the plan you chose. They ask you for the rest themselves, under their own privacy policies.</li>
      <li><b>Google</b>: the message itself, when you save or send it with Gmail.</li>
      {peopleOpen() && <li><b>Exa</b>, a search company: the name of a company and a kind of job, when you look for people there. Not your name or profile.</li>}
      <li><b>Job boards and public lists</b>: general search words. Not your name or profile.</li>
      <li><b>The company whose server we rent</b>: it stores the data for us.</li>
    </ul>
    <p>We do not sell your data, show advertising, or use trackers. The only cookie keeps you signed in, for {SESSION_DAYS} days. Your browser also remembers the look and the light or dark setting.</p>
    <h2>People you add or find</h2><p>For open projects, the app shows names and workplaces that researchers published themselves, and looks up a published contact address only when you write to that person. Contacts you save are for your own job search. Keep only what you need, and remove someone who asks you to.</p>
    <h2>How long</h2><p>Until you delete it. When you delete your account, everything goes at once from the app and within {KEEP_BACKUPS} days from the safety copies. Payment records stay for as long as tax law asks, without your email address.</p>
    <h2>Your rights</h2><p>You can see and change what is kept in the app, download it, and delete your account, all in Settings. You can take back your consent at any time by deleting your account, or by writing to us. You can ask what we hold, have mistakes corrected, and name someone to act for you. If our answer does not satisfy you, you can complain to the Data Protection Board of India, or to the data protection authority where you live.</p>
    <p>If you live in the European Union, the United Kingdom or Switzerland: we use what you put in because it is needed to give you the service you asked for, payment records because the law requires them, and usage records because we have a fair interest in keeping the service safe and within its limits. You can also ask us to limit or stop a use, or to give your data to another service. Your data is handled in India or wherever our server and the companies above work, which may protect it differently from your own country.</p>
    <h2>Safety</h2><p>Accounts are kept apart, passwords are scrambled and connections are encrypted. {s.name} looks after the server and could technically reach the data on it, and does so only to fix a fault or when the law requires it. If your data is ever exposed, we tell you and the authorities the law names.</p>
    <h2>Age</h2><p>This service is for people of 18 or older.</p>
    <h2>Questions</h2><Reach s={s} /><p><Link href="/contact/">Contact and complaints</Link></p>
  </>}</LegalPage>;
}
