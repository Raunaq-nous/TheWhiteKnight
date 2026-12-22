// Shared pieces for the studio: icons, conversation, panels. No build step.
import { html, useState, useEffect, useRef, useMemo } from './preact.js';
export { html, render, useState, useEffect, useRef, useMemo } from './preact.js';

const P = {
  home: 'M3 9.5 10 4l7 5.5V16a1 1 0 0 1-1 1h-3.5v-4.5h-5V17H4a1 1 0 0 1-1-1Z', list: 'M4 5.5h12M4 10h12M4 14.5h7',
  map: 'M5 5.5a1.8 1.8 0 1 0 0 .01M15 5.5a1.8 1.8 0 1 0 0 .01M10 15a1.8 1.8 0 1 0 0 .01M6.7 5.5h6.6M6 7l3.2 6.4M14 7l-3.2 6.4',
  cube: 'M10 3 16.5 6.5v7L10 17l-6.5-3.5v-7ZM3.5 6.5 10 10l6.5-3.5M10 10v7', plus: 'M10 4v12M4 10h12', minus: 'M5 10h10', x: 'm5 5 10 10M15 5 5 15',
  up: 'M10 16V4.5M5 9.5l5-5 5 5', down: 'm5.5 8 4.5 4.5L14.5 8', right: 'm8 5.5 4.5 4.5L8 14.5', check: 'm4.5 10.5 3.6 3.6L15.5 6.5',
  play: 'M6.5 4.5v11l9-5.5Z', pause: 'M7 5v10M13 5v10', save: 'M10 3.5v9M6 9l4 4 4-4M4 16.5h12', pin: 'M7 3.5h6l-.8 5 2.3 2.5h-9L7.8 8.5ZM10 11v5.5', spark: 'M10 3v4M10 13v4M3 10h4M13 10h4',
};
export const Icon = ({ n, s = 18, w = 1.4, c = '' }) => html`<svg class=${c} width=${s} height=${s} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width=${w} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${P[n]}/></svg>`;

// Seven dots. t (0..1) scatters and gathers them; without t they are at rest.
export const Dots = ({ s = 16, spin = false, t = 1, turn = 0, color = 'currentColor' }) => {
  const pts = [[0, 0], ...[0, 1, 2, 3, 4, 5].map((k) => [Math.sin((k * Math.PI) / 3), -Math.cos((k * Math.PI) / 3)])];
  return html`<svg class=${'dots' + (spin ? ' spin' : '')} width=${s} height=${s} viewBox="-10 -10 20 20" aria-hidden="true" style=${{ transform: turn ? `rotate(${turn}deg)` : undefined }}>
    ${pts.map(([x, y], i) => { const v = Math.max(0, Math.min(1, t * 7 - i)); return html`<circle cx=${x * 7 * (0.5 + v / 2)} cy=${y * 7 * (0.5 + v / 2)} r=${1.95 * v} fill=${color}/>`; })}</svg>`;
};
export const Btn = ({ kind = '', sm, icon, children, ...p }) => html`<button class=${`btn ${kind} ${sm ? 'sm' : ''}`} ...${p}>${icon && html`<${Icon} n=${icon} s=${16}/>`}${children}</button>`;
export const Stepper = ({ value, min = 1, max = 9, set, label }) => html`<span class="step" role="group" aria-label=${label}>
  <button aria-label=${`Fewer: ${label}`} disabled=${value <= min} onClick=${() => set(value - 1)}><${Icon} n="minus" s=${14}/></button><span>${value}</span>
  <button aria-label=${`More: ${label}`} disabled=${value >= max} onClick=${() => set(value + 1)}><${Icon} n="plus" s=${14}/></button></span>`;

export const Composer = ({ onSend, placeholder, big, value }) => {
  const [t, set] = useState(''); const v = value ?? t;
  return html`<form class="compose" onSubmit=${(e) => { e.preventDefault(); if (v.trim()) { onSend(v.trim()); set(''); } }}>
    <input aria-label=${placeholder} placeholder=${placeholder} value=${v} onInput=${(e) => set(e.target.value)}/>
    <button class="send" aria-label="Send" disabled=${!v.trim()}><${Icon} n="up" s=${big ? 19 : 17} w=${1.7}/></button></form>`;
};
export const Ask = ({ q, options, on, pick, shown = 99 }) => html`<div class="card ask"><p class="q">${q}</p>
  ${options.map((o, i) => i < shown && html`<button class=${'o' + (on === i ? ' on' : '')} onClick=${() => pick && pick(i)}><b>${i + 1}</b><span>${o}</span></button>`)}</div>`;
export const Answers = ({ list }) => html`<div class="card">${list.map(([q, a]) => html`<div class="qa"><p>${q}</p><p>${a}</p></div>`)}</div>`;

export const Work = ({ label, steps, live }) => { const [open, set] = useState(false);
  return html`<div><button class="working" aria-expanded=${open} onClick=${() => set(!open)}><${Dots} s=${15} spin=${live}/><span>${label}</span><${Icon} c="ch" n=${open || live ? 'down' : 'right'} s=${14}/></button>
    ${(open || live) && steps && html`<div class="log">${steps.map((s) => html`<div class="rise">${s}</div>`)}</div>`}</div>`; };

// The path: every stage named, numbered and showing its current result.
export const Side = ({ mark, name, swap, path = [], at, foot = [] }) => html`<nav class="side" aria-label="Main"><a class="brand" href="#/">${mark}${name}</a>${swap}
  <ol class="path">${path.map(([id, label, result, href, ok], i) => html`<li><a href=${href} class=${(at === id ? 'on ' : '') + (ok ? 'ok' : '')} aria-current=${at === id ? 'step' : null}><b>${ok && at !== id ? html`<${Icon} n="check" s=${14} w=${1.8}/>` : i + 1}</b><span>${label}<small>${result}</small></span></a></li>`)}</ol><span class="sp"></span>
  <div class="foot">${foot.map(([id, icon, label, href]) => html`<a href=${href} class=${at === id ? 'on' : ''}><${Icon} n=${icon}/>${label}</a>`)}</div></nav>`;
export const Notes = ({ list }) => html`<div class="notes">${list.map((x, i) => html`<p><b>${i + 1}</b><span>${x}</span></p>`)}</div>`;
export const Tagged = ({ x, y, n, o = 1 }) => html`<g opacity=${o}><circle cx=${x} cy=${y} r="9.5" fill="#0c0a08" stroke="#f6f7f9" stroke-width="2"/><text x=${x} y=${y + 3.8} text-anchor="middle" font-size="11" fill="#fff">${n}</text></g>`;
export const Dock = ({ onSend, chips = [], reply, clear, placeholder }) => html`<div class="dock"><div>${reply && html`<div class="reply rise" key=${reply.id} role="status"><p class="muted small">${reply.q}</p>${reply.a}<button class="icon" aria-label="Close" onClick=${clear}><${Icon} n="x" s=${14}/></button></div>`}${!reply && chips.length > 0 && html`<div class="chips">${chips.map((c) => html`<button onClick=${() => onSend(c)}>${c}</button>`)}</div>`}<${Composer} onSend=${onSend} placeholder=${placeholder}/></div></div>`;
// Layered map of how a tool is put together: nodes in columns, labelled links on hover.
export const SystemMap = ({ layers, nodes, edges, reveal = 1 }) => {
  const [on, set] = useState(null); const W = 1000, col = W / layers.length, bw = col - 44, bh = 50;
  const by = layers.map((l) => nodes.filter((n) => n.layer === l.id)); const H = Math.max(...by.map((c) => c.length)) * 78 + 30;
  const pos = {}; by.forEach((c, i) => c.forEach((n, j) => { pos[n.id] = [i * col + 22, 40 + (H - 40 - c.length * 78) / 2 + j * 78]; }));
  const lit = (e) => !on || e.from === on || e.to === on; const near = (n) => !on || n.id === on || edges.some((e) => (e.from === on && e.to === n.id) || (e.to === on && e.from === n.id));
  return html`<svg viewBox=${`0 0 ${W} ${H + 10}`} style="width:100%;display:block" role="img" aria-label="How the tool is put together">
    ${layers.map((l, i) => html`<text x=${i * col + 22} y="16" font-size="12.5" fill="#6b6865">${l.label}</text>`)}
    ${edges.map((e, i) => { const a = pos[e.from], b = pos[e.to]; if (!a || !b) return null; const same = a[0] === b[0]; const fwd = b[0] > a[0]; const x1 = a[0] + (fwd || same ? bw : 0), x2 = b[0] + (fwd ? 0 : bw), y1 = a[1] + bh / 2, y2 = b[1] + bh / 2, m = same ? x1 + 24 : (x1 + x2) / 2; const l = lit(e); const show = Math.max(0, Math.min(1, reveal * edges.length * 1.2 - i));
      return html`<g opacity=${l ? 1 : 0.15}><path d=${same ? `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}` : `M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`} fill="none" stroke=${on && l ? '#103ee0' : '#c4c8d0'} stroke-width="1.2" pathLength="1" stroke-dasharray="1" stroke-dashoffset=${1 - show}/>
</g>`; })}
    ${nodes.map((n) => { const [x, y] = pos[n.id]; return html`<g tabindex="0" role="button" aria-label=${`${n.label}. ${n.note || ''}`} onMouseEnter=${() => set(n.id)} onMouseLeave=${() => set(null)} onFocus=${() => set(n.id)} onBlur=${() => set(null)} opacity=${near(n) ? 1 : 0.35} style="cursor:default;outline:0">
      <rect x=${x} y=${y} width=${bw} height=${bh} rx="12" fill=${n.id === on ? '#eaeefd' : '#fff'} stroke=${n.id === on ? '#103ee0' : '#dcdfe5'}/><text x=${x + 14} y=${y + 21} font-size="13.5" fill="#0c0a08">${n.label}</text><text x=${x + 14} y=${y + 37} font-size="11" fill="#6b6865">${n.note}</text></g>`; })}
    ${on && edges.filter(lit).map((e) => { const a = pos[e.from], b = pos[e.to], same = a[0] === b[0], out = e.from === on, x = same ? a[0] + bw / 2 : (a[0] + b[0] + bw) / 2, o = out ? b : a, y = same ? (a[1] + b[1] + bh) / 2 : o[1] + bh / 2, w = e.label.length * 6 + 16; return html`<g style="pointer-events:none"><rect x=${x - w / 2} y=${y - 10} width=${w} height="20" rx="10" fill="#103ee0"/><text x=${x} y=${y + 4} font-size="11" text-anchor="middle" fill="#fff">${e.label}</text></g>`; })}</svg>`;
};
export const download = (name, text, type = 'text/plain') => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
export const money = (v) => '$' + Math.round(v).toLocaleString('en-US');
export const short = (v) => v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : `$${Math.round(v / 1e3)}k`;
export const useRoute = () => { const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean); const [r, set] = useState(read()); useEffect(() => { const f = () => set(read()); f(); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []); return r; };
