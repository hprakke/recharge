/**
 * Round 2 panels of the editor: selection tools (B3 turn / mirror, B10 select all of a kind), note pins (B4), map info with a
 * library-card preview (B6), playtest best time and death heatmap (B7, B8) and local version history (B9).
 * DOM only; the logic lives in DOM-free modules (core/transform, core/selectKind, core/notes, core/mapinfo, sim/besttimes,
 * sim/heatmap, core/versions).
 */
import type { AmpEditor } from '../editor.js';
import type { Atlas } from '../atlas.js';
import { h } from '../../dom.js';
import { modal } from '../../components/modal.js';
import { toMapJson, mapBounds } from '../model.js';
import { renderPreviewCanvas } from '../preview.js';
import { kindOfSelection, membersOfKind, selectableKinds } from '../core/selectKind.js';
import { NOTE_COLORS, NOTE_MAX_CHARS, type Note } from '../core/notes.js';
import { addTag, cardBlurb, descriptionIssue, extractTags, removeTag, DESCRIPTION_MAX } from '../core/mapinfo.js';
import { formatTime } from '../sim/besttimes.js';
import { binDeaths } from '../sim/heatmap.js';
import { agoText } from '../core/autosave.js';
import type { Version } from '../core/versions.js';
import type { Panel } from './panels.js';
import { ghostSection, mirrorButton, stampsSection, tileReplaceSection } from './round3.js';

// ---- B3 / B10: selection ----

export function selectionPanel(editor: AmpEditor, say: (text: string, error?: boolean) => void): Panel {
  const el = h('div', { className: 'amp-selpanel' }, h('div', { className: 'amp-group', text: 'Selection' }));
  const btn = (text: string, title: string, fn: () => void): HTMLButtonElement => {
    const b = h('button', { className: 'amp-mini', text, attrs: { type: 'button', title } });
    b.addEventListener('click', fn);
    return b;
  };
  const report = (why: string | null, done: string): void => { if (why) say(why, true); else say(done); };
  const turnL = btn('↺', 'Turn the selection left (,)', () => report(editor.rotate(1), 'Turned left'));
  const turnR = btn('↻', 'Turn the selection right (.)', () => report(editor.rotate(-1), 'Turned right'));
  const flipX = btn('⇋', 'Mirror left-right (H)', () => report(editor.flip('x'), 'Mirrored left-right'));
  const flipY = btn('⇵', 'Mirror up-down (Shift+H)', () => report(editor.flip('y'), 'Mirrored up-down'));
  el.appendChild(h('div', { className: 'amp-row' }, h('span', { text: 'Turn / mirror' }), h('span', { className: 'amp-btns' }, turnL, turnR, flipX, flipY)));

  const kind = h('select', { className: 'amp-select amp-kind-select', attrs: { 'aria-label': 'Kind to select' } });
  const all = h('button', { className: 'amp-mini amp-mini-wide', text: 'Select all', attrs: { type: 'button', title: 'Select every one of this kind (in visible, unlocked layers)' } });
  const similar = h('button', { className: 'amp-mini amp-mini-wide', text: 'Select similar', attrs: { type: 'button', title: 'Select everything placed with the same brush as the selection (Ctrl+Shift+A)' } });
  all.addEventListener('click', () => {
    const list = membersOfKind(editor.map, kind.value);
    editor.selectMembers(list);
    say(list.length ? 'Selected ' + list.length : 'Nothing of that kind to select');
  });
  similar.addEventListener('click', () => say(selectSimilar(editor)));
  el.append(h('div', { className: 'amp-row' }, kind, all), h('div', { className: 'amp-row' }, similar));
  // G4 / G10: stamps and the tile-set swap live with the selection tools
  const stamps = stampsSection(editor, say);
  const swap = tileReplaceSection(editor, say);
  el.append(stamps.el, swap.el);
  let sig = '';
  return {
    el,
    refresh() {
      const kinds = selectableKinds(editor.map);
      const next = kinds.map((k) => k.id + ':' + k.count).join('|');
      if (next !== sig) {
        sig = next;
        const keep = kind.value;
        kind.replaceChildren(...kinds.map((k) => h('option', { text: k.label + ' (' + k.count + ')', attrs: { value: k.id } })));
        if (kinds.some((k) => k.id === keep)) kind.value = keep;
      }
      all.disabled = !kinds.length;
      similar.disabled = !kindOfSelection(editor.map, editor.state.selection);
      stamps.refresh();
      swap.refresh();
    },
  };
}

/** B10: select everything placed with the same brush as the primary selection. Returns a status line. */
export function selectSimilar(editor: AmpEditor): string {
  const k = kindOfSelection(editor.map, editor.state.selection);
  if (!k) return 'Select one thing first; Select similar picks every one like it.';
  const list = membersOfKind(editor.map, k.content, k.brush ?? undefined);
  // keep the clicked thing as the primary
  const sel = editor.state.selection;
  const ordered = sel ? [sel, ...list.filter((m) => m.layer !== sel.layer || m.key !== sel.key)] : list;
  editor.selectMembers(ordered);
  return 'Selected ' + ordered.length + ' like it';
}

// ---- B4: notes ----

/** The dialog for a note at a cell: new (no `note`) or edit. `save(text, color)`; an empty text deletes. */
export function openNoteDialog(note: Note | null, save: (text: string, color: string) => void, remove: () => void): void {
  const text = h('textarea', { className: 'amp-note-text', attrs: { rows: '3', maxlength: String(NOTE_MAX_CHARS), placeholder: 'A note for yourself (never exported to the game)', 'aria-label': 'Note text' } });
  text.value = note?.text ?? '';
  let color: string = note?.color ?? NOTE_COLORS[0];
  const swatches = h('div', { className: 'amp-note-colors' });
  const paint = (): void => { for (const s of Array.from(swatches.children)) s.classList.toggle('is-on', (s as HTMLElement).dataset.color === color); };
  for (const c of NOTE_COLORS) {
    const s = h('button', { className: 'amp-note-swatch', attrs: { type: 'button', 'aria-label': 'Colour ' + c, style: '--note:' + c } });
    s.dataset.color = c;
    s.addEventListener('click', () => { color = c; paint(); });
    swatches.appendChild(s);
  }
  paint();
  // typing is not an editor shortcut (Esc still closes the dialog)
  text.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
  const actions = [
    ...(note ? [{ label: 'Delete', kind: 'secondary' as const, onClick: () => { remove(); } }] : []),
    { label: note ? 'Save' : 'Pin note', kind: 'primary' as const, onClick: () => { save(text.value, color); } },
  ];
  modal({ title: note ? 'Edit note' : 'New note', body: h('div', { className: 'amp-note-dialog' }, text, swatches), actions });
  window.setTimeout(() => text.focus(), 0);
}

export function notesPanel(editor: AmpEditor, edit: (note: Note) => void, remove: (id: string) => void): Panel {
  const el = h('div', { className: 'amp-notespanel' }, h('div', { className: 'amp-group', text: 'Notes' }));
  const list = h('div', { className: 'amp-notes' });
  el.append(list, h('div', { className: 'amp-hint-line', text: 'N, then click the map to pin one. Notes stay on this computer and are never exported to the game.' }));
  let sig = '';
  return {
    el,
    refresh() {
      const next = JSON.stringify(editor.notes);
      if (next === sig) return;
      sig = next;
      if (!editor.notes.length) { list.replaceChildren(h('div', { className: 'amp-hint-line', text: 'No notes yet.' })); return; }
      list.replaceChildren(...editor.notes.map((n) => {
        const go = h('button', { className: 'amp-note-row', attrs: { type: 'button', title: 'Show it (' + n.x + ', ' + n.y + ')', style: '--note:' + n.color }, text: n.text });
        go.addEventListener('click', () => editor.centerOnCell({ x: n.x, y: n.y }));
        const ed = h('button', { className: 'amp-mini', text: '✎', attrs: { type: 'button', title: 'Edit' } });
        ed.addEventListener('click', () => edit(n));
        const del = h('button', { className: 'amp-mini', text: '×', attrs: { type: 'button', title: 'Delete' } });
        del.addEventListener('click', () => remove(n.id));
        return h('div', { className: 'amp-note-item' }, go, ed, del);
      }));
    },
  };
}

// ---- B6: map info with a library-card preview ----

export function mapInfoPanel(editor: AmpEditor, atlas: Atlas, author: () => string, changed: () => void): Panel {
  const el = h('div', { className: 'amp-infopanel' }, h('div', { className: 'amp-group', text: 'Map info' }));
  const desc = h('textarea', { className: 'amp-desc', attrs: { rows: '4', maxlength: String(DESCRIPTION_MAX + 200), placeholder: 'What is this map? Add #tags so players can find it.', 'aria-label': 'Description' } });
  const count = h('span', { className: 'amp-hint-line amp-desc-count' });
  const tagInput = h('input', { className: 'amp-tag-input', attrs: { type: 'text', placeholder: '#tag', maxlength: '33', 'aria-label': 'Add a tag', spellcheck: 'false' } });
  const tags = h('div', { className: 'amp-tags' });
  const card = h('div', { className: 'amp-cardprev', attrs: { 'aria-label': 'Library card preview' } });
  const thumb = h('div', { className: 'amp-cardprev-media' });
  const title = h('div', { className: 'amp-cardprev-name' });
  const by = h('div', { className: 'amp-cardprev-author' });
  const blurb = h('div', { className: 'amp-cardprev-desc' });
  const chips = h('div', { className: 'amp-cardprev-tags' });
  card.append(thumb, h('div', { className: 'amp-cardprev-body' }, title, by, blurb, chips));
  el.append(desc, count, h('div', { className: 'amp-row' }, tagInput), tags, h('div', { className: 'amp-hint-line', text: 'Library card preview' }), card);
  // G5
  el.append(h('div', { className: 'amp-row' }, mirrorButton(editor)));

  const setDesc = (text: string): void => {
    editor.map.description = text;
    if (desc.value !== text) desc.value = text;
    changed();
    paint();
  };
  desc.addEventListener('input', () => setDesc(desc.value));
  desc.addEventListener('keydown', (e) => e.stopPropagation());
  tagInput.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter' && e.key !== ',' && e.key !== ' ') return;
    e.preventDefault();
    const next = addTag(editor.map.description, tagInput.value);
    tagInput.value = '';
    if (next !== editor.map.description) setDesc(next);
  });

  let thumbTimer = 0;
  let thumbSig = '';
  const paintThumb = (): void => {
    thumbTimer = 0;
    const cv = mapBounds(editor.map) ? renderPreviewCanvas(toMapJson(editor.map), atlas, 320, 180) : null;
    thumb.replaceChildren(cv ?? h('div', { className: 'amp-cardprev-empty', text: 'Empty map' }));
  };
  const paint = (): void => {
    const d = editor.map.description;
    const list = extractTags(d);
    tags.replaceChildren(...list.map((t) => {
      const chip = h('button', { className: 'amp-tag', attrs: { type: 'button', title: 'Remove #' + t }, text: '#' + t + ' ×' });
      chip.addEventListener('click', () => setDesc(removeTag(editor.map.description, t)));
      return chip;
    }));
    const issue = descriptionIssue(d);
    count.textContent = issue ?? d.trim().length + ' / ' + DESCRIPTION_MAX;
    count.classList.toggle('is-bad', !!issue);
    title.textContent = editor.map.name || 'Untitled map';
    by.textContent = 'by ' + (author() || 'you');
    blurb.textContent = cardBlurb(d) || 'No description yet.';
    chips.replaceChildren(...list.slice(0, 4).map((t) => h('span', { className: 'amp-cardprev-tag', text: '#' + t })));
  };
  return {
    el,
    refresh() {
      if (document.activeElement !== desc && desc.value !== editor.map.description) desc.value = editor.map.description;
      paint();
      // the picture is a full render: only after edits settle, and only when the map changed
      const v = String(editor.history.version) + ':' + editor.map.name;
      if (v !== thumbSig && el.offsetParent !== null) { thumbSig = v; window.clearTimeout(thumbTimer); thumbTimer = window.setTimeout(paintThumb, 800); }
    },
  };
}

// ---- B7 / B8: playtest records ----

export interface PlaytestPanelHost { best(): { course: string | null; frames: number | null }; clearBest(): void }

export function playtestPanel(editor: AmpEditor, host: PlaytestPanelHost, toggleHeat: (on: boolean) => void): Panel {
  const el = h('div', { className: 'amp-playpanel' }, h('div', { className: 'amp-group', text: 'Playtest' }));
  const bestText = h('span', { className: 'amp-best' });
  const clear = h('button', { className: 'amp-mini amp-mini-wide', text: 'Reset best', attrs: { type: 'button', title: 'Forget the best time for this course' } });
  clear.addEventListener('click', () => host.clearBest());
  const heatBox = h('input', { attrs: { type: 'checkbox', 'aria-label': 'Death heatmap' } });
  heatBox.addEventListener('change', () => toggleHeat(heatBox.checked));
  const deaths = h('span', { className: 'amp-hint-line' });
  const clearHeat = h('button', { className: 'amp-mini amp-mini-wide', text: 'Clear deaths', attrs: { type: 'button' } });
  clearHeat.addEventListener('click', () => { editor.deathLog = []; editor.redraw(); editor.onState(); });
  el.append(
    h('div', { className: 'amp-row' }, h('span', { text: 'Best time' }), bestText),
    h('div', { className: 'amp-row' }, clear),
    h('label', { className: 'amp-row', title: 'Where the playtest player died, across runs' }, h('span', { text: 'Death heatmap' }), heatBox),
    h('div', { className: 'amp-row' }, deaths, clearHeat),
  );
  // G7
  const ghost = ghostSection(editor);
  el.appendChild(ghost.el);
  return {
    el,
    refresh() {
      const b = host.best();
      bestText.textContent = !b.course ? 'no course' : b.frames ? formatTime(b.frames) : '-';
      clear.disabled = !b.frames;
      heatBox.checked = editor.heatOn;
      const heat = binDeaths(editor.deathLog);
      deaths.textContent = heat.total ? heat.total + (heat.total === 1 ? ' death' : ' deaths') + ', worst spot ' + heat.max : 'No deaths yet';
      clearHeat.disabled = !heat.total;
      ghost.refresh();
    },
  };
}

// ---- B9: local version history ----

export function versionsPanel(list: () => Version[], restore: (v: Version) => void): Panel {
  const el = h('div', { className: 'amp-versionspanel' }, h('div', { className: 'amp-group', text: 'Saved versions' }));
  const rows = h('div', { className: 'amp-history' });
  el.append(rows, h('div', { className: 'amp-hint-line', text: 'The last 20 saves, kept on this computer.' }));
  let sig = '';
  return {
    el,
    refresh() {
      const vs = list();
      const next = vs.map((v) => v.at).join(',');
      if (next === sig && rows.childElementCount) return;
      sig = next;
      if (!vs.length) { rows.replaceChildren(h('div', { className: 'amp-hint-line', text: 'Save the map to start its history.' })); return; }
      const now = Date.now();
      rows.replaceChildren(...vs.map((v, i) => {
        const b = h('button', { className: 'amp-history-row' + (i === 0 ? ' is-current' : ''), attrs: { type: 'button', title: new Date(v.at).toLocaleString() + ' - click to restore' } }, h('span', { text: (i === 0 ? 'Latest: ' : '') + agoText(now - v.at) }), h('span', { className: 'dim', text: ' ' + v.name }));
        b.addEventListener('click', () => restore(v));
        return b;
      }));
    },
  };
}
