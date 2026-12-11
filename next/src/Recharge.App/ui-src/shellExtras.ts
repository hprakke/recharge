/** App-shell extras (round 2, H1 H3 H4 H5 H6): first-launch tour, diagnostics report, offline indicator, UI sounds and
 *  the window title's unread count. Pure helpers first (tested), then the DOM wiring. */
import { h } from './dom.js';
import { call, type AppInfo, type GameInfo } from './bridge.js';
import { modal } from './components/modal.js';
import { toast } from './components/toast.js';
import { onUnread, unreadCount } from './social/unread.js';

// ---- H6: window title ----

/** "(3) Library · Recharge" while there are unread messages; the plain title otherwise. Idempotent. */
export function titleWithCount(title: string, unread: number): string {
  const base = title.replace(/^\(\d+\+?\)\s+/, '');
  if (unread <= 0) return base;
  return '(' + (unread > 99 ? '99+' : String(unread)) + ') ' + base;
}

function initTitle(): void {
  const apply = (): void => {
    const next = titleWithCount(document.title, unreadCount());
    if (next !== document.title) document.title = next;
  };
  const el = document.querySelector('title');
  if (el) new MutationObserver(apply).observe(el, { childList: true, characterData: true, subtree: true });
  onUnread(apply);
  apply();
}

// ---- H4: offline indicator ----

function initOffline(): void {
  const chip = h('div', { className: 'offline-chip', attrs: { role: 'status', 'aria-live': 'polite' }, text: 'Offline', title: 'No network connection: the hub and social features will come back when you reconnect.' });
  chip.hidden = true;
  const bell = document.getElementById('topbar-bell');
  if (bell && bell.parentNode) bell.parentNode.insertBefore(chip, bell);
  else (document.getElementById('topbar') || document.body).appendChild(chip);
  const paint = (): void => { chip.hidden = navigator.onLine !== false; };
  window.addEventListener('online', () => { paint(); toast('Back online', 'success'); });
  window.addEventListener('offline', paint);
  paint();
}

// ---- H5: UI sounds ----

const SOUND_KEY = 'recharge.sounds';
export function soundsEnabled(): boolean {
  try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; }
}
export function setSounds(on: boolean): void {
  try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch { /* not remembered */ }
}

/** Frequency and length of the tiny synthesized click for each kind of control. */
export function clickTone(kind: 'primary' | 'tab' | 'plain'): { freq: number; ms: number } {
  if (kind === 'primary') return { freq: 880, ms: 45 };
  if (kind === 'tab') return { freq: 660, ms: 30 };
  return { freq: 520, ms: 22 };
}

let audio: AudioContext | null = null;
function blip(kind: 'primary' | 'tab' | 'plain'): void {
  try {
    if (!audio) audio = new AudioContext();
    const { freq, ms } = clickTone(kind);
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.035, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + ms / 1000);
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + ms / 1000);
  } catch { /* no audio device: stay quiet */ }
}

function initSounds(): void {
  document.addEventListener('click', (event) => {
    if (!soundsEnabled()) return;
    const el = (event.target as HTMLElement | null)?.closest?.('button, a, [role="tab"]') as HTMLElement | null;
    if (!el) return;
    blip(el.classList.contains('btn-primary') ? 'primary' : el.classList.contains('tab') || el.classList.contains('nav-item') ? 'tab' : 'plain');
  }, true);
}

// ---- H1: first-launch tour ----

export interface TourStep { selector: string; title: string; text: string }
export const TOUR: TourStep[] = [
  { selector: '.nav-item[data-id="library"]', title: 'Library', text: 'Maps, mods, skins and backgrounds: browse the hub and install with one click. Number keys switch tabs.' },
  { selector: '.nav-item[data-id="amp"]', title: 'Amplifier', text: 'Build your own maps, test them in game and co-edit with friends.' },
  { selector: '.nav-item[data-id="community"]', title: 'Community', text: 'Forum, players, friends and messages, with servers and voice.' },
  { selector: '#search-input', title: 'Search and commands', text: 'Ctrl+K searches the page you are on. Ctrl+P jumps anywhere or runs an action.' },
  { selector: '.nav-item[data-id="settings"]', title: 'Settings', text: 'Point Recharge at your game, pick a theme and accent, and back up your preferences.' },
];
const TOUR_KEY = 'recharge.tourDone';

/** The tour shows once, on a first launch, and never once finished or skipped. */
export function tourDue(stored: string | null): boolean {
  return stored !== '1';
}

export function startTour(steps: TourStep[] = TOUR): void {
  const usable = steps.filter((s) => document.querySelector(s.selector));
  if (usable.length === 0) return;
  let i = 0;
  const veil = h('div', { className: 'tour-veil' });
  const ring = h('div', { className: 'tour-ring' });
  const card = h('div', { className: 'tour-card', attrs: { role: 'dialog', 'aria-live': 'polite' } });
  const finish = (): void => {
    try { localStorage.setItem(TOUR_KEY, '1'); } catch { /* shows again next time */ }
    veil.remove(); ring.remove(); card.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); finish(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); show(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(i - 1); }
  };
  const show = (n: number): void => {
    if (n >= usable.length) { finish(); return; }
    i = Math.max(0, n);
    const step = usable[i];
    const target = document.querySelector(step.selector) as HTMLElement;
    const r = target.getBoundingClientRect();
    Object.assign(ring.style, { left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
    card.replaceChildren(
      h('div', { className: 'tour-count', text: (i + 1) + ' / ' + usable.length }),
      h('h3', { className: 'tour-title', text: step.title }),
      h('p', { className: 'tour-text', text: step.text }),
    );
    const row = h('div', { className: 'tour-actions' });
    const skip = h('button', { className: 'btn btn-ghost', text: 'Skip', attrs: { type: 'button' } });
    skip.addEventListener('click', finish);
    const next = h('button', { className: 'btn btn-primary', text: i === usable.length - 1 ? 'Done' : 'Next', attrs: { type: 'button' } });
    next.addEventListener('click', () => show(i + 1));
    row.append(skip, next);
    card.appendChild(row);
    const left = Math.min(window.innerWidth - 340, r.right + 18);
    const top = Math.min(window.innerHeight - 200, Math.max(12, r.top));
    Object.assign(card.style, { left: Math.max(12, left) + 'px', top: top + 'px' });
    next.focus();
  };
  document.body.append(veil, ring, card);
  document.addEventListener('keydown', onKey, true);
  show(0);
}

function initTour(): void {
  let stored: string | null = null;
  try { stored = localStorage.getItem(TOUR_KEY); } catch { return; }
  if (!tourDue(stored)) return;
  // Give the first page and any update/changelog popup a moment; never stack on top of a dialog.
  window.setTimeout(() => { if (!document.querySelector('.modal-overlay')) startTour(); }, 1800);
}

// ---- H3: diagnostics ----

export interface DiagnosticsInfo {
  app?: AppInfo | null;
  game?: string | null;
  loader?: { state?: string; detail?: string } | null;
  channel?: string | null;
  userAgent?: string;
  screen?: string;
  errors?: string[];
}

/** A plain-text report for bug reports. No usernames, tokens or file contents; the game path keeps only its last folder. */
export function diagnosticsReport(info: DiagnosticsInfo, now = new Date()): string {
  const gameFolder = info.game ? info.game.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '' : '';
  const lines = [
    'Recharge diagnostics — ' + now.toISOString(),
    'App: ' + (info.app?.version || '?') + (info.channel ? ' (' + info.channel + ')' : ''),
    '.NET: ' + (info.app?.dotnet || '?'),
    'Engine: ' + (info.app?.engine || '?'),
    'Game: ' + (info.game ? 'found (…/' + gameFolder + ')' : 'not found'),
    'Loader: ' + (info.loader?.state || '?') + (info.loader?.detail ? ' — ' + info.loader.detail : ''),
    'Screen: ' + (info.screen || '?'),
    'Agent: ' + (info.userAgent || '?'),
  ];
  const errors = (info.errors || []).slice(-10);
  if (errors.length) lines.push('', 'Recent errors:', ...errors.map((e) => '  ' + e.slice(0, 300)));
  return lines.join('\n');
}

const recentErrors: string[] = [];
function captureErrors(): void {
  window.addEventListener('error', (e) => { recentErrors.push(String(e.message || e.error || 'error')); if (recentErrors.length > 20) recentErrors.shift(); });
  window.addEventListener('unhandledrejection', (e) => { const r = e.reason; recentErrors.push(r instanceof Error ? r.message : String(r)); if (recentErrors.length > 20) recentErrors.shift(); });
}

export async function openDiagnostics(): Promise<void> {
  const text = await gatherDiagnostics();
  const pre = h('pre', { className: 'diag-report', text });
  modal({
    title: 'Diagnostics',
    body: pre,
    actions: [
      { label: 'Copy report', kind: 'primary', onClick: () => { void navigator.clipboard?.writeText(text).then(() => toast('Report copied', 'success'), () => toast('Could not copy', 'error')); return false; } },
      { label: 'Close' },
    ],
  });
}

/** The diagnostics report text for this machine right now (bridge calls that fail just leave their line blank). */
export async function gatherDiagnostics(): Promise<string> {
  const settle = <T>(p: Promise<T>): Promise<T | null> => p.then((v) => v, () => null);
  const [app, game, loader, status] = await Promise.all([
    settle(call<AppInfo>('app.info')),
    settle(call<GameInfo>('game.find')),
    settle(call<{ state?: string; detail?: string }>('loader.status')),
    settle(call<{ channel?: string }>('updates.status')),
  ]);
  return diagnosticsReport({
    app, game: game?.path || null, loader, channel: status?.channel || null,
    userAgent: navigator.userAgent, screen: window.innerWidth + '×' + window.innerHeight + ' @' + window.devicePixelRatio + 'x',
    errors: recentErrors,
  });
}

export function initShellExtras(): void {
  captureErrors();
  initTitle();
  initOffline();
  initSounds();
  initTour();
}
