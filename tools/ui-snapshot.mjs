// ui-snapshot.mjs - before/after regression snapshots of the running app (Windows: start it with tools/run-app.ps1).
//
//   node tools/ui-snapshot.mjs capture <label> [--item <#>] [--routes '#/home,#/settings'] [--settle 600] [--replay <label>] [--no-mask]
//   node tools/ui-snapshot.mjs compare <labelA> <labelB> [--item <#>] [--threshold 0.001] [--min-px 20]
//
// Output: --item <#> writes to the backlog item's own folder, .backlog/items/<#>-<slug>/evidence/snapshots/ (gitignored);
// without it, .run-app/ui-snapshots/.
// capture: for each route, at a fixed 1280x800 viewport, records into <out>/<label>/:
//   <route>.png             visual
//   <route>.nav.json        navigation/structure: title, hash, nav items, tabs, headings, buttons, links, inputs
//   <route>.behaviour.json  bridge commands the page called (ok/error), JS exceptions, console errors/warnings
//   <route>.bridge.json     every bridge call's args and result, for --replay
// Live hub content changes between runs (new uploads, animated thumbnails, late images), so by default:
//   - media is masked before the screenshot: img/video/canvas hidden, CSS background images removed, animations off
//     (layout is kept; inline SVG icons are not masked). --no-mask to screenshot media as-is.
//   - --replay <label> answers each bridge call that matches one recorded in <label> (same command + args, in order)
//     with the recorded result instead of calling the host, so "after" sees the same data as "before". Calls with no
//     match go live, so a changed call shows up under Behaviour. Use: capture before; capture after --replay before.
// compare: writes <out>/diff-<A>-<B>.md (+ <route>.diff.png) with Visual, Navigation and Behaviour side by side.
// Visual is "changed N%" above --threshold, "minor (N px)" from --min-px up to it, else "unchanged". Every changed
// or minor route must be explained (intended) or fixed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
}
// .backlog/items/<#>-<slug>/evidence/snapshots for --item, else .run-app/ui-snapshots
function resolveOut() {
  const item = arg('--item', '');
  if (!item) return path.join(root, '.run-app', 'ui-snapshots');
  const items = path.join(root, '.backlog', 'items');
  const dir = fs.readdirSync(items).find((d) => d.startsWith(item + '-') && fs.statSync(path.join(items, d)).isDirectory());
  if (!dir) throw new Error(`no folder .backlog/items/${item}-<slug>/ - create the item first (work-item skill, step 1)`);
  return path.join(items, dir, 'evidence', 'snapshots');
}
const outRoot = resolveOut();
const PORT = process.env.RECHARGE_DEVTOOLS_PORT || 9222;
const DEFAULT_ROUTES = [
  '#/home', '#/library?kind=maps', '#/library?kind=mods', '#/library?kind=skins', '#/library?kind=backgrounds',
  '#/community', '#/notebook', '#/settings', '#/settings?section=appearance', '#/settings/about',
];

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
  const once = (method, cb) => { const l = (m) => { if (m.method === method) { listeners.splice(listeners.indexOf(l), 1); cb(m); } }; listeners.push(l); };
  return { ws, send, evaluate, on: (l) => listeners.push(l), once };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Installed at document start on every load: wraps window.recharge.call (whenever the host sets it) to log every bridge
// command, its args and outcome, and how many are still pending (used to wait for the page to go quiet). With a replay
// table (recorded calls of an earlier capture), a call matching command + args is answered from the table, in order.
const HOOK = (replay) => `(() => {
  window.__snapCalls = []; window.__snapRecord = []; window.__snapPending = 0; window.__snapLast = Date.now();
  const table = ${JSON.stringify(replay || [])};
  const key = (cmd, args) => { try { return cmd + ' ' + JSON.stringify(args ?? null); } catch (e) { return cmd + ' ?'; } };
  const queue = new Map(); for (const r of table) { if (!queue.has(r.key)) queue.set(r.key, []); queue.get(r.key).push(r); }
  const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const rec = (k, cmd, ok, value, error) => { let v; try { v = clone(value); } catch (e) { v = undefined; }
    window.__snapRecord.push({ key: k, cmd, ok, value: v, error }); };
  const wrap = (r) => { if (!r || r.__snapHooked || typeof r.call !== 'function') return r;
    const orig = r.call.bind(r);
    r.call = async (cmd, args) => { window.__snapPending++; window.__snapLast = Date.now(); const k = key(cmd, args);
      try {
        const hit = queue.get(k)?.shift();
        if (hit) {
          window.__snapCalls.push(hit.ok ? { cmd, ok: true } : { cmd, ok: false, error: hit.error });
          rec(k, cmd, hit.ok, hit.value, hit.error);
          if (!hit.ok) throw Object.assign(new Error(hit.error), { __snapReplayed: true });
          return clone(hit.value);
        }
        const v = await orig(cmd, args); window.__snapCalls.push({ cmd, ok: true }); rec(k, cmd, true, v); return v;
      } catch (e) {
        if (!e || !e.__snapReplayed) { const m = String(e && e.message || e); window.__snapCalls.push({ cmd, ok: false, error: m }); rec(k, cmd, false, undefined, m); }
        throw e;
      } finally { window.__snapPending--; window.__snapLast = Date.now(); } };
    r.__snapHooked = true; return r; };
  let stored = wrap(window.recharge);
  try { Object.defineProperty(window, 'recharge', { configurable: true, get: () => stored, set: (v) => { stored = wrap(v); } }); } catch (e) {}
})()`;

// Resolves true once no bridge call is pending, fonts and images are loaded, and nothing happened for quietMs (max 15 s).
const QUIET = (quietMs) => `new Promise((res) => { const t0 = Date.now(); const tick = () => {
  const imgs = [...document.images].every((i) => i.complete);
  const quiet = (window.__snapPending || 0) === 0 && Date.now() - (window.__snapLast || 0) > ${quietMs} && imgs && document.fonts.status === 'loaded';
  if (quiet || Date.now() - t0 > 15000) res(quiet); else setTimeout(tick, 100); }; tick(); })`;

// Hides content that changes between runs without a code change (hub thumbnails, avatars, animated backgrounds).
const MASK = `(() => {
  const st = document.createElement('style'); st.id = '__snapMask';
  st.textContent = 'img,video,canvas,picture,iframe,svg image{visibility:hidden!important}*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';
  document.head.appendChild(st);
  for (const el of document.querySelectorAll('*'))
    if (getComputedStyle(el).backgroundImage.includes('url(')) el.style.setProperty('background-image', 'none', 'important');
  for (const v of document.querySelectorAll('video')) try { v.pause(); } catch (e) {}
  return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))));
})()`;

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
  const replayLabel = arg('--replay', '');
  const mask = !process.argv.includes('--no-mask');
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
  const base0 = (await cdp.evaluate('location.href')).split('#')[0];
  for (const route of routes) {
    events = [];
    const name = fileName(route);
    let replay = [];
    if (replayLabel) {
      const f = path.join(outRoot, replayLabel, name + '.bridge.json');
      if (fs.existsSync(f)) replay = JSON.parse(fs.readFileSync(f, 'utf8'));
      else console.log(`  (no ${replayLabel}/${name}.bridge.json - this route runs live)`);
    }
    const { identifier } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK(replay) });
    // Fresh document per route: every capture starts cold (no page state, no late calls or hash rewrites from the
    // previous page). Leave via about:blank, then load the route; wait for each load event.
    const go = async (url) => { const loaded = new Promise((res) => { const t = setTimeout(() => res(false), 20000);
        cdp.once('Page.loadEventFired', () => { clearTimeout(t); res(true); }); });
      await cdp.send('Page.navigate', { url }); return loaded; };
    await go('about:blank');
    if (!(await go(base0 + route))) console.log('  (no load event within 20 s)');
    await sleep(300);
    // the app may add params (e.g. &sort=new&view=browse); warn only if the page or a requested param differs
    const want = new URL('x:' + route.replace(/^#/, '')), hash = await cdp.evaluate('location.hash');
    const got = new URL('x:' + hash.replace(/^#/, ''));
    if (got.pathname !== want.pathname || [...want.searchParams].some(([k, v]) => got.searchParams.get(k) !== v))
      console.log(`  (page is on ${hash}, expected ${route} - the app redirected)`);
    const quiet = await cdp.evaluate(QUIET(settle));
    if (!quiet) console.log('  (did not go quiet within 15 s)');
    const nav = await cdp.evaluate(NAV);
    const calls = await cdp.evaluate('window.__snapCalls || []');
    const record = await cdp.evaluate('window.__snapRecord || []');
    if (mask) await cdp.evaluate(MASK);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    const base = path.join(dir, name);
    fs.writeFileSync(base + '.png', Buffer.from(shot.data, 'base64'));
    fs.writeFileSync(base + '.nav.json', JSON.stringify(nav, null, 2));
    fs.writeFileSync(base + '.behaviour.json', JSON.stringify({ calls, events }, null, 2));
    fs.writeFileSync(base + '.bridge.json', JSON.stringify(record));
    const errs = calls.filter((c) => !c.ok).length + events.length;
    console.log(`${route.padEnd(32)} nav:${Object.values(nav).flat().length} calls:${calls.length} problems:${errs}${replay.length ? ' replay-table:' + replay.length : ''}`);
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  await cdp.send('Page.navigate', { url: base0 + '#/home' }).catch(() => {}); // leave the app unmasked, on live data
  cdp.ws.close();
  console.log('captured ' + dir + (mask ? ' (media masked)' : '') + (replayLabel ? ` (replaying ${replayLabel})` : ''));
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
    return { ratio: changed / (c.width * c.height), changed, png: c.toDataURL('image/png').split(',')[1] };
  })()`);
  if (r.png) fs.writeFileSync(outPng, Buffer.from(r.png, 'base64'));
  return r;
}

async function compare(la, lb) {
  const threshold = Number(arg('--threshold', '0.001'));
  const minPx = Number(arg('--min-px', '20'));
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
    const visual = pd.sizeMismatch ? `size ${pd.sizeMismatch.join('×')}` : pd.ratio > threshold ? `**changed ${(pd.ratio * 100).toFixed(2)}%**` : pd.changed >= minPx ? `minor (${pd.changed} px)` : 'unchanged';
    const navD = lineDiff(read(A, '.nav.json'), read(B, '.nav.json'));
    const behD = lineDiff(behaviourLines(read(A, '.behaviour.json')), behaviourLines(read(B, '.behaviour.json')));
    const newProblems = behaviourLines(read(B, '.behaviour.json')).problems.length + read(B, '.behaviour.json').calls.filter((c) => !c.ok).length;
    md.push(`| ${n} | ${visual} | ${navD.length ? `**${navD.length} changes**` : 'unchanged'} | ${behD.length ? `**${behD.length} changes**` : 'unchanged'}${newProblems ? ` (${newProblems} problems in ${lb})` : ''} |`);
    if (pd.sizeMismatch || pd.changed >= minPx || navD.length || behD.length) {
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
else { console.error('usage: ui-snapshot.mjs capture <label> [--item <#>] [--routes ...] [--replay <label>] [--no-mask] | compare <labelA> <labelB> [--item <#>]'); process.exit(2); }
