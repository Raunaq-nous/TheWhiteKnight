// COMPANY BOARDS that hire people starting out in India, or hire in India at
// all, beyond the person's own company list. Each address was checked against
// the live board on 2026-12-25. Used for people with a career plan.
import type { CompanyTarget } from "./company-targets";

type B = [name: string, ats: "greenhouse" | "ashby" | "lever", tenant: string];
/** Had an intern, trainee, graduate or student role in India or open worldwide. */
const EARLY: B[] = [["Paytm", "lever", "paytm"], ["Instawork", "greenhouse", "instawork"], ["Weekday", "lever", "weekdayworks"], ["Paytm Payments", "lever", "paytmpayments"], ["Landor", "greenhouse", "landor"], ["CloudSEK", "greenhouse", "cloudsek"], ["Atlys", "ashby", "atlys"], ["Rubrik", "greenhouse", "rubrik"], ["Prodigal", "greenhouse", "prodigal"], ["Scopely", "greenhouse", "scopely"], ["Dozee", "lever", "dozee"], ["Drivetrain", "lever", "drivetrain"], ["Mactores", "lever", "mactores"], ["Omni Design Technologies", "lever", "omnidesigntech"], ["Burson", "greenhouse", "bursonglobalcareers"], ["Enterpret", "greenhouse", "enterpret"], ["Certa", "ashby", "certa"], ["Collinear AI", "ashby", "collinear-ai"], ["Pramaana Labs", "ashby", "pramaana-labs"], ["SambaNova Systems", "greenhouse", "sambanovasystems"], ["Tower Research Capital", "greenhouse", "towerresearchcapital"], ["Wayground", "lever", "Wayground"], ["FamPay", "lever", "fampay"], ["Zeta", "lever", "zeta"], ["Hire Hangar", "ashby", "hirehangar"], ["Appian", "greenhouse", "appian"], ["Five9", "greenhouse", "five9"], ["Fresh Prints", "greenhouse", "freshprints"], ["Karya", "greenhouse", "karya"], ["HackerRank", "greenhouse", "hackerrank"], ["OneImpression", "lever", "oneimpression"], ["Simular", "ashby", "simular"], ["HUD", "ashby", "hud"], ["Ritual", "greenhouse", "ritual"], ["Julius", "ashby", "julius"]];
/** Many openings in India, at every level. */
const INDIA: B[] = [["Brillio", "lever", "brillio-2"], ["Meesho", "lever", "meesho"], ["HighLevel", "lever", "gohighlevel"], ["Hevo Data", "lever", "hevodata"], ["Capco", "greenhouse", "capco"], ["Okta", "greenhouse", "okta"], ["MongoDB", "greenhouse", "mongodb"], ["Zscaler", "greenhouse", "zscaler"], ["WPP Media", "greenhouse", "wppmedia"], ["Pure Storage", "greenhouse", "purestorage"], ["Sigmoid", "greenhouse", "sigmoid"], ["HighRadius", "greenhouse", "highradius"], ["InMobi", "greenhouse", "inmobi"], ["Sarvam AI", "ashby", "sarvam"]];

const target = ([name, ats, atsTenant]: B): CompanyTarget => ({ id: `extra-${ats}-${atsTenant.toLowerCase()}`, name, region: ["india"], sector: "ai-emerging", ats, atsTenant, careersUrl: ats === "lever" ? `https://jobs.lever.co/${atsTenant}` : ats === "ashby" ? `https://jobs.ashbyhq.com/${atsTenant}` : `https://job-boards.greenhouse.io/${atsTenant}`, enabled: true });
/** The extra boards for this person, without any already on their own list (switched off ones included: that was a choice). */
export function extraBoards(own: CompanyTarget[], x: { young: boolean; india: boolean }): CompanyTarget[] {
  const have = new Set(own.map(t => `${t.ats}:${(t.atsTenant ?? "").toLowerCase()}`));
  return [...(x.young ? EARLY : []), ...(x.india ? INDIA : [])].filter(([, ats, t]) => !have.has(`${ats}:${t.toLowerCase()}`)).map(target);
}
