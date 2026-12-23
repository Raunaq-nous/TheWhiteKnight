// Reads the portfolio and SpurLabs sites and prints every tool with its
// video, demo and code links; --links also asks each link whether it opens:
//   npm run check:portfolio [-- --links]
// Read-only: nothing is saved.
import { fetchCatalog } from "../lib/server/services/portfolio-catalog-service";
import { toolLinks, bestVideoLink, shortlistTools } from "../lib/portfolio-catalog";

async function main() {
  const c = await fetchCatalog(process.env.PORTFOLIO_GITHUB_TOKEN?.trim() || null);
  const by = (site: string) => c.tools.filter(t => t.site === site);
  console.log(`check:portfolio   portfolio ${by("portfolio").length} tools, SpurLabs ${by("spurlabs").length} tools, ${c.tools.filter(t => t.links.walkthrough || t.links.film).length} with a video`);
  for (const t of c.tools) console.log(`  ${t.shareable ? " " : "x"} ${t.id.padEnd(40)} ${t.name.padEnd(28)} ${String(Math.round(t.videoSeconds ?? 0)).padStart(4)}s  ${bestVideoLink(t)}${t.shareable ? "" : `   (never offered for messages: ${t.blockedBy})`}`);
  for (const p of c.problems) console.log(`  PROBLEM ${p}`);
  const q = process.argv.indexOf("--match");
  if (q > 0) for (const m of shortlistTools(c.tools, process.argv[q + 1] ?? "", 6)) console.log(`  match ${m.score}  ${m.tool.id}  ${m.tool.line}`);
  let broken = 0;
  if (process.argv.includes("--links")) {
    const urls = [...new Set(c.tools.flatMap(t => toolLinks(t).map(u => u.split("#")[0])))].filter(u => !u.startsWith("https://github.com/"));
    const queue = [...urls];
    await Promise.all(Array.from({ length: 10 }, async () => {
      for (let u = queue.shift(); u; u = queue.shift()) {
        const status = await fetch(u, { method: "HEAD", signal: AbortSignal.timeout(20_000) }).then(r => r.status, e => (e as Error).message);
        if (status !== 200) { broken++; console.log(`  BROKEN ${status} ${u}`); }
      }
    }));
    console.log(`  links: ${urls.length - broken} of ${urls.length} open (GitHub code links not checked)`);
  }
  process.exit(c.problems.length || broken ? 1 : 0);
}
main().catch(e => { console.error(`check:portfolio failed: ${(e as Error).message}`); process.exit(2); });
