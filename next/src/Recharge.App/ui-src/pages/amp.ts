/** The Amplifier: a full-window map editor (route #/amp/new or #/amp/<map folder>). The page wires panels to the editor; the editor hosts tools. */
import { call, describeError } from '../bridge.js';
import { h } from '../dom.js';
import { go } from '../navigation.js';
import { toast } from '../components/toast.js';
import { modal } from '../components/modal.js';
import { updateStatus } from '../settings/api.js';
import { loadAtlas } from '../amp/atlas.js';
import { AmpEditor } from '../amp/editor.js';
import { demoMap } from '../amp/demo.js';
import { emptyMap, fromMapJson, toMapJson } from '../amp/model.js';
import type { AmpMap } from '../amp/core/map.js';
import type { InstalledData } from '../lib/library.js';
import { backgroundPanel, brushPicker, layersPanel, propertiesPanel, rulesPanel, statusBar, toolPalette } from '../amp/ui/panels.js';
import { TOOLS } from '../amp/tools/index.js';
import { clearPreviewCache } from '../amp/preview.js';
import type { PageModule } from '../router.js';
import { currentUser } from '../account/session.js';
import { LiveRoom } from '../amp/collab/social.js';
import { joinLink, parseRoomCode, peerColor as peerColorOf } from '../amp/collab/session.js';
import { AUTOSAVE_MS, agoText, clearDraft, readDraft, writeDraft, type DraftStore } from '../amp/core/autosave.js';
import { readPrefs, readRecent, rememberRecent, forgetRecent, writePrefs } from '../amp/core/prefs.js';
import { CLIP_MAX_CHARS, CLIP_STORE_KEY, parseClip, serializeClip, type Clip } from '../amp/clipboard.js';
import { exportFileName, exportSize } from '../amp/core/minimap.js';
import { mapBounds } from '../amp/model.js';
import { renderPreviewCanvas } from '../amp/preview.js';
import { chatBox, historyPanel, minimap, openShortcutSheet, startScreen, statsPanel, viewPanel } from '../amp/ui/extras.js';
import { mapInfoPanel, notesPanel, openNoteDialog, playtestPanel, selectSimilar, selectionPanel, versionsPanel } from '../amp/ui/workbench.js';
import { addNote, editNote, moveNotes, noteAt, readNotes, removeNote, writeNotes, type Note } from '../amp/core/notes.js';
import { moveVersions, pushVersion, readVersions, type Version } from '../amp/core/versions.js';
import { clearBest, moveBest, readBest, recordFinish, timedCourse } from '../amp/sim/besttimes.js';
import { nextSnap, snapLabel } from '../amp/core/snap.js';

// The Amplifier is beta-only for now: on the stable channel it shows a "coming soon" dialog instead of opening.
// Fails open (editor shown) if the channel can't be read, so beta is never blocked by a transient error.
async function ampBetaOnly(): Promise<boolean> {
  try {
    const status = await updateStatus();
    return status.channel !== 'beta';
  } catch {
    return false;
  }
}

interface LoadResult { id: string; map: string; assets?: Record<string, string> }
interface SaveResult { id: string }

let teardown: (() => void) | null = null;

/** Local storage, or a throwaway one when it is unavailable (so the editor still runs). */
function storage(): DraftStore {
  try { if (window.localStorage) return window.localStorage; } catch { /* blocked */ }
  const mem = new Map<string, string>();
  return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { mem.set(k, v); }, removeItem: (k) => { mem.delete(k); } };
}

/** A4: the app-wide clipboard (kept across maps; also in local storage so it survives a restart). */
let appClip: Clip | null = null;
function readClip(store: DraftStore): Clip | null {
  if (appClip) return appClip;
  try { appClip = parseClip(store.getItem(CLIP_STORE_KEY)); } catch { appClip = null; }
  return appClip;
}
function writeClip(store: DraftStore, clip: Clip): void {
  appClip = clip;
  const text = serializeClip(clip);
  try { if (text.length <= CLIP_MAX_CHARS) store.setItem(CLIP_STORE_KEY, text); else store.removeItem(CLIP_STORE_KEY); } catch { /* memory only */ }
}

/** A5: save a canvas as a PNG file through a download link. */
function downloadCanvas(cv: HTMLCanvasElement, name: string): void {
  const a = h('a', { attrs: { href: cv.toDataURL('image/png'), download: name } });
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** A social server without co-editing rooms answers 404: say that plainly instead of "Not found". */
function coEditError(error: unknown): string {
  const text = describeError(error);
  return /not found|404/i.test(text) ? "Co-editing isn't available on the Recharge server yet." : 'Co-edit failed: ' + text;
}

async function open(id: string | undefined): Promise<{ map: AmpMap; id: string | null }> {
  if (!id || id === 'new') return { map: emptyMap(), id: null };
  if (id === 'demo' || id === 'demo-play') return { map: demoMap(), id: null };
  const loaded = await call<LoadResult>('amp.load', { id });
  const map = fromMapJson(JSON.parse(loaded.map) as Record<string, unknown>);
  // fill each image's data URL (for drawing) from the bytes the bridge read out of the map's assets/ folder
  if (loaded.assets) for (const img of map.images) { const url = loaded.assets[img.name]; if (url) img.url = url; }
  return { map, id: loaded.id };
}

export const ampPage: PageModule = {
  title: 'Amplifier',
  async mount(el, route): Promise<void> {
    teardown?.();
    // STABLE GATE: the Amplifier map maker is beta-only for now (full editor on beta).
    if (await ampBetaOnly()) {
      el.appendChild(h('p', { className: 'dim', text: 'The Amplifier map maker is coming to the stable release soon.' }));
      modal({
        title: 'Amplifier',
        body: 'Only available in beta for now!',
        actions: [{ label: 'OK', kind: 'primary' }],
        onClose: () => go('#/library'),
      });
      return;
    }
    let opened: { map: AmpMap; id: string | null };
    try {
      opened = await open(route.params.id);
    } catch (error) {
      el.appendChild(h('p', { className: 'dim', text: 'Could not open that map: ' + describeError(error) }));
      toast('Could not open the map: ' + describeError(error), 'error');
      return;
    }
    let mapId = opened.id;
    let dirty = false;
    const store = storage();
    // A1: the draft key this session writes under (the folder once saved, 'new' before)
    const routeId = route.params.id;
    const special = routeId === 'demo' || routeId === 'demo-play';
    if (mapId) rememberRecent(store, { id: mapId, name: opened.map.name, at: Date.now() });

    const atlas = await loadAtlas();
    const canvas = h('canvas', { className: 'amp-canvas' });
    const status = h('span', { className: 'amp-status dim', text: mapId ? 'Opened ' + mapId : 'New map' });
    const nameInput = h('input', { className: 'amp-name', attrs: { type: 'text', value: opened.map.name, 'aria-label': 'Map name', spellcheck: 'false', maxlength: '60' } });
    const undoButton = h('button', { className: 'btn btn-ghost', attrs: { type: 'button', title: 'Undo (Ctrl+Z)' } }, h('span', { text: 'Undo' }));
    const redoButton = h('button', { className: 'btn btn-ghost', attrs: { type: 'button', title: 'Redo (Ctrl+Y)' } }, h('span', { text: 'Redo' }));
    const fitButton = h('button', { className: 'btn btn-ghost', attrs: { type: 'button', title: 'Fit the map in view (F)' } }, h('span', { text: 'Fit' }));
    const testButton = h('button', { className: 'btn btn-ghost', attrs: { type: 'button', title: 'Save, then launch the game straight into this map' } }, h('span', { text: 'Test in game' }));
    const uploadButton = h('button', { className: 'btn btn-ghost', attrs: { type: 'button', title: 'Save, then open your uploads to share this map' } }, h('span', { text: 'Upload' }));
    const saveButton = h('button', { className: 'btn btn-primary amp-save', attrs: { type: 'button', title: 'Save (Ctrl+S)' } }, h('span', { text: 'Save' }));
    const backButton = h('button', { className: 'btn btn-ghost', attrs: { type: 'button' } }, h('span', { text: 'Back' }));
    const loadButton = h('button', { className: 'btn btn-ghost', attrs: { type: 'button', title: 'Open a saved map' } }, h('span', { text: 'Load map' }));
    const coButton = h('button', { className: 'btn btn-ghost amp-co-btn', attrs: { type: 'button', title: 'Edit this map live with friends' } }, h('span', { text: 'Co-edit' }));
    const exportButton = h('button', { className: 'btn btn-ghost', attrs: { type: 'button', title: 'Save a picture of the view or the whole map (PNG)' } }, h('span', { text: 'Export PNG' }));
    const keysButton = h('button', { className: 'btn btn-ghost amp-keys-btn', attrs: { type: 'button', title: 'Keyboard shortcuts (?)', 'aria-label': 'Keyboard shortcuts' } }, h('span', { text: '?' }));
    const roomChip = h('div', { className: 'amp-room', hidden: true });

    const editor = new AmpEditor(canvas, opened.map, atlas);
    // (the stats panel recounts after map edits only, not on every hover)
    let onEdited = (): void => {};
    const markDirty = (): void => { dirty = true; status.textContent = 'Unsaved changes'; onEdited(); };
    const tools = toolPalette(editor);
    const picker = brushPicker(editor, atlas);
    const rules = rulesPanel(editor, markDirty);
    const layers = layersPanel(editor);
    const backdrop = backgroundPanel(editor);
    const props = propertiesPanel(editor);
    const bar = statusBar(editor);
    const prefs = readPrefs(store);
    const mini = minimap(editor);
    mini.toggle(prefs.minimap);
    const view = viewPanel(editor, prefs, (p) => writePrefs(store, p), mini);
    const stats = statsPanel(editor);
    const hist = historyPanel(editor);
    const say = (text: string, error = false): void => { status.textContent = text; if (error) toast(text, 'error'); };
    const selPanel = selectionPanel(editor, say);
    // B4: note pins, kept in local storage by map folder (never in the map file)
    const setNotes = (list: Note[]): void => { editor.notes = list; if (!special) writeNotes(store, mapId, list); editor.redraw(); refresh(); };
    const editNoteAt = (at: { x: number; y: number }, note: Note | null): void => {
      openNoteDialog(note, (text, color) => setNotes(note ? editNote(editor.notes, note.id, text, color) : addNote(editor.notes, at, text, color)), () => { if (note) setNotes(removeNote(editor.notes, note.id)); });
    };
    editor.notes = special ? [] : readNotes(store, mapId);
    editor.onNoteRequest = (at) => editNoteAt(at, noteAt(editor.notes, at));
    const notesP = notesPanel(editor, (n) => editNoteAt({ x: n.x, y: n.y }, n), (id) => setNotes(removeNote(editor.notes, id)));
    const info = mapInfoPanel(editor, atlas, () => currentUser()?.username ?? editor.map.authors[0] ?? '', () => markDirty());
    // B7: best times per course, by map folder
    const bestNow = (): { course: string | null; frames: number | null } => {
      const course = timedCourse(editor.map);
      return { course, frames: course && !special ? readBest(store, mapId)[course] ?? null : null };
    };
    editor.onFinish = (frames) => {
      const course = timedCourse(editor.map);
      if (!course || special) return;
      const r = recordFinish(store, mapId, course, frames);
      editor.playtest.best = r.best;
      editor.playtest.newBest = r.improved && r.previous !== null;
      if (r.improved) status.textContent = 'New best: ' + (frames / 60).toFixed(2) + 's';
      refresh();
    };
    const play = playtestPanel(editor, { best: bestNow, clearBest: () => { const c = timedCourse(editor.map); if (c) clearBest(store, mapId, c); editor.playtest.best = null; refresh(); } }, (on) => { editor.heatOn = on; editor.redraw(); refresh(); });
    // B9: the last saves of this map (read once, then updated on each save)
    let versions: Version[] = mapId ? readVersions(store, mapId) : [];
    const restoreVersion = (v: Version): void => {
      modal({
        title: 'Restore this version?',
        body: 'Go back to the save from ' + agoText(Date.now() - v.at) + ' (' + new Date(v.at).toLocaleString() + '). What is open now is replaced and the undo history starts over; save afterwards to keep it.',
        actions: [
          { label: 'Cancel', kind: 'secondary' },
          { label: 'Restore', kind: 'primary', onClick: () => {
            try {
              const m = fromMapJson(JSON.parse(v.map) as Record<string, unknown>);
              for (const img of m.images) { const had = editor.map.images.find((i) => i.name === img.name); if (had) img.url = had.url; }
              editor.setMap(m);
              nameInput.value = m.name;
              markDirty();
              status.textContent = 'Restored the save from ' + agoText(Date.now() - v.at);
            } catch (error) {
              toast('Could not restore that version: ' + describeError(error), 'error');
            }
          } },
        ],
      });
    };
    const versionsP = versionsPanel(() => versions, restoreVersion);
    onEdited = () => stats.refresh();
    stats.refresh();
    const refresh = (): void => {
      tools.refresh(); picker.refresh(); rules.refresh(); layers.refresh(); backdrop.refresh(); props.refresh(); bar.refresh();
      view.refresh(); hist.refresh(); mini.refresh();
      selPanel.refresh(); notesP.refresh(); info.refresh(); play.refresh(); versionsP.refresh();
      if (!editor.playtest.newBest) editor.playtest.best = bestNow().frames;
      undoButton.disabled = !editor.history.canUndo;
      redoButton.disabled = !editor.history.canRedo;
    };
    editor.onChange = markDirty;
    editor.onState = refresh;
    editor.onDraw = () => mini.refresh();

    const side = h('div', { className: 'amp-side' }, picker.el);
    const inspector = h('div', { className: 'amp-inspector' }, props.el, selPanel.el, layers.el, view.el, info.el, notesP.el, play.el, backdrop.el, rules.el, stats.el, hist.el, versionsP.el);
    const top = h('div', { className: 'amp-bar' }, backButton, nameInput, undoButton, redoButton, fitButton, h('span', { className: 'amp-spacer' }), roomChip, status, coButton, loadButton, exportButton, testButton, uploadButton, saveButton, keysButton);
    const chat = chatBox((text) => { if (live?.say(text)) chat.paint(live.session.chat); });
    const stage = h('div', { className: 'amp-stage' }, canvas, mini.el, chat.el);
    const body = h('div', { className: 'amp-body' }, tools.el, stage, inspector, side);
    const root = h('div', { className: 'amp-root' }, top, body, bar.el);
    document.body.appendChild(root);
    document.body.classList.add('amp-open');

    undoButton.addEventListener('click', () => editor.undo());
    redoButton.addEventListener('click', () => editor.redo());
    fitButton.addEventListener('click', () => editor.fit());
    nameInput.addEventListener('input', () => { editor.map.name = nameInput.value; markDirty(); });

    let saving = false;
    const save = async (): Promise<void> => {
      if (saving) return;
      saving = true;
      saveButton.disabled = true;
      status.textContent = 'Saving…';
      try {
        const name = nameInput.value.trim() || 'Untitled map';
        editor.map.name = name;
        // freshly uploaded images (not yet on disk) ride along as base64; the bridge writes them to the map's assets/ folder
        const assets = editor.map.images
          .filter((i) => i.dirty && i.url)
          .map((i) => ({ name: i.name, b64: i.url.slice(i.url.indexOf(',') + 1) }));
        const json = JSON.stringify(toMapJson(editor.map));
        const result = await call<SaveResult>('amp.save', { ...(mapId ? { id: mapId } : {}), name, map: json, ...(assets.length ? { assets } : {}) });
        for (const i of editor.map.images) i.dirty = false;
        if (!mapId) window.history.replaceState(null, '', '#/amp/' + encodeURIComponent(result.id));
        clearDraft(store, mapId);
        // a first save (or a save into another folder): the notes, best times and versions follow the map
        if (mapId !== result.id && !special) { moveNotes(store, mapId, result.id); moveBest(store, mapId, result.id); if (mapId) moveVersions(store, mapId, result.id); }
        mapId = result.id;
        clearDraft(store, mapId);
        if (!special) versions = pushVersion(store, mapId, { at: Date.now(), name, map: json });
        rememberRecent(store, { id: mapId, name, at: Date.now() });
        clearPreviewCache();
        dirty = false;
        status.textContent = 'Saved as ' + result.id;
        toast('Saved ' + name, 'success');
      } catch (error) {
        status.textContent = 'Save failed: ' + describeError(error);
        toast('Could not save: ' + describeError(error), 'error');
      } finally {
        saving = false;
        saveButton.disabled = false;
      }
    };
    saveButton.addEventListener('click', () => void save());

    // Test in game: save the map to the library, then start the game modded into it (game.testMap uses the loader's
    // autoplay.txt on a fresh launch so the map opens as a new game, not the main menu; it falls back to a live intent).
    const testInGame = async (): Promise<void> => {
      testButton.disabled = true;
      try {
        await save();
        if (!mapId || dirty) return;
        status.textContent = 'Launching the game…';
        await call('game.testMap', { folder: mapId });
        status.textContent = 'Launched ' + mapId;
        toast('Launching IGTAP into ' + (nameInput.value.trim() || mapId) + '. Other mods are off until you close the game.', 'success');
      } catch (error) {
        status.textContent = 'Could not launch: ' + describeError(error);
        toast('Could not launch the game: ' + describeError(error), 'error');
      } finally {
        testButton.disabled = false;
      }
    };
    testButton.addEventListener('click', () => void testInGame());
    uploadButton.addEventListener('click', () => {
      void save().then(() => { if (mapId && !dirty) go('#/library?kind=maps&view=uploads'); });
    });

    // Load map: a dropdown of saved maps; picking one opens it (same route the library's Edit uses).
    let loadMenu: HTMLElement | null = null;
    function onLoadDocDown(e: PointerEvent): void {
      if (loadMenu && !loadMenu.contains(e.target as Node) && !loadButton.contains(e.target as Node)) closeLoadMenu();
    }
    const closeLoadMenu = (): void => {
      loadMenu?.remove();
      loadMenu = null;
      document.removeEventListener('pointerdown', onLoadDocDown, true);
    };
    loadButton.addEventListener('click', () => {
      if (loadMenu) { closeLoadMenu(); return; }
      void (async (): Promise<void> => {
        let maps: { folder: string; name: string }[];
        try {
          const data = await call<InstalledData>('library.installed');
          maps = (data.maps || []).map((m) => ({ folder: m.folder, name: m.name })).sort((a, b) => a.name.localeCompare(b.name));
        } catch (error) {
          toast('Could not list maps: ' + describeError(error), 'error');
          return;
        }
        const menu = h('div', { className: 'amp-load-menu' });
        menu.style.cssText = 'position:fixed;z-index:1000;min-width:220px;max-height:60vh;overflow:auto;background:var(--panel,#1b1d1a);border:1px solid var(--border,#333a33);border-radius:8px;padding:4px;box-shadow:0 10px 28px rgba(0,0,0,.45)';
        const note = (text: string): void => { const n = h('div', { text }); n.style.cssText = 'padding:6px 10px;opacity:.6;font-size:13px'; menu.appendChild(n); };
        if (dirty) note('Unsaved changes will be lost');
        if (!maps.length) note('No saved maps yet');
        for (const m of maps) {
          const row = h('button', { attrs: { type: 'button' } }, h('span', { text: m.name || m.folder }));
          row.style.cssText = 'display:block;width:100%;text-align:left;padding:7px 10px;background:transparent;border:0;color:inherit;border-radius:6px;cursor:pointer;font:inherit;white-space:nowrap';
          if (m.folder === mapId) row.style.opacity = '.5';
          row.addEventListener('mouseenter', () => { row.style.background = 'rgba(255,255,255,.08)'; });
          row.addEventListener('mouseleave', () => { row.style.background = 'transparent'; });
          row.addEventListener('click', () => { closeLoadMenu(); if (m.folder !== mapId) go('#/amp/' + encodeURIComponent(m.folder)); });
          menu.appendChild(row);
        }
        const r = loadButton.getBoundingClientRect();
        menu.style.top = Math.round(r.bottom + 4) + 'px';
        menu.style.right = Math.round(window.innerWidth - r.right) + 'px';
        document.body.appendChild(menu);
        loadMenu = menu;
        document.addEventListener('pointerdown', onLoadDocDown, true);
      })();
    });

    let confirming = false;
    backButton.addEventListener('click', () => {
      if (dirty && !confirming) {
        confirming = true;
        backButton.querySelector('span')!.textContent = 'Discard changes?';
        window.setTimeout(() => { confirming = false; const s = backButton.querySelector('span'); if (s) s.textContent = 'Back'; }, 4000);
        return;
      }
      // leaving on purpose: a draft is not a crash to recover from
      dirty = false;
      clearDraft(store, mapId);
      // a map never saved takes its notes and best times with it (the next new map starts clean)
      if (!mapId && !special) { writeNotes(store, null, []); clearBest(store, null); }
      go('#/library?kind=maps');
    });

    // ---- A1: autosave drafts and recovery ----
    const writeNow = (): void => {
      if (!dirty || special) return;
      try { writeDraft(store, { mapId: mapId ?? '', name: editor.map.name, at: Date.now(), map: JSON.stringify(toMapJson(editor.map)) }); } catch { /* a map that will not serialize is not autosaved */ }
    };
    const autosaveTimer = window.setInterval(writeNow, AUTOSAVE_MS);
    window.addEventListener('beforeunload', writeNow);
    const draft = special ? null : readDraft(store, mapId, Date.now());

    // ---- A5: export a picture ----
    exportButton.addEventListener('click', () => {
      const name = nameInput.value.trim() || 'map';
      modal({
        title: 'Export PNG',
        body: 'Save a picture of what is on screen now, or of the whole map.',
        actions: [
          { label: 'Current view', kind: 'secondary', onClick: () => { downloadCanvas(editor.renderView(), exportFileName(name, 'view')); } },
          { label: 'Whole map', kind: 'primary', onClick: () => {
            const size = exportSize(mapBounds(editor.map));
            const cv = size && renderPreviewCanvas(toMapJson(editor.map), atlas, size.width, size.height);
            if (!cv) { toast('The map is empty: nothing to export.', 'error'); return; }
            downloadCanvas(cv, exportFileName(name, 'map'));
          } },
        ],
      });
    });
    keysButton.addEventListener('click', () => openShortcutSheet());

    // ---- A4 / A13: clipboard ----
    const pasteCell = (): { x: number; y: number } => editor.hover ?? editor.camera.cellAt(editor.camera.width / 2, editor.camera.height / 2);
    const copy = (cut: boolean): void => {
      const clip = editor.copySelection();
      if (!clip) { toast('Select something to ' + (cut ? 'cut' : 'copy') + ' first (V, then click or drag a box).', 'error'); return; }
      writeClip(store, clip);
      if (cut) editor.deleteSelection();
      status.textContent = (cut ? 'Cut ' : 'Copied ') + clip.items.length + (clip.items.length === 1 ? ' thing' : ' things');
    };
    const paste = (): void => {
      const clip = readClip(store);
      if (!clip) { toast('Nothing to paste: copy a selection first (Ctrl+C).', 'error'); return; }
      const n = editor.paste(clip, pasteCell());
      status.textContent = n ? 'Pasted ' + n + (n === 1 ? ' thing' : ' things') : 'Nothing pasted (locked layer)';
    };

    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
      const k = e.key.toLowerCase();
      // During playtest the sim's own capturing listener handles movement + T/F/C/R/Escape; the edit shortcuts below still run so you can keep building.
      const playing = editor.playtest.active;
      if (e.ctrlKey || e.metaKey) {
        if (k === 's') { e.preventDefault(); void save(); }
        else if (k === 'z') { e.preventDefault(); if (e.shiftKey) editor.redo(); else editor.undo(); }
        else if (k === 'y') { e.preventDefault(); editor.redo(); }
        else if (k === 'c') { e.preventDefault(); copy(false); }
        else if (k === 'x') { e.preventDefault(); copy(true); }
        else if (k === 'v') { e.preventDefault(); paste(); }
        else if (k === 'd') { e.preventDefault(); const n = editor.duplicate(); if (!n) toast('Select something to duplicate first.', 'error'); }
        else if (k === 'a' && e.shiftKey) { e.preventDefault(); say(selectSimilar(editor)); }
        return;
      }
      if (e.altKey) return;
      if (e.key === '?') { e.preventDefault(); openShortcutSheet(); return; }
      if (e.shiftKey && k === 'g') { prefs.grid = !prefs.grid; editor.gridOn = prefs.grid; writePrefs(store, prefs); editor.redraw(); refresh(); return; }
      if (k === 'm') { prefs.minimap = mini.toggle(); writePrefs(store, prefs); refresh(); return; }
      if (!playing && k === '1') { editor.setZoom(1); return; }
      if (!playing && k === '2') { editor.setZoom(2); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { editor.deleteSelection(); return; }
      if (k === 't') { if (!playing) editor.startPlaytest(); return; }
      if (k === 'f') { if (!playing) editor.fit(); return; }
      if (k === '[') { editor.setSize(editor.state.size - 1); return; }
      if (k === ']') { editor.setSize(editor.state.size + 1); return; }
      if (k === ',') { const why = editor.rotate(1); if (why) say(why, true); return; }
      if (k === '.') { const why = editor.rotate(-1); if (why) say(why, true); return; }
      if (k === 'h') { const why = editor.flip(e.shiftKey ? 'y' : 'x'); if (why) say(why, true); return; }
      if (e.shiftKey && k === 's') { prefs.snap = nextSnap(prefs.snap); editor.state.snap = prefs.snap; writePrefs(store, prefs); say('Snap: ' + snapLabel(prefs.snap)); refresh(); return; }
      const hit = TOOLS.find((x) => x.hotkey.toLowerCase() === k);
      if (hit) editor.setTool(hit.id);
    };
    window.addEventListener('keydown', onKey);

    editor.layout();
    editor.fit();
    if (route.params.id === 'demo-play') {
      // the example, already mid-run (a headless snapshot cannot press keys): the player has ridden the platform for 2.5 seconds
      editor.startPlaytest();
      for (let i = 0; i < 150; i++) editor.playtest.tick(i < 40 ? 0 : 2);
      editor.camera.x = editor.playtest.state.x; editor.camera.y = editor.playtest.state.y + 40; editor.camera.zoom = 1.2;
      editor.redraw();
    }
    refresh();

    // A1 / A8 / A15: a crashed session's draft comes first; a fresh map offers templates and recent maps
    const joinCode = typeof route.query?.join === 'string' ? parseRoomCode(String(route.query.join)) : null;
    let startEl: HTMLElement | null = null;
    const closeStart = (): void => { startEl?.remove(); startEl = null; };
    const offerStart = (): void => {
      if (mapId || special || joinCode || routeId !== 'new') return;
      startEl = startScreen(readRecent(store), (t) => {
        closeStart();
        const m = t.build(nameInput.value.trim() || 'Untitled map');
        editor.setMap(m);
        editor.fit();
        if (t.id !== 'empty') markDirty();
      }, (r) => {
        closeStart();
        void call('amp.load', { id: r.id }).then(() => go('#/amp/' + encodeURIComponent(r.id)), () => { forgetRecent(store, r.id); toast('That map is gone; removed it from the list.', 'error'); offerStart(); });
      }, Date.now());
      stage.appendChild(startEl);
    };
    if (draft) {
      modal({
        title: 'Recover unsaved map?',
        body: '"' + draft.name + '" has changes from ' + agoText(Date.now() - draft.at) + ' that were never saved (the editor closed without saving). Recover them?',
        actions: [
          { label: 'Discard', kind: 'secondary', onClick: () => { clearDraft(store, mapId); offerStart(); } },
          { label: 'Recover', kind: 'primary', onClick: () => {
            try {
              const m = fromMapJson(JSON.parse(draft.map) as Record<string, unknown>);
              // images already on disk keep their pictures; fresh uploads were in the draft's file names only
              for (const img of m.images) { const had = editor.map.images.find((i) => i.name === img.name); if (had) img.url = had.url; }
              editor.setMap(m);
              nameInput.value = m.name;
              editor.fit();
              markDirty();
              status.textContent = 'Recovered unsaved changes';
            } catch (error) {
              toast('Could not recover the draft: ' + describeError(error), 'error');
            }
          } },
        ],
      });
    } else offerStart();

    // #29/#30: co-editing. A room on the social server; edits and cursors go live, joiners start from the host's map.
    let live: LiveRoom | null = null;
    const peerLayer = h('div', { className: 'amp-peers', attrs: { 'aria-hidden': 'true' } });
    document.body.appendChild(peerLayer);
    let peerTimer = 0;
    /** A17: the peer whose view this editor follows, or null. */
    let following: string | null = null;
    let lastPointer: [number, number] | null = null;
    let sentView = '';
    const follow = (name: string | null): void => {
      following = name;
      status.textContent = name ? 'Following ' + name + ' (click their name again, or pan, to stop)' : 'Stopped following';
      paintRoom();
    };
    const paintPeers = (): void => {
      if (!live) { peerLayer.replaceChildren(); return; }
      if (following) {
        const p = live.session.peers.get(following);
        if (!p) follow(null);
        else if (p.view) {
          if (Math.abs(editor.camera.x - p.view.x) > 0.5 || Math.abs(editor.camera.y - p.view.y) > 0.5 || Math.abs(editor.camera.zoom - p.view.zoom) > 0.001) {
            editor.camera.x = p.view.x; editor.camera.y = p.view.y; editor.camera.zoom = p.view.zoom; editor.redraw(); refresh();
          }
        } else if (Math.abs(editor.camera.x - p.x) > 0.5 || Math.abs(editor.camera.y - p.y) > 0.5) editor.centerOn(p.x, p.y);
      }
      // the camera moved without the pointer (wheel, fit, follow): tell the others where this view is now
      const v = Math.round(editor.camera.x) + ',' + Math.round(editor.camera.y) + ',' + editor.camera.zoom.toFixed(3);
      if (v !== sentView && lastPointer && live.pointer(lastPointer[0], lastPointer[1], { x: editor.camera.x, y: editor.camera.y, zoom: editor.camera.zoom }) !== false) sentView = v;
      const r = canvas.getBoundingClientRect();
      const nodes: HTMLElement[] = [];
      for (const p of live.session.livePeers()) {
        const [sx, sy] = editor.camera.toScreen(p.x, p.y);
        if (sx < 0 || sy < 0 || sx > r.width || sy > r.height) continue;
        const dot = h('div', { className: 'amp-peer', attrs: { style: 'left:' + (r.left + sx) + 'px;top:' + (r.top + sy) + 'px;--peer:' + p.color } });
        dot.appendChild(h('span', { className: 'amp-peer-name', text: p.name }));
        nodes.push(dot);
      }
      peerLayer.replaceChildren(...nodes);
    };
    const stopPeers = (): void => { window.clearInterval(peerTimer); peerTimer = 0; peerLayer.remove(); };
    const paintRoom = (): void => {
      coButton.hidden = !!live;
      roomChip.hidden = !live;
      chat.el.hidden = !live;
      if (!live) chat.reset();
      if (!live) { roomChip.replaceChildren(); return; }
      const room = live;
      const code = h('button', { className: 'amp-room-code', attrs: { type: 'button', title: 'Copy the room code' }, text: room.code });
      code.addEventListener('click', () => { void navigator.clipboard?.writeText(room.code).then(() => toast('Room code copied', 'success'), () => undefined); });
      const people = h('span', { className: 'amp-room-people' });
      for (const name of room.session.members) {
        const mine = name.toLowerCase() === room.session.me.toLowerCase();
        const chip = h(mine ? 'span' : 'button', { className: 'amp-room-person' + (following === name ? ' is-following' : ''), text: name, attrs: { style: '--peer:' + (mine ? 'var(--green)' : peerColorOf(name)), ...(mine ? {} : { type: 'button', title: following === name ? 'Stop following ' + name : 'Follow ' + name + '\'s view' }) } });
        if (!mine) chip.addEventListener('click', () => follow(following === name ? null : name));
        people.appendChild(chip);
      }
      const leave = h('button', { className: 'btn btn-ghost', attrs: { type: 'button' }, text: room.isHost ? 'End' : 'Leave' });
      leave.addEventListener('click', () => { void room.leave(); live = null; following = null; paintRoom(); paintPeers(); status.textContent = room.isHost ? 'Room closed' : 'Left the room'; });
      // A18: copy the code, or a link that opens the editor and joins
      const copyCode = h('button', { className: 'amp-mini amp-room-copy', attrs: { type: 'button', title: 'Copy the room code' }, text: 'Copy code' });
      copyCode.addEventListener('click', () => { void navigator.clipboard?.writeText(room.code).then(() => toast('Room code copied', 'success'), () => undefined); });
      const copyLink = h('button', { className: 'amp-mini amp-room-copy', attrs: { type: 'button', title: 'Copy a join link (paste it in Co-edit, or open it in Recharge)' }, text: 'Copy link' });
      copyLink.addEventListener('click', () => { void navigator.clipboard?.writeText(joinLink(room.code)).then(() => toast('Join link copied', 'success'), () => undefined); });
      roomChip.replaceChildren(h('span', { className: 'amp-room-label', text: room.isHost ? 'Hosting' : 'Co-editing' }), code, copyCode, copyLink, people, leave);
    };
    const roomHost = {
      map: () => editor.map,
      setMap: (m: AmpMap) => { editor.setMap(m); nameInput.value = m.name; editor.fit(); },
      changed: () => { paintRoom(); markDirty(); if (live) chat.paint(live.session.chat); },
      closed: (reason: string) => { live = null; following = null; paintRoom(); paintPeers(); toast(reason, 'error'); },
      chat: () => { if (live) chat.paint(live.session.chat); },
    };
    const startLive = (room: LiveRoom): void => {
      live = room;
      paintRoom();
      window.clearInterval(peerTimer);
      peerTimer = window.setInterval(paintPeers, 60);
    };
    canvas.addEventListener('pointermove', (e) => {
      if (!live) return;
      const r = canvas.getBoundingClientRect();
      const [x, y] = editor.camera.toLevel(e.clientX - r.left, e.clientY - r.top);
      lastPointer = [x, y];
      live.pointer(x, y, { x: editor.camera.x, y: editor.camera.y, zoom: editor.camera.zoom });
    });
    // panning or zooming yourself stops following
    canvas.addEventListener('pointerdown', (e) => { if (following && (e.button === 1 || e.button === 2)) follow(null); });
    canvas.addEventListener('wheel', () => { if (following) follow(null); }, { passive: true });
    const openCoEdit = (prefill = ''): void => {
      const me = currentUser()?.username;
      if (!me) { toast('Sign in to co-edit maps.', 'error'); return; }
      const input = h('input', { className: 'amp-room-input', attrs: { type: 'text', placeholder: 'Room code or join link', maxlength: '80', spellcheck: 'false', 'aria-label': 'Room code' } }) as HTMLInputElement;
      const body = h('div', { className: 'amp-co-dialog' },
        h('p', { text: 'Host a room for this map and give friends its code, or join a friend\'s room. Everyone edits the same map live; each person saves their own copy. Joining replaces the map open here, so save it first.' }),
        input);
      input.value = prefill;
      modal({
        title: 'Co-edit',
        body,
        actions: [
          { label: 'Join', kind: 'secondary', onClick: () => {
            const code = parseRoomCode(input.value);
            if (!code) { toast('A room code is 10 letters and digits (or paste a join link).', 'error'); return false; }
            void LiveRoom.join(me, code, roomHost).then((room) => { startLive(room); status.textContent = 'Joining ' + code + '…'; },
              (error) => toast(coEditError(error), 'error'));
            return undefined;
          } },
          { label: 'Host a room', kind: 'primary', onClick: () => {
            void LiveRoom.host(me, nameInput.value.trim() || 'Untitled map', roomHost).then((room) => {
              startLive(room);
              void navigator.clipboard?.writeText(room.code).catch(() => undefined);
              toast('Room ' + room.code + ' is open (code copied). Friends join with Co-edit → Join.', 'success');
            }, (error) => toast(coEditError(error), 'error'));
            return undefined;
          } },
        ],
      });
    };
    coButton.addEventListener('click', () => openCoEdit());
    // A18: a join link (#/amp/new?join=CODE) opens the Co-edit dialog with the code filled in
    if (joinCode) openCoEdit(joinCode);

    // handles for tests and headless snapshots
    (window as unknown as { __amp?: unknown }).__amp = { editor, save, refresh, testInGame };

    teardown = () => {
      // an editor closed with unsaved work keeps a fresh draft (recovered on the next open)
      writeNow();
      window.clearInterval(autosaveTimer);
      window.removeEventListener('beforeunload', writeNow);
      closeStart();
      void live?.leave();
      stopPeers();
      closeLoadMenu();
      window.removeEventListener('keydown', onKey);
      editor.dispose();
      root.remove();
      document.body.classList.remove('amp-open');
      delete (window as unknown as { __amp?: unknown }).__amp;
      teardown = null;
    };
  },
  unmount(): void { teardown?.(); },
};
