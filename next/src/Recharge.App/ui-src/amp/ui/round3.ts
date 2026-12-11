/**
 * Round 3 sections of the editor's panels: course outline (G8), pattern stamps (G4), bulk tile-set replace (G10), go to a
 * cell (G6), mirror the map as a new map (G5) and the best-run ghost (G7). Each is a small Panel that an existing panel
 * mounts inside itself. DOM only; the logic lives in DOM-free modules (core/outline, core/stamps, core/tilereplace,
 * core/goto, core/mirror, sim/ghost).
 */
import type { AmpEditor } from '../editor.js';
import { h } from '../../dom.js';
import { modal } from '../../components/modal.js';
import { toast } from '../../components/toast.js';
import { call, describeError } from '../../bridge.js';
import { go } from '../../navigation.js';
import { toMapJson } from '../model.js';
import { courseOutline, outlineText } from '../core/outline.js';
import { addStamp, readStamps, removeStamp, renameStamp, stampSize, writeStamps, type Stamp } from '../core/stamps.js';
import { replaceTileSetEdits, tileSetCounts } from '../core/tilereplace.js';
import { TILESETS } from '../tiling.js';
import { parseGoto } from '../core/goto.js';
import { mirrorMap } from '../core/mirror.js';
import { mapIdOfHash, readGhost, writeGhost } from '../sim/ghost.js';
import { formatTime } from '../sim/besttimes.js';
import type { DraftStore } from '../core/autosave.js';
import type { Panel } from './panels.js';

/** The page's local storage, or a memory stand-in when it is blocked. */
const memory = new Map<string, string>();
export function localStore(): DraftStore {
  try { if (window.localStorage) return window.localStorage; } catch { /* blocked */ }
  return { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => { memory.set(k, v); }, removeItem: (k) => { memory.delete(k); } };
}

const mini = (text: string, title: string, fn: () => void, wide = true): HTMLButtonElement => {
  const b = h('button', { className: 'amp-mini' + (wide ? ' amp-mini-wide' : ''), text, attrs: { type: 'button', title } });
  b.addEventListener('click', fn);
  return b;
};
/** Typing in a field is not an editor shortcut. */
const keepKeys = (el: HTMLElement): void => { el.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key !== 'Escape') e.stopPropagation(); }); };

// ---- G8: course outline ----

export function courseOutlineSection(editor: AmpEditor): Panel {
  const el = h('div', { className: 'amp-outline' }, h('div', { className: 'amp-group', text: 'Courses' }));
  const list = h('div', { className: 'amp-checks' });
  el.appendChild(list);
  let sig = '';
  return {
    el,
    refresh() {
      const rows = courseOutline(editor.map);
      const next = JSON.stringify(rows);
      if (next === sig) return;
      sig = next;
      if (!rows.length) { list.replaceChildren(h('div', { className: 'amp-hint-line', text: 'No courses yet: place a start gate (S) and an end gate (D).' })); return; }
      list.replaceChildren(...rows.map((r) => {
        const b = h('button', { className: 'amp-check', attrs: { type: 'button', title: 'Frame this course', style: 'border-left:3px solid ' + r.color } },
          h('strong', { text: r.label + (r.problem ? ' (' + r.problem + ')' : '') }), h('br'), h('span', { className: 'dim', text: outlineText(r) }));
        const f = r.frame;
        if (f) b.addEventListener('click', () => editor.frameCells(f.x0, f.y0, f.x1, f.y1)); else b.disabled = true;
        return b;
      }));
    },
  };
}

// ---- G4: stamps ----

export function stampsSection(editor: AmpEditor, say: (text: string, error?: boolean) => void): Panel {
  const store = localStore();
  let stamps: Stamp[] = readStamps(store);
  let picked: string | null = null;
  const el = h('div', { className: 'amp-stamps' }, h('div', { className: 'amp-group', text: 'Stamps' }));
  const list = h('div', { className: 'amp-notes' });
  const save = (list2: Stamp[]): void => {
    stamps = list2;
    if (!writeStamps(store, stamps)) say('Stamps are too big to keep after a restart; they last this session.', true);
    sig = '';
    paint();
  };
  const saveBtn = mini('Save selection as stamp', 'Keep the selection as a stamp for any map', () => {
    const clip = editor.copySelection();
    if (!clip) { say('Select something first (V, then click or drag a box).', true); return; }
    const name = window.prompt('Stamp name', 'Stamp ' + (stamps.length + 1));
    if (name === null) return;
    save(addStamp(stamps, clip, name, Date.now()));
    say('Saved a stamp of ' + clip.items.length + (clip.items.length === 1 ? ' thing' : ' things'));
  });
  el.append(h('div', { className: 'amp-row' }, saveBtn), list, h('div', { className: 'amp-hint-line', text: 'Pick a stamp, then click the map to place it (W). Stamps are kept on this computer for every map.' }));
  let sig = '';
  const paint = (): void => {
    const next = JSON.stringify(stamps.map((s) => [s.id, s.name])) + (picked ?? '') + editor.tool.id;
    if (next === sig) return;
    sig = next;
    if (!stamps.length) { list.replaceChildren(h('div', { className: 'amp-hint-line', text: 'No stamps yet.' })); return; }
    list.replaceChildren(...stamps.map((s) => {
      const on = s.id === picked && editor.tool.id === 'stamp';
      const use = h('button', { className: 'amp-note-row' + (on ? ' is-on' : ''), attrs: { type: 'button', title: stampSize(s) + ' - click, then click the map', 'aria-pressed': String(on) }, text: s.name });
      use.addEventListener('click', () => {
        picked = s.id;
        editor.state.stamp = s.clip;
        editor.setTool('stamp');
        say('Stamp "' + s.name + '": click the map to place it');
        sig = '';
        paint();
      });
      const ren = mini('✎', 'Rename', () => { const n = window.prompt('Stamp name', s.name); if (n !== null) save(renameStamp(stamps, s.id, n)); }, false);
      const del = mini('×', 'Delete this stamp', () => {
        if (picked === s.id) { picked = null; editor.state.stamp = null; }
        save(removeStamp(stamps, s.id));
      }, false);
      return h('div', { className: 'amp-note-item' }, use, ren, del);
    }));
  };
  return {
    el,
    refresh() {
      saveBtn.disabled = !editor.selectionMembers().length;
      paint();
    },
  };
}

// ---- G10: replace one tile set with another ----

export function tileReplaceSection(editor: AmpEditor, say: (text: string, error?: boolean) => void): Panel {
  const el = h('div', { className: 'amp-tilereplace' }, h('div', { className: 'amp-group', text: 'Replace tile set' }));
  const from = h('select', { className: 'amp-select', attrs: { 'aria-label': 'Tile set to replace' } });
  const to = h('select', { className: 'amp-select', attrs: { 'aria-label': 'Replace with' } });
  for (const t of TILESETS) to.appendChild(h('option', { text: t.label, attrs: { value: t.id } }));
  const preview = h('span', { className: 'amp-hint-line' });
  const run = mini('Replace', 'Swap every tile of the first set for the second, across the map (one undo step)', () => {
    const edits = replaceTileSetEdits(editor.map, from.value, to.value);
    if (!edits.length) { say('Nothing to replace.', true); return; }
    editor.editMany(edits);
    say('Replaced ' + edits.length + (edits.length === 1 ? ' tile' : ' tiles'));
    sig = '';
  });
  const count = (): void => {
    const n = replaceTileSetEdits(editor.map, from.value, to.value).length;
    preview.textContent = !from.value ? 'No tiles in the map.' : from.value === to.value ? 'Pick a different set.' : n + (n === 1 ? ' tile' : ' tiles') + ' will change';
    run.disabled = n === 0;
  };
  from.addEventListener('change', count);
  to.addEventListener('change', count);
  el.append(h('div', { className: 'amp-row' }, h('span', { text: 'From' }), from), h('div', { className: 'amp-row' }, h('span', { text: 'To' }), to), h('div', { className: 'amp-row' }, preview, run));
  let sig = '';
  return {
    el,
    refresh() {
      const sets = tileSetCounts(editor.map);
      const next = sets.map((s) => s.id + ':' + s.count).join('|');
      if (next === sig) return;
      sig = next;
      const keep = from.value;
      from.replaceChildren(...sets.map((s) => h('option', { text: s.label + ' (' + s.count + ')', attrs: { value: s.id } })));
      if (sets.some((s) => s.id === keep)) from.value = keep;
      if (to.value === from.value) { const other = TILESETS.find((t) => t.id !== from.value); if (other) to.value = other.id; }
      count();
    },
  };
}

// ---- G6: go to a cell ----

export function gotoRow(editor: AmpEditor): HTMLElement {
  const input = h('input', { className: 'amp-tag-input', attrs: { type: 'text', placeholder: 'x, y', 'aria-label': 'Go to cell', spellcheck: 'false', title: 'A cell ("12, -3") or level units ("384u, -96u"); Enter to go' } });
  keepKeys(input);
  const goBtn = mini('Go', 'Centre the view on that cell', () => jump(), false);
  const jump = (): void => {
    const c = parseGoto(input.value);
    input.classList.toggle('is-bad', !c);
    if (c) editor.jumpTo(c);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); jump(); } });
  return h('div', { className: 'amp-row' }, h('span', { text: 'Go to' }), input, goBtn);
}

// ---- G5: mirror the whole map as a new map ----

export function mirrorButton(editor: AmpEditor): HTMLButtonElement {
  return mini('Mirror as new map', 'Save a left-right mirrored copy of this map as a new map, then open it', () => {
    if (!editor.map.layers || !Object.values(editor.map.layers).some((d) => d.size)) { toast('The map is empty: nothing to mirror.', 'error'); return; }
    modal({
      title: 'Mirror as a new map?',
      body: 'A left-right mirrored copy of "' + editor.map.name + '" is saved as a new map and opened. This map is not changed (unsaved changes here are kept as a draft).',
      actions: [
        { label: 'Cancel', kind: 'secondary' },
        { label: 'Mirror', kind: 'primary', onClick: () => { void saveMirror(editor); } },
      ],
    });
  });
}

async function saveMirror(editor: AmpEditor): Promise<void> {
  try {
    const { map, kept } = mirrorMap(editor.map);
    const assets = map.images.filter((i) => i.url.startsWith('data:')).map((i) => ({ name: i.name, b64: i.url.slice(i.url.indexOf(',') + 1) }));
    const result = await call<{ id: string }>('amp.save', { name: map.name, map: JSON.stringify(toMapJson(map)), ...(assets.length ? { assets } : {}) });
    toast('Saved the mirrored map' + (kept ? ' (' + kept + ' object' + (kept === 1 ? '' : 's') + ' from the original file kept in place)' : ''), 'success');
    go('#/amp/' + encodeURIComponent(result.id));
  } catch (error) {
    toast('Could not mirror the map: ' + describeError(error), 'error');
  }
}

// ---- G7: the best run's ghost ----

export function ghostSection(editor: AmpEditor): Panel {
  const store = localStore();
  editor.replay = readGhost(store, mapIdOfHash(window.location.hash));
  editor.onReplay = (g) => writeGhost(store, mapIdOfHash(window.location.hash), g);
  const box = h('input', { attrs: { type: 'checkbox', 'aria-label': 'Best-run ghost' } });
  box.addEventListener('change', () => { editor.replayOn = box.checked; editor.redraw(); });
  const text = h('span', { className: 'amp-hint-line' });
  const clear = mini('Clear ghost', 'Forget the best-run ghost', () => { editor.replay = null; writeGhost(store, mapIdOfHash(window.location.hash), null); editor.redraw(); editor.onState(); });
  const el = h('div', { className: 'amp-ghost' },
    h('label', { className: 'amp-row', title: 'Your quickest finish, drawn on the map and racing your next run' }, h('span', { text: 'Best-run ghost' }), box),
    h('div', { className: 'amp-row' }, text, clear));
  return {
    el,
    refresh() {
      box.checked = editor.replayOn;
      const g = editor.replay;
      text.textContent = g ? 'Ghost: ' + formatTime(g.frames) : 'Finish a run to record one';
      clear.disabled = !g;
    },
  };
}
