// ui-snapshot.mjs - before/after regression snapshots of the running app (Windows: start it with tools/run-app.ps1).
//
//   node tools/ui-snapshot.mjs capture <label> [--routes '#/home,#/settings'] [--settle 600 (quiet ms)]
//   node tools/ui-snapshot.mjs compare <labelA> <labelB> [--threshold 0.001]
//
// capture: for each route, at a fixed 1280x800 viewport, records three things into .run-app/ui-snapshots/<label>/:
//   <route>.png             visual
//   <route>.nav.json        navigation/structure: title, hash, nav items, tabs, headings, buttons, links, inputs
//   <route>.behaviour.json  bridge commands the page called (ok/error), JS exceptions, console errors/warnings
// compare: writes .run-app/ui-snapshots/diff-<A>-<B>.md (+ <route>.diff.png) with Visual, Navigation and Behaviour
// sections side by side, each marked changed/unchanged. Capture "before" before touching code, "after" after the change.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outRoot = path.join(root, '.run-app', 'ui-snapshots');
const PORT = process.env.RECHARGE_DEVTOOLS_PORT || 9222;
const DEFAULT_ROUTES = [
  '#/home', '#/library?kind=maps', '#/library?kind=mods', '#/library?kind=skins', '#/library?kind=backgrounds',
  '#/community', '#/notebook', '#/settings', '#/settings?section=appearance', '#/settings/about',
];

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
}
const fileName = (route) => (route.replace(/^#\/?/, '') || 'home').replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '');

// ---------- CDP ----------
async function connect() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const target = targets.find((t) => t.type === 'page');
  if (!target) throw new Error('no page target - is the app running (tools/run-app.ps1)?');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    } else if (msg.method) listeners.forEach((l) => l(msg));
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  return { ws, send, evaluate, on: (l) => listeners.push(l) };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Installed at document start on every load: wraps window.recharge.call (whenever the host sets it) to log every bridge
// command, its outcome, and how many are still pending (used to wait for the page to go quiet).
const HOOK = `(() => {
  window.__snapCalls = []; window.__snapPending = 0; window.__snapLast = Date.now();
  const wrap = (r) => { if (!r || r.__snapHooked || typeof r.call !== 'function') return r;
    const orig = r.call.bind(r);
    r.call = async (cmd, args) => { window.__snapPending++; window.__snapLast = Date.now();
      try { const v = await orig(cmd, args); window.__snapCalls.push({ cmd, ok: true }); return v; }
      catch (e) { window.__snapCalls.push({ cmd, ok: false, error: String(e && e.message || e) }); throw e; }
      finally { window.__snapPending--; window.__snapLast = Date.now(); } };
    r.__snapHooked = true; return r; };
  let stored = wrap(window.recharge);
  try { Object.defineProperty(window, 'recharge', { configurable: true, get: () => stored, set: (v) => { stored = wrap(v); } }); } catch (e) {}
})()`;

// Resolves true once no bridge call is pending, fonts and images are loaded, and nothing happened for quietMs (max 15 s).
const QUIET = (quietMs) => `new Promise((res) => { const t0 = Date.now(); const tick = () => {
  const imgs = [...document.images].every((i) => i.complete);
  const quiet = (window.__snapPending || 0) === 0 && Date.now() - (window.__snapLast || 0) > ${quietMs} && imgs && document.fonts.status === 'loaded';
  if (quiet || Date.now() - t0 > 15000) res(quiet); else setTimeout(tick, 100); }; tick(); })`;

// Structural summary of what the user can see and navigate to. Text only, normalised, order kept.
const NAV = `(() => {
  const vis = (el) => { const s = getComputedStyle(el); const b = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && b.width > 0 && b.height > 0; };
  const txt = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.title || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
  const list = (sel, f) => [...document.querySelectorAll(sel)].filter(vis).map(f).filter(Boolean);
  return {
    title: document.title,
    hash: location.hash,
    nav: list('nav a, aside a, [role=navigation] a', (a) => txt(a) + ' -> ' + (a.getAttribute('href') || '') + (a.matches('.active,[aria-current]') ? ' [active]' : '')),
    tabs: list('[role=tab], .tab, .tabs button, .tabs a', (t) => txt(t) + (t.matches('.active,[aria-selected=true]') ? ' [active]' : '')),
    headings: list('h1, h2, h3', (h) => h.tagName + ' ' + txt(h)),
    buttons: list('button, [role=button]', (b) => txt(b) + (b.disabled ? ' [disabled]' : '')),
    links: list('main a[href], .content a[href]', (a) => txt(a) + ' -> ' + a.getAttribute('href')),
    inputs: list('input, select, textarea', (i) => (i.type || i.tagName.toLowerCase()) + ' ' + (i.getAttribute('aria-label') || i.placeholder || i.name || '')),
  };
})()`;

async function capture(label) {
  const routes = (arg('--routes', '') || DEFAULT_ROUTES.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const settle = Number(arg('--settle', '600'));
  const dir = path.join(outRoot, label);
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable').catch(() => {});
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  let events = [];
  cdp.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') events.push({ kind: 'exception', text: m.params.exceptionDetails.exception?.description?.split('\n')[0] || m.params.exceptionDetails.text });
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning'))
      events.push({ kind: 'console.' + m.params.type, text: m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200) });
  });
  await cdp.send('Page.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
  const base0 = (await cdp.evaluate('location.href')).split('#')[0];
  for (const route of routes) {
    events = [];
    // Fresh load per route: every capture starts cold (no cached page state, no late calls from the previous page).
    // A hash-only navigate stays in the same document, so set the hash, then reload for a real cold load.
    await cdp.send('Page.navigate', { url: base0 + route });
    await cdp.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    const quiet = await cdp.evaluate(QUIET(settle));
    if (!quiet) console.log('  (did not go quiet within 15 s)');
    const nav = await cdp.evaluate(NAV);
    const calls = await cdp.evaluate('window.__snapCalls || []');
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const base = path.join(dir, fileName(route));
    fs.writeFileSync(base + '.png', Buffer.from(shot.data, 'base64'));
    fs.writeFileSync(base + '.nav.json', JSON.stringify(nav, null, 2));
    fs.writeFileSync(base + '.behaviour.json', JSON.stringify({ calls, events }, null, 2));
    const errs = calls.filter((c) => !c.ok).length + events.length;
    console.log(`${route.padEnd(32)} nav:${Object.values(nav).flat().length} calls:${calls.length} problems:${errs}`);
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  cdp.ws.close();
  console.log('captured ' + dir);
}

// ---------- compare ----------
function lineDiff(a, b) {
  const out = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const av = [].concat(a[key] ?? []), bv = [].concat(b[key] ?? []);
    const count = (arr) => arr.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
    const ac = count(av), bc = count(bv);
    for (const [x, n] of ac) for (let i = (bc.get(x) || 0); i < n; i++) out.push(`- ${key}: ${x}`);
    for (const [x, n] of bc) for (let i = (ac.get(x) || 0); i < n; i++) out.push(`+ ${key}: ${x}`);
  }
  return out;
}
const behaviourLines = (b) => ({
  calls: b.calls.map((c) => c.cmd + (c.ok ? '' : ' FAILED: ' + c.error)),
  problems: b.events.map((e) => e.kind + ': ' + e.text),
});

// Pixel diff inside the app's own page (canvas), so no image library is needed.
async function pixelDiff(cdp, aPng, bPng, outPng) {
  const a = fs.readFileSync(aPng).toString('base64'), b = fs.readFileSync(bPng).toString('base64');
  const r = await cdp.evaluate(`(async () => {
    const load = (s) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:image/png;base64,' + s; });
    const [A, B] = await Promise.all([load(${JSON.stringify(a)}), load(${JSON.stringify(b)})]);
    if (A.width !== B.width || A.height !== B.height) return { sizeMismatch: [A.width, A.height, B.width, B.height] };
    const c = document.createElement('canvas'); c.width = A.width; c.height = A.height; const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(A, 0, 0); const da = g.getImageData(0, 0, c.width, c.height);
    g.drawImage(B, 0, 0); const db = g.getImageData(0, 0, c.width, c.height);
    const out = g.createImageData(c.width, c.height); let changed = 0;
    for (let i = 0; i < da.data.length; i += 4) {
      const d = Math.abs(da.data[i]-db.data[i]) + Math.abs(da.data[i+1]-db.data[i+1]) + Math.abs(da.data[i+2]-db.data[i+2]);
      if (d > 24) { changed++; out.data[i] = 255; out.data[i+1] = 0; out.data[i+2] = 64; out.data[i+3] = 255; }
      else { const v = (db.data[i] + db.data[i+1] + db.data[i+2]) / 12; out.data[i] = out.data[i+1] = out.data[i+2] = v; out.data[i+3] = 255; }
    }
    g.putImageData(out, 0, 0);
    return { ratio: changed / (c.width * c.height), png: c.toDataURL('image/png').split(',')[1] };
  })()`);
  if (r.png) fs.writeFileSync(outPng, Buffer.from(r.png, 'base64'));
  return r;
}

async function compare(la, lb) {
  const threshold = Number(arg('--threshold', '0.001'));
  const A = path.join(outRoot, la), B = path.join(outRoot, lb);
  const names = [...new Set([...fs.readdirSync(A), ...fs.readdirSync(B)].filter((f) => f.endsWith('.nav.json')).map((f) => f.slice(0, -9)))].sort();
  const cdp = await connect();
  const md = [`# UI snapshot diff: ${la} → ${lb}`, '', '| Route | Visual | Navigation | Behaviour |', '|---|---|---|---|'];
  const details = [];
  for (const n of names) {
    const has = (d) => fs.existsSync(path.join(d, n + '.nav.json'));
    if (!has(A) || !has(B)) { md.push(`| ${n} | ${has(A) ? 'only in ' + la : 'only in ' + lb} | | |`); continue; }
    const read = (d, ext) => JSON.parse(fs.readFileSync(path.join(d, n + ext), 'utf8'));
    const pd = await pixelDiff(cdp, path.join(A, n + '.png'), path.join(B, n + '.png'), path.join(outRoot, `diff-${la}-${lb}`, n + '.diff.png').replace(/(.*)[\\/]/, (m) => { fs.mkdirSync(m, { recursive: true }); return m; }));
    const visual = pd.sizeMismatch ? `size ${pd.sizeMismatch.join('×')}` : pd.ratio > threshold ? `**changed ${(pd.ratio * 100).toFixed(2)}%**` : 'unchanged';
    const navD = lineDiff(read(A, '.nav.json'), read(B, '.nav.json'));
    const behD = lineDiff(behaviourLines(read(A, '.behaviour.json')), behaviourLines(read(B, '.behaviour.json')));
    const newProblems = behaviourLines(read(B, '.behaviour.json')).problems.length + read(B, '.behaviour.json').calls.filter((c) => !c.ok).length;
    md.push(`| ${n} | ${visual} | ${navD.length ? `**${navD.length} changes**` : 'unchanged'} | ${behD.length ? `**${behD.length} changes**` : 'unchanged'}${newProblems ? ` (${newProblems} problems in ${lb})` : ''} |`);
    if (pd.ratio > threshold || navD.length || behD.length) {
      details.push(`## ${n}`, '', `Visual: ${visual} — diff image: \`diff-${la}-${lb}/${n}.diff.png\``, '');
      if (navD.length) details.push('Navigation:', '```diff', ...navD, '```', '');
      if (behD.length) details.push('Behaviour:', '```diff', ...behD, '```', '');
    }
  }
  cdp.ws.close();
  const report = path.join(outRoot, `diff-${la}-${lb}.md`);
  fs.writeFileSync(report, [...md, '', ...details].join('\n'));
  console.log(md.join('\n'));
  console.log('\nreport: ' + report);
}

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'capture' && a) await capture(a);
else if (cmd === 'compare' && a && b) await compare(a, b);
else { console.error('usage: ui-snapshot.mjs capture <label> [--routes ...] | compare <labelA> <labelB>'); process.exit(2); }
