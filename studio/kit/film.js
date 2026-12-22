// A film is a pure function of time. Each scene is live interface, drawn at t.
import { html } from './preact.js';
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const out = (v) => 1 - Math.pow(1 - clamp(v), 4), io = (v) => { v = clamp(v); return v < 0.5 ? 8 * v ** 4 : 1 - Math.pow(-2 * v + 2, 4) / 2; };
export const p = (t, a, d = 0.6) => clamp((t - a) / d); // progress from a, lasting d
export const typed = (s, v) => s.slice(0, Math.round(s.length * clamp(v)));
export const keys = (t, ks, e = io) => { if (t <= ks[0][0]) return ks[0].slice(1); for (let i = 1; i < ks.length; i++) if (t < ks[i][0]) { const a = ks[i - 1], b = ks[i], v = e((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((x, j) => x + (b[j + 1] - x) * v); } return ks.at(-1).slice(1); };
// Camera keys: [time, centre x, centre y, zoom]
export const Cam = ({ t, k, children }) => { const [x, y, z] = keys(t, k); return html`<div class="cam" style=${{ transform: `translate(${800 - x * z}px,${450 - y * z}px) scale(${z})` }}>${children}</div>`; };
export const In = ({ t, at, d = 0.55, y = 18, until = 1e9, style = {}, children }) => { const a = out(p(t, at, d)), b = p(t, until, 0.3); return html`<div style=${{ opacity: a * (1 - b), transform: `translateY(${(1 - a) * y - b * 10}px)`, ...style }}>${children}</div>`; };
// Text that rises out of its own baseline.
export const Line = ({ t, at, d = 0.6, children, style = {} }) => html`<div style=${{ overflow: 'hidden', ...style }}><div style=${{ transform: `translateY(${(1 - out(p(t, at, d))) * 105}%)` }}>${children}</div></div>`;
export const Cursor = ({ t, k, clicks = [], s = 54 }) => { const [x, y] = keys(t, k), o = keys(t, k)[2] ?? 1, c = clicks.reduce((m, a) => Math.max(m, 1 - Math.abs(t - a) / 0.13), 0), [x2] = keys(t + 0.08, k); const tilt = clamp((x2 - x) * 0.22, -14, 14);
  return html`<div class="cur" style=${{ transform: `translate(${x - s * 0.2}px,${y - s * 0.14}px) rotate(${tilt}deg) scale(${1 - 0.16 * clamp(c)})`, transformOrigin: '20% 14%', opacity: o }}><svg width=${s} height=${s} viewBox="0 0 40 40"><path d="M8.6 6.2 33 17.1c1.6.7 1.5 3-.2 3.5l-10 2.9-4.7 9.3c-.8 1.6-3.1 1.4-3.6-.3L6.1 8.6C5.6 7 7.1 5.5 8.6 6.2Z" fill="#0c0a08" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/></svg></div>`; };
// Title artwork: planes of soft light, sliding.
export const Bands = ({ t, tone = ['#103ee0', '#5b7bf0', '#a9baf8'], fade = 1 }) => { const rows = [[0, 70], [70, 34], [104, 92], [196, 46], [242, 128], [370, 60], [430, 118], [548, 44], [592, 104], [696, 62], [758, 142]];
  return html`<div style="position:absolute;inset:0;background:#e9ebf0;overflow:hidden">${rows.map(([y, h], i) => { const dx = Math.sin(t * 0.55 + i * 1.7) * 160 + (i % 2 ? 1 : -1) * t * 26, a = 18 + ((i * 37) % 50), w = 20 + ((i * 23) % 22), c = tone[i % 3], q = 0.35 + (Math.floor((y / 900) * 10) > 6 ? 0.5 : (i % 3) * 0.16);
    return html`<div style=${{ position: 'absolute', left: '-20%', width: '140%', top: y + 'px', height: h + 1 + 'px', backgroundColor: '#f1f2f6', backgroundImage: `linear-gradient(90deg,transparent ${a - w}%,${c} ${a}%,#eef1fe ${a + 5}%,${c} ${a + w * 0.8}%,transparent ${a + w * 1.7}%)`, backgroundPositionX: dx + 'px', opacity: q * fade + (1 - fade), boxShadow: 'inset 0 1px 0 rgb(255 255 255/.65)' }}></div>`; })}
    <div style="position:absolute;inset:0;background:radial-gradient(60% 60% at 50% 48%,rgb(246 247 249/.5),transparent)"></div></div>`; };
