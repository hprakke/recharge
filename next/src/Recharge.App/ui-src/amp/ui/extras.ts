/**
 * The editor's extra panels and overlays: minimap (A2), shortcut sheet (A3), map stats and checks (A6, A7), view options
 * (A9, A10, A12), undo history (A14), the start screen with templates and recent maps (A8, A15) and the co-edit chat (A16).
 * DOM only; the logic they show lives in DOM-free modules (core/minimap, shortcuts, stats, core/prefs, templates, collab/session).
 */
import type { AmpEditor } from '../editor.js';
import { h } from '../../dom.js';
import { modal } from '../../components/modal.js';
import { mapBounds } from '../model.js';
import { cameraBox, fitMinimap, fromMini, toMini } from '../core/minimap.js';
import { shortcutSheet } from '../shortcuts.js';
import { formatBytes, mapStats, validateMap, type Issue } from '../stats.js';
import { VIEW_KINDS, ZOOM_PRESETS, hiddenLayers, toggleKind, zoomText, type RecentMap, type ViewPrefs } from '../core/prefs.js';
import { TEMPLATES, type MapTemplate } from '../templates.js';
import { SNAP_STEPS, snapLabel } from '../core/snap.js';
import { agoText } from '../core/autosave.js';
import { CELL, parseKey } from '../core/types.js';
import { CONTENT } from '../content/index.js';
import { COURSE } from '../content/coursedata.js';
import type { ChatLine } from '../collab/session.js';
import type { Panel } from './panels.js';
import { courseOutlineSection, gotoRow } from './round3.js';

// ---- A2: minimap ----

const MINI_W = 220, MINI_H = 140;
/** Dot colours by content layer, so the minimap reads like the map. */
const MINI_COLORS: Record<string, string> = {
  blocks: '#c9d3c0', spikes: '#ff4f6d', movers: '#4dc8ff', triggers: 'rgba(199,146,255,0.6)', objects: '#ffd24a',
  deco: 'rgba(120,200,120,0.5)', vines: 'rgba(120,200,120,0.5)', moss: 'rgba(120,200,120,0.5)', arrows: '#41f88d', images: 'rgba(255,255,255,0.4)', nodes: '#ff9a3c',
};

export interface Minimap extends Panel { toggle(on?: boolean): boolean; readonly on: boolean }

/** A small picture of the whole map with the camera's box; click or drag in it to move the view there. */
export function minimap(editor: AmpEditor): Minimap {
  const cv = h('canvas', { className: 'amp-minimap', attrs: { width: String(MINI_W), height: String(MINI_H), title: 'Minimap: click to jump (M hides it)' } });
  const el = h('div', { className: 'amp-minimap-wrap', hidden: true }, cv);
  let on = false;
  let dragging = false;
  const jump = (e: PointerEvent): void => {
    const r = cv.getBoundingClientRect();
    const f = fitMinimap(mapBounds(editor.map), editor.camera, MINI_W, MINI_H);
    const [x, y] = fromMini(f, ((e.clientX - r.left) * MINI_W) / r.width, ((e.clientY - r.top) * MINI_H) / r.height);
    editor.centerOn(x, y);
  };
  cv.addEventListener('pointerdown', (e) => { dragging = true; try { cv.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } jump(e); e.stopPropagation(); });
  cv.addEventListener('pointermove', (e) => { if (dragging) jump(e); });
  cv.addEventListener('pointerup', () => { dragging = false; });
  cv.addEventListener('pointercancel', () => { dragging = false; });
  const paint = (): void => {
    if (!on) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const map = editor.map;
    const f = fitMinimap(mapBounds(map), editor.camera, MINI_W, MINI_H);
    ctx.clearRect(0, 0, MINI_W, MINI_H);
    ctx.fillStyle = 'rgba(12,14,13,0.88)';
    ctx.fillRect(0, 0, MINI_W, MINI_H);
    const dot = Math.max(1, CELL * f.scale);
    for (const c of CONTENT) {
      if (c.layer === COURSE) continue;
      ctx.fillStyle = MINI_COLORS[c.layer] ?? '#888';
      for (const [id, data] of Object.entries(map.layers)) {
        if (id !== c.layer && !id.startsWith(c.layer + '@')) continue;
        for (const k of data.keys()) {
          const cell = parseKey(k);
          const [sx, sy] = toMini(f, cell.x * CELL, (cell.y + 1) * CELL);
          ctx.fillRect(sx, sy, dot, dot);
        }
      }
    }
    const b = cameraBox(f, editor.camera);
    ctx.strokeStyle = '#41f88d';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(b.x, b.y, b.w, b.h);
  };
  // repaint at most once a frame, after the editor draws
  let queued = 0;
  return {
    el,
    get on() { return on; },
    toggle(next?: boolean) { on = next ?? !on; el.hidden = !on; paint(); return on; },
    refresh() { if (!on || queued) return; queued = requestAnimationFrame(() => { queued = 0; paint(); }); },
  };
}

// ---- A3: shortcut sheet ----

export function openShortcutSheet(): void {
  const body = h('div', { className: 'amp-keys' });
  for (const g of shortcutSheet()) {
    const list = h('dl', { className: 'amp-keys-list' });
    for (const s of g.items) list.append(h('dt', {}, h('kbd', { text: s.keys })), h('dd', { text: s.what }));
    body.appendChild(h('section', { className: 'amp-keys-group' }, h('h3', { text: g.title }), list));
  }
  modal({ title: 'Keyboard shortcuts', body, actions: [{ label: 'Close', kind: 'primary' }] });
}

// ---- A6 / A7: stats and checks ----

export function statsPanel(editor: AmpEditor): Panel {
  const el = h('div', { className: 'amp-statspanel' }, h('div', { className: 'amp-group', text: 'Map stats' }));
  const grid = h('dl', { className: 'amp-stats' });
  const checks = h('div', { className: 'amp-checks' });
  // G8: the course outline sits between the counts and the checks
  const outline = courseOutlineSection(editor);
  el.append(grid, outline.el, h('div', { className: 'amp-group', text: 'Checks' }), checks);
  let timer = 0;
  const paint = (): void => {
    timer = 0;
    const s = mapStats(editor.map);
    const rows: Array<[string, string]> = [
      ['Tiles', String(s.tiles)], ['Spikes', String(s.spikes)], ['Triggers', String(s.triggers)], ['Movers', String(s.movers)],
      ['Objects', String(s.objects)], ['Scenery', String(s.scenery + s.vines + s.moss)], ['Courses', String(s.courses)],
      ['Size', s.width ? s.width + ' x ' + s.height + ' cells' : '-'], ['File', '~' + formatBytes(s.bytes)],
    ];
    grid.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })]));
    outline.refresh();
    const issues = validateMap(editor.map);
    if (!issues.length) { checks.replaceChildren(h('div', { className: 'amp-check is-ok', text: 'No problems found.' })); return; }
    checks.replaceChildren(...issues.map((i: Issue) => {
      const row = h('button', { className: 'amp-check', attrs: { type: 'button', title: i.at ? 'Show it' : '' }, text: i.text });
      // G3: a click jumps to the problem and flashes its cell
      if (i.at) { const at = i.at; row.addEventListener('click', () => editor.jumpTo(at)); } else row.disabled = true;
      return row;
    }));
  };
  return {
    el,
    // counting walks the whole map and writes the file: wait for a pause in editing
    refresh() { if (!timer) timer = window.setTimeout(paint, 400); },
  };
}

// ---- A9 / A10 / A12: view options ----

export function viewPanel(editor: AmpEditor, prefs: ViewPrefs, save: (p: ViewPrefs) => void, mini: Minimap): Panel {
  const el = h('div', { className: 'amp-viewpanel' }, h('div', { className: 'amp-group', text: 'View' }));
  const apply = (): void => {
    editor.gridOn = prefs.grid;
    editor.gridAlpha = prefs.gridAlpha;
    editor.setHiddenContent(hiddenLayers(prefs.hidden));
    editor.state.snap = prefs.snap;
    editor.ghostOn = prefs.ghost;
    editor.notesOn = prefs.notes;
    editor.setSafeColors(prefs.safeColors);
    editor.redraw();
    save(prefs);
  };
  const gridBox = h('input', { attrs: { type: 'checkbox', 'aria-label': 'Grid' } });
  gridBox.addEventListener('change', () => { prefs.grid = gridBox.checked; apply(); });
  const alpha = h('input', { className: 'amp-range', attrs: { type: 'range', min: '0.1', max: '1', step: '0.05', 'aria-label': 'Grid opacity' } });
  alpha.addEventListener('input', () => { prefs.gridAlpha = Number(alpha.value); apply(); });
  const miniBox = h('input', { attrs: { type: 'checkbox', 'aria-label': 'Minimap' } });
  miniBox.addEventListener('change', () => { prefs.minimap = mini.toggle(miniBox.checked); save(prefs); });
  // B2: snap for off-grid values (a trigger zone's size, a teleport end); B5: the brush ghost; B4: note pins
  const snapSel = h('select', { className: 'amp-select', attrs: { 'aria-label': 'Snap' } });
  for (const s of SNAP_STEPS) snapSel.appendChild(h('option', { text: snapLabel(s), attrs: { value: String(s) } }));
  snapSel.addEventListener('change', () => { prefs.snap = Number(snapSel.value); apply(); });
  const ghostBox = h('input', { attrs: { type: 'checkbox', 'aria-label': 'Brush ghost' } });
  ghostBox.addEventListener('change', () => { prefs.ghost = ghostBox.checked; apply(); });
  const notesBox = h('input', { attrs: { type: 'checkbox', 'aria-label': 'Note pins' } });
  notesBox.addEventListener('change', () => { prefs.notes = notesBox.checked; apply(); });
  // G9: colour-blind safe overlay colours for gates, course lines and trigger zones
  const safeBox = h('input', { attrs: { type: 'checkbox', 'aria-label': 'Colour-blind safe colours' } });
  safeBox.addEventListener('change', () => { prefs.safeColors = safeBox.checked; apply(); });
  el.append(
    h('label', { className: 'amp-row', title: 'Shift+G' }, h('span', { text: 'Grid' }), gridBox),
    h('label', { className: 'amp-row' }, h('span', { text: 'Grid opacity' }), alpha),
    h('label', { className: 'amp-row', title: 'M' }, h('span', { text: 'Minimap' }), miniBox),
    h('label', { className: 'amp-row', title: 'Snap for trigger zone sizes and teleport ends (Shift+S cycles; hold Shift while dragging to flip it)' }, h('span', { text: 'Snap' }), snapSel),
    h('label', { className: 'amp-row', title: 'Show the brush faintly under the pointer before placing' }, h('span', { text: 'Brush ghost' }), ghostBox),
    h('label', { className: 'amp-row', title: 'Show your note pins on the map' }, h('span', { text: 'Note pins' }), notesBox),
    h('label', { className: 'amp-row', title: 'Gates, course lines and trigger zones in colours told apart with any colour-vision deficiency (Okabe-Ito)' }, h('span', { text: 'Colour-blind safe colours' }), safeBox),
    gotoRow(editor),
  );
  const kinds = h('div', { className: 'amp-row amp-kinds' });
  const kindButtons = VIEW_KINDS.map((k) => {
    const b = h('button', { className: 'amp-mini amp-mini-wide', text: k.label, attrs: { type: 'button', title: 'Show / hide ' + k.label.toLowerCase() } });
    b.addEventListener('click', () => { prefs.hidden = toggleKind(prefs.hidden, k.id); apply(); paintKinds(); });
    kinds.appendChild(b);
    return { k, b };
  });
  const paintKinds = (): void => { for (const { k, b } of kindButtons) { const shown = !prefs.hidden.includes(k.id); b.classList.toggle('is-on', shown); b.setAttribute('aria-pressed', String(shown)); } };
  el.append(h('div', { className: 'amp-hint-line', text: 'Show' }), kinds);
  const zooms = h('div', { className: 'amp-row amp-zooms' });
  const readout = h('span', { className: 'amp-zoom-readout' });
  for (const z of ZOOM_PRESETS) {
    const b = h('button', { className: 'amp-mini amp-mini-wide', text: z.label, attrs: { type: 'button' } });
    b.addEventListener('click', () => { if (z.zoom === null) editor.fit(); else editor.setZoom(z.zoom); });
    zooms.appendChild(b);
  }
  el.append(h('div', { className: 'amp-row' }, h('span', { text: 'Zoom' }), readout), zooms);
  apply();
  return {
    el,
    refresh() {
      gridBox.checked = prefs.grid;
      if (document.activeElement !== alpha) alpha.value = String(prefs.gridAlpha);
      miniBox.checked = mini.on;
      if (document.activeElement !== snapSel) snapSel.value = String(prefs.snap);
      ghostBox.checked = prefs.ghost;
      notesBox.checked = prefs.notes;
      safeBox.checked = prefs.safeColors;
      readout.textContent = zoomText(editor.camera.zoom);
      paintKinds();
    },
  };
}

// ---- A14: undo history ----

export function historyPanel(editor: AmpEditor): Panel {
  const el = h('div', { className: 'amp-historypanel' }, h('div', { className: 'amp-group', text: 'History' }));
  const list = h('div', { className: 'amp-history' });
  el.appendChild(list);
  let sig = '';
  return {
    el,
    refresh() {
      // cheap check first: the list is only rebuilt when a step was added, undone or redone
      const next = String(editor.history.version);
      if (next === sig) return;
      sig = next;
      const { steps, done } = editor.history.list();
      const rows: HTMLElement[] = [];
      const start = h('button', { className: 'amp-history-row' + (done === 0 ? ' is-current' : ''), attrs: { type: 'button' }, text: 'Opened' });
      start.addEventListener('click', () => editor.jumpHistory(0));
      rows.push(start);
      steps.forEach((s, i) => {
        const row = h('button', { className: 'amp-history-row' + (i + 1 === done ? ' is-current' : '') + (i + 1 > done ? ' is-undone' : ''), attrs: { type: 'button' }, text: s.label });
        row.addEventListener('click', () => editor.jumpHistory(i + 1));
        rows.push(row);
      });
      // newest first, and only the last 60 (the stack keeps 500)
      list.replaceChildren(...rows.reverse().slice(0, 60));
    },
  };
}

// ---- A8 / A15: the start screen ----

export function startScreen(recent: RecentMap[], onTemplate: (t: MapTemplate) => void, onRecent: (r: RecentMap) => void, now: number): HTMLElement {
  const el = h('div', { className: 'amp-start' });
  const card = h('div', { className: 'amp-start-card' }, h('h2', { text: 'New map' }));
  const tpl = h('div', { className: 'amp-start-templates' });
  for (const t of TEMPLATES) {
    const b = h('button', { className: 'amp-start-tpl', attrs: { type: 'button' } }, h('strong', { text: t.label }), h('span', { className: 'dim', text: t.about }));
    b.addEventListener('click', () => onTemplate(t));
    tpl.appendChild(b);
  }
  card.appendChild(tpl);
  if (recent.length) {
    card.appendChild(h('h3', { text: 'Recent maps' }));
    const list = h('div', { className: 'amp-start-recent' });
    for (const r of recent) {
      const b = h('button', { className: 'amp-start-row', attrs: { type: 'button' } }, h('span', { text: r.name || r.id }), h('span', { className: 'dim', text: agoText(now - r.at) }));
      b.addEventListener('click', () => onRecent(r));
      list.appendChild(b);
    }
    card.appendChild(list);
  }
  el.appendChild(card);
  return el;
}

// ---- A16: co-edit chat ----

export interface ChatBox { el: HTMLElement; paint(lines: ChatLine[]): void; reset(): void }

export function chatBox(send: (text: string) => void): ChatBox {
  const log = h('div', { className: 'amp-chat-log', attrs: { 'aria-live': 'polite' } });
  const input = h('input', { className: 'amp-chat-input', attrs: { type: 'text', placeholder: 'Message the room', maxlength: '300', 'aria-label': 'Room chat' } });
  const head = h('button', { className: 'amp-chat-head', attrs: { type: 'button' }, text: 'Room chat' });
  const el = h('div', { className: 'amp-chat', hidden: true }, head, log, input);
  let open = true, seen = 0, total = 0;
  head.addEventListener('click', () => { open = !open; el.classList.toggle('is-closed', !open); if (open) { seen = total; head.textContent = 'Room chat'; input.focus(); } });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) { send(input.value); input.value = ''; e.preventDefault(); }
    e.stopPropagation();
  });
  return {
    el,
    paint(lines) {
      total = lines.length;
      const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
      log.replaceChildren(...lines.map((l) => h('div', { className: 'amp-chat-line' + (l.mine ? ' is-mine' : '') }, h('b', { text: l.from + ': ' }), h('span', { text: l.text }))));
      if (stick) log.scrollTop = log.scrollHeight;
      if (open) seen = total; else if (total > seen) head.textContent = 'Room chat (' + (total - seen) + ' new)';
    },
    reset() { log.replaceChildren(); seen = total = 0; head.textContent = 'Room chat'; },
  };
}
