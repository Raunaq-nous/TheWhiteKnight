// Makes a copy of the real app that runs without a server, filled with an invented person.
//   node demo/build.mjs <output folder> [/address/it/will/live/at]     works in .demo/, which git ignores
// The screens are the same files as app/. Only the server, the sign-in check and the owner's own details are left out.
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const [out, base = ''] = process.argv.slice(2), R = path.resolve(import.meta.dirname, '..'), work = path.join(R, '.demo');
if (!out) { console.error('node demo/build.mjs <output folder> [/address]'); process.exit(1); }
fs.rmSync(path.join(work, 'app'), { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
for (const f of ['app', 'lib', 'public', 'package.json', 'tsconfig.json', 'next-env.d.ts']) fs.cpSync(path.join(R, f), path.join(work, f), { recursive: true });
for (const f of ['app/api', 'app/admin', 'app/application/[slug]', 'app/data.ts']) fs.rmSync(path.join(work, f), { recursive: true, force: true });
fs.writeFileSync(path.join(work, 'next.config.js'), `module.exports={output:'export',trailingSlash:true,images:{unoptimized:true},basePath:${JSON.stringify(base)},turbopack:{root:${JSON.stringify(R)}}};`);
const edit = (f, fn) => { const p = path.join(work, f), a = fs.readFileSync(p, 'utf8'), b = fn(a); if (a === b) throw new Error('nothing changed in ' + f); fs.writeFileSync(p, b); };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
for (const f of walk(path.join(work, 'app')).filter((f) => /\.(tsx|css)$/.test(f))) { const a = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, a.replaceAll('url(/wall/', `url(${base}/wall/`).replaceAll('src="/wall/', `src="${base}/wall/`).replaceAll('src={`/wall/', `src={\`${base}/wall/`).replaceAll('src="/mark.svg"', `src="${base}/mark.svg"`).replaceAll('href = "/', `href = "${base}/`).replaceAll('href={`/application/?slug=${s}`}', `href={\`${base}/application/?slug=\${s}\`}`)); }
// The sample person stands in for the owner everywhere.
const seed = fs.readFileSync(path.join(R, 'lib/profile.ts'), 'utf8'), at = seed.indexOf('export function getSeedProfile'), end = seed.indexOf('\n}\n', at);
fs.writeFileSync(path.join(work, 'lib/profile.ts'), seed.slice(0, at) + 'export function getSeedProfile(): Profile { return JSON.parse(localStorage.getItem("careeros_profile") || "{}") as Profile; }' + seed.slice(end + 2));
edit('app/config/page.tsx', (s) => s.replace(/const profile = \{[\s\S]*?\n\};/, 'const profile = { name: "Asha Nair", email: "asha@example.com", phone: "+00 0000 000000", location: "Bengaluru, India", linkedin: "example.com/asha", portfolio: "example.com", github: "" };'));
edit('app/onboard/page.tsx', (s) => s.replace(/const RAUNAQ_EMAIL = "[^"]+"/, 'const RAUNAQ_EMAIL = "nobody@example.com"'));
edit('app/persona/page.tsx', (s) => s.replace('let coreFiles: string[] = [];', 'let coreFiles: string[] = ["master-cv.md", "voice-samples.md", "github-projects.md", "certifications.md", "publications.md", "website-content.md"];').replace('let resumes: string[] = [];', 'let resumes: string[] = ["asha-nair-product.docx", "asha-nair-operations.docx"];'));
edit('app/layout.tsx', (s) => s.replace('icon: "/mark.svg", apple: "/icon-192.png"', `icon: "${base}/mark.svg", apple: "${base}/icon-192.png"`).replace('manifest: "/manifest.json",', '').replace('<head>', `<head>\n        <script src="${base}/sample.js" />`));
edit('app/components.tsx', (s) => s.replace('Your jobs and profile stay in this browser.', 'This is a sample. Asha and the companies are made up, and nothing is sent.'));
fs.cpSync(path.join(R, 'demo/sample.js'), path.join(work, 'public/sample.js'));
execFileSync('npx', ['next', 'build'], { cwd: work, stdio: 'inherit' });
fs.mkdirSync(out, { recursive: true }); fs.cpSync(path.join(work, 'out'), out, { recursive: true });
const own = /raunaq\d|7982271861|gmail\.com/i, bad = walk(out).filter((f) => /\.(js|html|txt|json)$/.test(f) && own.test(fs.readFileSync(f, 'utf8')));
if (bad.length) { console.error('The owner\'s own details are still in:\n' + bad.join('\n')); process.exit(1); }
console.log('Ready:', out);
