// The front end was replaced on 2026-12-24. These hold what must survive it.
import { describe, it, expect } from "vitest";
import fs from "fs"; import path from "path";
const read = (f: string) => fs.readFileSync(path.join(__dirname, "../..", f), "utf-8");

describe("the new front end keeps the rules", () => {
  it("the inbox can only ask for approval: it has no way to send", () => {
    const s = read("app/notifications.tsx");
    expect(s).toContain("stageEmailForApproval"); expect(s).not.toMatch(/api\/send|sendEmailNow|Send now/);
  });
  it("signing in and joining load the app afresh, so a returning person is not sent to setup", () => {
    for (const f of ["app/login/page.tsx", "app/register/page.tsx"]) { expect(read(f)).toContain("window.location.assign("); expect(read(f)).not.toContain("router.push"); }
  });
  it("no personal address or fixed name is in a screen", () => {
    const files = (fs.readdirSync(path.join(__dirname, "../../app"), { recursive: true }) as string[]).filter(f => f.endsWith(".tsx"));
    for (const f of files) expect(read(`app/${f}`), f).not.toMatch(/[a-z0-9._]+@gmail\.com|from Raunaq|RAUNAQ_EMAIL/i);
  });
  it("the gate lets through only the pictures of the sign-in pages", () => {
    const re = /\/\^\\\/wall\\\/\[a-z0-9-\]\+\\\.webp\$\//; expect(read("proxy.ts")).toMatch(re);
  });
});
