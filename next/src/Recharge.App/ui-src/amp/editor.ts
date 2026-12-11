/**
 * The editor host: owns the camera, the history, the picture cache and the input, and runs whichever tool is active.
 * It knows nothing about any one tool or content type; those come from tools/ and content/.
 */
import type { Atlas } from './atlas.js';
import type { ContentType } from './content/types.js';
import { brushOf, contentById, contentOfLayer, PAINTABLE } from './content/index.js';
import { COURSE } from './content/course.js';
import { addLayer, dataLayer, layerIdOf, moveLayer, removeLayer, type Role } from './core/layers.js';
import { onBackdropLoaded, type BackdropId } from './backdrop.js';
import { onDecoLoaded } from './deco-art.js';
import { onMossLoaded } from './moss-art.js';
import { onVineLoaded } from './vine-art.js';
import { onCourseArtLoaded } from './course-view.js';
import { onImageLoaded, setActiveImageMap } from './images.js';
import { Camera } from './core/camera.js';
import { History } from './core/history.js';
import type { AmpMap } from './core/map.js';
import { CELL, parseKey, type Cell } from './core/types.js';
import { MAX_ZOOM, MIN_ZOOM } from './core/camera.js';
import { mapBounds } from './model.js';
import { Playtest } from './sim/playtest.js';
import { ChunkCache, drawBackground, drawCourse, drawGrid, drawLive, highlightCells } from './render.js';
import { loadBaseLevel, isOverlayMap } from './baseLevel.js';
import { TOOLS, toolById } from './tools/index.js';
import { copySelection, duplicateOffset, pasteEdits, selectionOrigin, type Clip } from './clipboard.js';
import type { EditorState, PointerInfo, Tool, ToolApi } from './tools/types.js';
import { ghostPlan } from './tools/ghost.js';
import { transformSelection, type TransformOp } from './core/transform.js';
import type { Note } from './core/notes.js';
import { addDeaths, binDeaths, heatColor, HEAT_BIN } from './sim/heatmap.js';
import { DEFAULT_SNAP } from './core/snap.js';
import { withOpacity, type LayerOpacity } from './core/layerview.js';
import { setSafeColors } from './core/palette.js';
import { betterGhost, ghostAt, type Ghost } from './sim/ghost.js';
import { timedCourse } from './sim/besttimes.js';
import { playerBox } from './sim/step.js';

export class AmpEditor {
  map: AmpMap;
  readonly camera = new Camera();
  readonly history = new History();
  readonly state: EditorState = { content: 'blocks', brush: 'plate', size: 1, draft: 'plate', layer: 'main', selection: null, multi: [], snap: DEFAULT_SNAP };
  /** The background shown behind the map (kept in the map file, a view aid: the game plays the level's own). */
  get backdrop(): BackdropId { return this.map.backdrop; }
  set backdrop(id: BackdropId) { this.map.backdrop = id; this.redraw(); this.onChange(); this.onState(); }
  tool: Tool = TOOLS[0];
  hover: Cell | null = null;
  playtest: Playtest;
  /** Fires after any change to the map (the page marks it unsaved). */
  onChange: () => void = () => {};
  /** Fires when the tool, brush, size, history availability or hover changes (the page refreshes its panels). */
  onState: () => void = () => {};
  /** Fires after every frame is drawn (the minimap follows the camera). */
  onDraw: () => void = () => {};
  /** A9: the grid, and how strongly it is drawn (0..1). */
  gridOn = true;
  gridAlpha = 1;
  /** B4: the editor-only note pins of this map (kept by the page in local storage, never in the map file), and whether they show. */
  notes: Note[] = [];
  notesOn = true;
  /** B4: the Note tool asks for a note at a cell; the page opens the dialog. */
  onNoteRequest: (at: Cell) => void = () => {};
  /** B5: the brush ghost under the pointer. */
  ghostOn = true;
  /** B8: where the playtest player died, across runs (until cleared), and whether the heatmap shows. */
  deathLog: Array<{ x: number; y: number }> = [];
  heatOn = false;
  /** B7: a playtest run finished (frames); the page records the best time. */
  onFinish: (frames: number) => void = () => {};
  /** G1: editor layers drawn faded (a view aid, never saved in the map file). */
  layerOpacity: LayerOpacity = {};
  /** G7: the ghost of the best playtest run, and whether it is drawn. `onReplay` fires when a quicker run replaces it. */
  replay: Ghost | null = null;
  replayOn = true;
  onReplay: (g: Ghost) => void = () => {};
  /** G3 / G6: a cell flashed after a jump to it (until `flash.until`, ms). */
  private flash: { cell: Cell; until: number } | null = null;
  /** A12: content layers (plain ids) not drawn. */
  private hiddenContent: ReadonlySet<string> = new Set();

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cache: ChunkCache;
  // For overlay maps: the base-game level drawn dimmed behind the edits (null until loaded / non-overlay).
  private baseMap: AmpMap | null = null;
  private baseCache: ChunkCache | null = null;
  private atlas: Atlas;
  private frame = 0;
  private pressed = false;
  private panning: { x: number; y: number; camX: number; camY: number } | null = null;
  private spaceDown = false;
  private unlisten: Array<() => void> = [];
  private observer: ResizeObserver | null = null;
  private unsubscribe: () => void;
  readonly api: ToolApi;

  constructor(canvas: HTMLCanvasElement, map: AmpMap, atlas: Atlas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    this.map = map;
    setActiveImageMap(map);
    this.atlas = atlas;
    this.cache = new ChunkCache(map, atlas);
    this.unsubscribe = map.onChange((layer, key) => this.changed(layer, key));
    this.api = {
      map, camera: this.camera, state: this.state,
      edit: (layer, key, value) => this.edit(layer, key, value),
      beginStroke: () => this.history.begin(),
      endStroke: () => { if (this.history.end()) this.onState(); },
      redraw: () => this.redraw(),
      setBrush: (content, brush, value) => this.setBrush(content, brush, value),
      setTool: (id) => this.setTool(id),
      layerFor: (content) => this.layerFor(content),
      select: (sel) => { this.state.selection = sel; this.state.multi = []; this.onState(); },
      setLayer: (id) => this.setLayer(id),
      requestNote: (at) => this.onNoteRequest(at),
    };
    this.unlisten.push(onBackdropLoaded(() => this.redraw()), onDecoLoaded(() => this.redraw()), onMossLoaded(() => this.redraw()), onVineLoaded(() => this.redraw()), onCourseArtLoaded(() => this.redraw()), onImageLoaded(() => this.redraw()));
    this.playtest = this.makePlaytest();
    this.bind();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.resize();
    this.loadBaseBackdrop();
  }

  /** An overlay map edits the real game level; load that level once as a dimmed, read-only backdrop. */
  private loadBaseBackdrop(): void {
    this.baseMap = null;
    this.baseCache = null;
    if (!isOverlayMap(this.map)) return;
    const forMap = this.map;
    void loadBaseLevel().then((base) => {
      // Ignore a late load if the user has since opened a different (or non-overlay) map.
      if (!base || this.map !== forMap || !isOverlayMap(this.map)) return;
      this.baseMap = base;
      this.baseCache = new ChunkCache(base, this.atlas);
      this.redraw();
    });
  }

  private makePlaytest(): Playtest {
    const p = new Playtest(this.map, this.camera, () => this.redraw(), () => { this.canvas.style.cursor = this.tool.cursor; this.onState(); }, () => this.onState());
    p.onDeath = (x, y) => { this.deathLog = addDeaths(this.deathLog, [{ x, y }]); };
    p.onFinish = (frames) => {
      // G7: a quicker finish of the timed course becomes the ghost
      const course = timedCourse(this.map);
      const next = course ? betterGhost(this.replay, course, frames, p.run) : this.replay;
      if (next && next !== this.replay) { this.replay = next; this.onReplay(next); }
      this.onFinish(frames);
    };
    return p;
  }

  /** Swap in another map (opening one); history starts over. */
  setMap(map: AmpMap): void {
    this.unsubscribe();
    this.map = map;
    setActiveImageMap(map);
    this.api.map = map;
    this.cache.setMap(map);
    this.unsubscribe = map.onChange((layer, key) => this.changed(layer, key));
    this.history.clear();
    this.playtest.stop();
    this.deathLog = [];
    this.playtest = this.makePlaytest();
    this.cache.setOpacity(this.layerOpacity);
    this.loadBaseBackdrop();
    this.redraw();
    this.onState();
  }

  private changed(layer: string, key: string): void {
    if (layer !== COURSE) { const c = parseKey(key); this.cache.invalidate(c.x, c.y, layer === 'moss' || layer.startsWith('moss@') ? 4 : 2); }
    // a map edit while playing: the sim rebuilds its collision world so the player meets the new geometry
    if (this.playtest.active) this.playtest.markDirty();
    this.onChange();
  }

  /** Change a value and record it for undo. */
  edit(layer: string, key: string, value: unknown): void {
    if (layer !== COURSE) {
      const def = this.map.layerDefs.find((l) => l.id === layerIdOf(layer));
      if (def?.locked) return;
    }
    const before = this.map.get(layer, key);
    if (JSON.stringify(before) === JSON.stringify(value)) return;
    this.map.set(layer, key, value);
    this.history.record({ layer, key, before, after: value });
  }

  /** A14: undo or redo until `done` steps are applied (a click in the history list). */
  jumpHistory(done: number): void {
    let guard = 1000;
    while (this.history.done > done && guard-- > 0) { const s = this.history.undo(); if (!s) break; for (const c of s) this.map.set(c.layer, c.key, c.before); }
    while (this.history.done < done && guard-- > 0) { const s = this.history.redo(); if (!s) break; for (const c of s) this.map.set(c.layer, c.key, c.after); }
    this.redraw();
    this.onState();
  }

  undo(): void { this.apply(this.history.undo(), 'before'); }
  redo(): void { this.apply(this.history.redo(), 'after'); }
  private apply(step: Array<{ layer: string; key: string; before: unknown; after: unknown }> | null, side: 'before' | 'after'): void {
    if (!step) return;
    for (const c of step) this.map.set(c.layer, c.key, c[side]);
    this.redraw();
    this.onState();
  }

  // ---- state ----

  setTool(id: string): void {
    const next = toolById(id);
    if (!next || next === this.tool) return;
    this.tool.deactivate?.(this.api);
    this.tool = next;
    next.activate?.(this.api);
    this.canvas.style.cursor = this.spaceDown ? 'grab' : next.cursor;
    this.redraw();
    this.onState();
  }

  setBrush(content: string, brush: string, value?: unknown): void {
    const picked = brushOf({ content, brush });
    if (!picked) return;
    this.state.content = content;
    this.state.brush = brush;
    this.state.draft = value !== undefined ? JSON.parse(JSON.stringify(value)) : picked.content.place(picked.brush, { text: 'Sign' });
    // (the arrow tool picks the arrow brush itself)
    if (!(content === 'arrows' && this.tool.id === 'arrow') && ['erase', 'pick', 'select', 'measure', 'note', 'stamp', 'start', 'end', 'reset', 'spawn', 'xspawn', 'arrow'].includes(this.tool.id)) this.setTool('paint');
    this.redraw();
    this.onState();
  }

  /** The data layer a content type is placed in: the active layer if its role fits, else the first layer that fits. Null if that layer is locked or hidden. */
  layerFor(content: string): string | null {
    const c = contentById(content);
    if (!c) return null;
    const active = this.map.layerDefs.find((l) => l.id === this.state.layer);
    const fit = active && c.roles.includes(active.role) ? active : this.map.layerDefs.find((l) => l.role === 'main' && c.roles.includes('main')) || this.map.layerDefs.find((l) => c.roles.includes(l.role));
    if (!fit || fit.locked || !fit.visible) return null;
    return dataLayer(c.layer, fit.id);
  }

  setLayer(id: string): void {
    if (!this.map.layerDefs.some((l) => l.id === id)) return;
    this.state.layer = id;
    this.onState();
  }

  // ---- selection and layers ----

  /** The selected placed thing with its content type, or null (also when it has since been erased). */
  selected(): { layer: string; key: string; value: unknown; content: ContentType } | null {
    const sel = this.state.selection;
    const content = sel && contentOfLayer(sel.layer);
    const value = sel ? this.map.get(sel.layer, sel.key) : undefined;
    return sel && content && value !== undefined ? { ...sel, value, content } : null;
  }

  /** Several map edits as one undo step (an option that lives in other keys of the map, like a course's reward). */
  editMany(edits: Array<{ layer: string; key: string; value: unknown }>): void {
    this.history.begin();
    for (const e of edits) this.edit(e.layer, e.key, e.value);
    this.history.end();
    this.redraw();
    this.onState();
  }

  /** Replace the selected thing's value (one undo step). */
  editSelection(value: unknown): void {
    const sel = this.selected();
    if (!sel) return;
    this.history.begin();
    this.edit(sel.layer, sel.key, value);
    this.history.end();
    this.redraw();
    this.onState();
  }

  /** Change what the brush places (its options). */
  setDraft(value: unknown): void { this.state.draft = value; this.redraw(); this.onState(); }

  deleteSelection(): void {
    const sel = this.selected();
    const extra = this.state.multi ?? [];
    if (!sel && !extra.length) return;
    this.history.begin();
    if (sel) { this.edit(sel.layer, sel.key, undefined); sel.content.cleanup?.(this.map, (l, k, v) => this.edit(l, k, v)); }
    // the rest of a box-selection: each dropped with its content's cleanup, skipping the primary (already gone)
    for (const m of extra) {
      if (sel && m.layer === sel.layer && m.key === sel.key) continue;
      if (this.map.get(m.layer, m.key) === undefined) continue;
      this.edit(m.layer, m.key, undefined);
      contentOfLayer(m.layer)?.cleanup?.(this.map, (l, k, v) => this.edit(l, k, v));
    }
    this.history.end();
    this.state.selection = null;
    this.state.multi = [];
    this.redraw();
    this.onState();
  }

  // ---- A4 / A13: clipboard ----

  /** Everything selected: the primary and the rest of a box-selection. */
  selectionMembers(): Array<{ layer: string; key: string }> {
    const out: Array<{ layer: string; key: string }> = [];
    if (this.state.selection) out.push(this.state.selection);
    for (const m of this.state.multi ?? []) if (!out.some((o) => o.layer === m.layer && o.key === m.key)) out.push(m);
    return out;
  }

  /** The selection as a clip (null: nothing copyable selected). */
  copySelection(): Clip | null { return copySelection(this.map, this.selectionMembers()); }

  /** Put a clip into the map with its bottom-left at a cell; one undo step; the pasted things become the selection. Returns how many landed. */
  paste(clip: Clip, at: Cell): number {
    const edits = pasteEdits(clip, at.x, at.y, this.map).filter((e) => {
      const def = this.map.layerDefs.find((l) => l.id === layerIdOf(e.layer));
      return !def?.locked;
    });
    if (!edits.length) return 0;
    this.history.begin();
    for (const e of edits) this.edit(e.layer, e.key, e.value);
    this.history.end();
    const [first, ...rest] = edits;
    this.state.selection = { layer: first.layer, key: first.key };
    this.state.multi = rest.map((e) => ({ layer: e.layer, key: e.key }));
    if (this.tool.id !== 'select') this.setTool('select');
    this.redraw();
    this.onState();
    return edits.length;
  }

  /** A13: a copy of the selection right beside it, selected. */
  duplicate(): number {
    const members = this.selectionMembers();
    const clip = copySelection(this.map, members), origin = selectionOrigin(members);
    if (!clip || !origin) return 0;
    const off = duplicateOffset(clip);
    return this.paste(clip, { x: origin.x + off.dx, y: origin.y + off.dy });
  }

  // ---- B3: turn / mirror a selection ----

  /** Turn or mirror everything selected about its middle (one undo step). Returns why not, or null when done. */
  transformSelection(op: TransformOp): string | null {
    const r = transformSelection(this.map, this.selectionMembers(), op);
    if (r.blocked) return r.blocked;
    this.history.begin();
    for (const e of r.edits) this.edit(e.layer, e.key, e.value);
    this.history.end();
    this.selectMembers(r.members);
    return null;
  }

  /** B10: make a list of placed things the selection (the first is the primary). */
  selectMembers(members: Array<{ layer: string; key: string }>): void {
    const [first, ...rest] = members;
    this.state.selection = first ? { layer: first.layer, key: first.key } : null;
    this.state.multi = rest.map((m) => ({ layer: m.layer, key: m.key }));
    if (first && this.tool.id !== 'select') this.setTool('select');
    this.redraw();
    this.onState();
  }

  // ---- view ----

  /** A12: which content layers are not drawn. */
  setHiddenContent(hidden: ReadonlySet<string>): void { this.hiddenContent = hidden; this.cache.setHidden(hidden); this.redraw(); }

  /** Centre the view on a level point. */
  centerOn(x: number, y: number): void { this.camera.x = x; this.camera.y = y; this.redraw(); this.onState(); }
  /** Centre on a cell. */
  centerOnCell(c: Cell): void { this.centerOn(c.x * CELL + CELL / 2, c.y * CELL + CELL / 2); }
  /** G3 / G6: centre on a cell and flash it so the eye finds it. */
  jumpTo(c: Cell): void {
    this.flash = { cell: { x: c.x, y: c.y }, until: performance.now() + 1500 };
    this.centerOnCell(c);
    const tick = (): void => { this.redraw(); if (this.flash && performance.now() < this.flash.until) window.setTimeout(tick, 120); else { this.flash = null; this.redraw(); } };
    window.setTimeout(tick, 120);
  }
  /** G8: frame a box of cells. */
  frameCells(x0: number, y0: number, x1: number, y1: number): void {
    this.camera.width = this.canvas.clientWidth || this.camera.width;
    this.camera.height = this.canvas.clientHeight || this.camera.height;
    this.camera.fitCells(x0, y0, x1, y1);
    this.redraw();
    this.onState();
  }
  /** G1: how strongly a layer is drawn (0.1..1; view only). */
  setLayerOpacity(id: string, v: number): void { this.layerOpacity = withOpacity(this.layerOpacity, id, v); this.cache.setOpacity(this.layerOpacity); this.redraw(); this.onState(); }
  /** G9: the colour-blind safe overlay colours on or off. */
  setSafeColors(on: boolean): void { if (setSafeColors(on)) { this.cache.clear(); this.redraw(); } }
  /** A10: an exact zoom, keeping the middle of the view where it is. */
  setZoom(zoom: number): void { this.camera.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)); this.redraw(); this.onState(); }

  /** A5: the current view drawn without the tool overlay, onto a fresh canvas the size of the editor (in CSS pixels). */
  renderView(): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(this.camera.width));
    cv.height = Math.max(1, Math.round(this.camera.height));
    const ctx = cv.getContext('2d') as CanvasRenderingContext2D;
    this.paint(ctx, 1, false);
    return cv;
  }

  private layersChanged(): void { this.cache.clear(); this.redraw(); this.onChange(); this.onState(); }
  toggleLayer(id: string, what: 'visible' | 'locked'): void {
    const l = this.map.layerDefs.find((x) => x.id === id);
    if (!l) return;
    l[what] = !l[what];
    this.layersChanged();
  }
  newLayer(role: Role, name: string): void { this.state.layer = addLayer(this.map, name, role).id; this.layersChanged(); }
  dropLayer(id: string): boolean {
    if (!removeLayer(this.map, id)) return false;
    if (this.state.layer === id) this.state.layer = (this.map.layerDefs.find((l) => l.role === 'main') || this.map.layerDefs[0]).id;
    if (this.state.selection && layerIdOf(this.state.selection.layer) === id) this.state.selection = null;
    this.history.clear();
    this.layersChanged();
    return true;
  }
  shiftLayer(id: string, by: number): void { if (moveLayer(this.map, id, by)) this.layersChanged(); }
  renameLayer(id: string, name: string): void {
    const l = this.map.layerDefs.find((x) => x.id === id);
    if (l && name.trim()) { l.name = name.trim(); this.onChange(); this.onState(); }
  }

  setSize(size: number): void { this.state.size = Math.max(1, Math.min(8, size)); this.redraw(); this.onState(); }
  /** Turn the selected thing, or the brush's draft, a quarter turn (for content that can turn). */
  rotate(by: number): string | null {
    // B3: several things selected turn together about their middle
    if (this.selectionMembers().length > 1) return this.transformSelection(by > 0 ? 'ccw' : 'cw');
    const sel = this.state.selection;
    const c = sel ? contentOfLayer(sel.layer) : contentById(this.state.content);
    if (!c?.rotate) return null;
    if (sel) this.edit(sel.layer, sel.key, c.rotate(this.map.get(sel.layer, sel.key), by));
    else this.state.draft = c.rotate(this.state.draft, by);
    this.redraw();
    this.onState();
    return null;
  }

  /** B3: mirror the selection (several things: their places too), or the brush's draft, left-right (`x`) or up-down (`y`). Returns why not, or null. */
  flip(axis: 'x' | 'y'): string | null {
    if (this.selectionMembers().length > 1) return this.transformSelection(axis === 'x' ? 'flipX' : 'flipY');
    const sel = this.state.selection;
    const c = sel ? contentOfLayer(sel.layer) : contentById(this.state.content);
    if (!c?.flip) return (c?.label ?? 'That') + ' has no mirrored form.';
    if (sel) this.editSelection(c.flip(this.map.get(sel.layer, sel.key), axis));
    else { this.state.draft = c.flip(this.state.draft, axis); this.redraw(); this.onState(); }
    return null;
  }

  /** Frame everything painted (or the origin if the map is empty). */
  fit(): void {
    this.camera.width = this.canvas.clientWidth || this.camera.width;
    this.camera.height = this.canvas.clientHeight || this.camera.height;
    const b = mapBounds(this.map);
    if (!b) { this.camera.x = 0; this.camera.y = 160; this.camera.zoom = 1.5; } else this.camera.fitCells(b.x0, b.y0, b.x1, b.y1 + 4);
    this.redraw();
    this.onState();
  }

  startPlaytest(): void { this.playtest.start(); this.onState(); }

  /** The Play/Pause toggle: start the playtest if it is off, else pause or resume the running sim. The trail is kept throughout. */
  togglePlaytest(): void {
    if (!this.playtest.active) this.playtest.start();
    else this.playtest.togglePause();
    this.onState();
  }

  /** Re-run from the spawn without leaving playtest mode (resumes if it was paused). */
  resetPlaytest(): void {
    if (!this.playtest.active) return;
    this.playtest.reset(false);
    if (!this.playtest.running) this.playtest.resume();
    this.redraw();
    this.onState();
  }

  counts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const c of PAINTABLE) out[c.id] = this.map.total(c.layer);
    return out;
  }

  // ---- input ----

  private info(e: PointerEvent): PointerInfo {
    const r = this.canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { cell: this.camera.cellAt(sx, sy), sx, sy, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
  }

  private bind(): void {
    const c = this.canvas;
    const on = (el: HTMLElement | Window, type: string, fn: (e: any) => void, opts?: AddEventListenerOptions): void => {
      el.addEventListener(type, fn, opts);
      this.unlisten.push(() => el.removeEventListener(type, fn, opts));
    };
    on(c, 'contextmenu', (e: Event) => e.preventDefault());
    on(c, 'pointerdown', (e: PointerEvent) => {
      // editing stays live during playtest: tools place/erase into the map and the sim picks up the change
      try { c.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer (the scripted driver) has nothing to capture */ }
      const p = this.info(e);
      if (e.button === 1 || e.button === 2 || this.spaceDown) {
        this.panning = { x: p.sx, y: p.sy, camX: this.camera.x, camY: this.camera.y };
        c.style.cursor = 'grabbing';
        return;
      }
      if (e.button !== 0) return;
      this.pressed = true;
      this.tool.down(this.api, p);
    });
    on(c, 'pointermove', (e: PointerEvent) => {
      const p = this.info(e);
      if (this.panning) {
        this.camera.x = this.panning.camX - (p.sx - this.panning.x) / this.camera.zoom;
        this.camera.y = this.panning.camY + (p.sy - this.panning.y) / this.camera.zoom;
        this.redraw();
        return;
      }
      const moved = !this.hover || this.hover.x !== p.cell.x || this.hover.y !== p.cell.y;
      this.hover = p.cell;
      if (moved) { this.tool.move?.(this.api, p, this.pressed); this.redraw(); this.onState(); }
    });
    const up = (e: PointerEvent): void => {
      const p = this.info(e);
      if (this.panning) { this.panning = null; c.style.cursor = this.spaceDown ? 'grab' : this.tool.cursor; }
      else if (this.pressed) this.tool.up?.(this.api, p);
      this.pressed = false;
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
    };
    on(c, 'pointerup', up);
    on(c, 'pointercancel', up);
    on(c, 'pointerleave', () => { this.hover = null; this.redraw(); this.onState(); });
    on(c, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      this.camera.zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      this.redraw();
      this.onState();
    }, { passive: false });
    const typing = (e: KeyboardEvent): boolean => { const t = e.target as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };
    on(window, 'keydown', (e: KeyboardEvent) => { if (e.code === 'Space' && !typing(e) && !this.playtest.active) { this.spaceDown = true; c.style.cursor = 'grab'; e.preventDefault(); } });
    on(window, 'keyup', (e: KeyboardEvent) => { if (e.code === 'Space') { this.spaceDown = false; c.style.cursor = this.tool.cursor; } });
    c.style.cursor = this.tool.cursor;
  }

  // ---- drawing ----

  /** Re-measure the canvas (after it is put in the page, or the window changes). */
  layout(): void { this.resize(); }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.camera.width = this.canvas.clientWidth;
    this.camera.height = this.canvas.clientHeight;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.draw();
  }

  redraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
  }

  draw(): void {
    this.paint(this.ctx, window.devicePixelRatio || 1, true);
    this.onDraw();
  }

  /** Draw the whole picture onto a context; `overlay` adds the tool's marks and the playtest (the screen, not an export). */
  private paint(ctx: CanvasRenderingContext2D, dpr: number, overlay: boolean): void {
    const cam = this.camera;
    const hidden = this.hiddenContent;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackground(ctx, cam, this.map.backdrop, this.map.parallax);
    if (this.gridOn) drawGrid(ctx, cam, this.gridAlpha);
    const env = { ctx, atlas: this.atlas };
    const at = (x: number, y: number): [number, number] => cam.toScreen(x * 32, (y + 1) * 32);
    const playing = this.playtest.active;
    const skip = playing || hidden.size ? (c: { id: string; layer: string }): boolean => (playing && c.id === 'movers') || hidden.has(c.layer) : undefined;
    // Overlay maps: the real game level, dimmed and non-editable, so the edits (erase/clone/hide) have context.
    if (this.baseCache && this.baseMap) {
      ctx.save();
      // The locked base level reads near its in-game brightness; your own edits (drawn at full alpha
      // afterwards) still stand out as the editable layer. Was 0.5, which looked far too dark.
      ctx.globalAlpha = 0.82;
      drawLive(env, this.baseMap, at, 32 * cam.zoom, 'under', cam.visible());
      this.baseCache.draw(ctx, cam);
      drawLive(env, this.baseMap, at, 32 * cam.zoom, 'over', cam.visible());
      ctx.restore();
    }
    drawLive(env, this.map, at, 32 * cam.zoom, 'under', cam.visible(), skip, this.layerOpacity);
    this.cache.draw(ctx, cam);
    drawLive(env, this.map, at, 32 * cam.zoom, 'over', cam.visible(), skip, this.layerOpacity);
    drawCourse(ctx, cam, this.map);
    if (!overlay) return;
    // the player, trail and HUD sit over the map during playtest; the tool overlay still shows so you can keep building
    if (this.heatOn) this.drawHeat(ctx);
    if (this.replayOn) this.drawReplay(ctx);
    if (this.playtest.active) this.playtest.draw(ctx, cam, this.atlas);
    this.drawGhost(ctx);
    this.tool.overlay?.(this.api, ctx, this.hover);
    if (this.notesOn) this.drawNotes(ctx);
    if (!this.tool.overlay && this.hover) highlightCells(ctx, cam, [this.hover]);
    if (this.flash) {
      const on = Math.floor((this.flash.until - performance.now()) / 250) % 2 === 0;
      highlightCells(ctx, cam, [this.flash.cell], on ? 'rgba(255,210,74,0.45)' : 'rgba(255,210,74,0.15)', 'rgba(255,210,74,0.95)');
    }
  }

  /** G7: the best run's path, faint; while playing, its player too, at the same frame as the run in progress. */
  private drawReplay(ctx: CanvasRenderingContext2D): void {
    const g = this.replay;
    if (!g || g.course !== timedCourse(this.map)) return;
    const cam = this.camera;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#c9b8ff';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    for (let i = 0; i < g.pts.length; i += 2) {
      const [x, y] = cam.toScreen(g.pts[i], g.pts[i + 1] + 22);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    if (this.playtest.active) {
      const p = ghostAt(g, this.playtest.state.f);
      if (p) {
        const b = playerBox({ ...this.playtest.state, x: p.x, y: p.y }, this.playtest.physics);
        const [x0, y0] = cam.toScreen(b.x, b.y + b.h), [x1, y1] = cam.toScreen(b.x + b.w, b.y);
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = '#c9b8ff';
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = '#3a2f66';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      }
    }
    ctx.restore();
  }

  /** B5: the brush's draft, faint, where a click would place it. */
  private drawGhost(ctx: CanvasRenderingContext2D): void {
    if (!this.ghostOn || this.spaceDown || this.panning) return;
    const plan = ghostPlan(this.tool.id, this.state, this.hover, this.pressed);
    const c = plan && contentById(plan.content);
    const dl = plan && this.layerFor(plan.content);
    if (!plan || !c || !dl) return;
    const cam = this.camera, size = CELL * cam.zoom;
    ctx.save();
    ctx.globalAlpha = 0.45;
    for (const cell of plan.cells) {
      const [sx, sy] = cam.toScreen(cell.x * CELL, (cell.y + 1) * CELL);
      try { c.draw({ ctx, atlas: this.atlas }, this.map, cell.x, cell.y, plan.value, sx, sy, size, dl); } catch { /* a draft that cannot draw shows the outline only */ }
    }
    ctx.restore();
  }

  /** B8: deaths binned, each square tinted by how many died there. */
  private drawHeat(ctx: CanvasRenderingContext2D): void {
    const heat = binDeaths(this.deathLog);
    if (!heat.max) return;
    const cam = this.camera, px = HEAT_BIN * cam.zoom;
    ctx.save();
    for (const b of heat.bins) {
      const [sx, sy] = cam.toScreen(b.x, b.y + HEAT_BIN);
      ctx.fillStyle = heatColor(b.count / heat.max);
      ctx.fillRect(sx, sy, px, px);
      if (px >= 18 && b.count > 1) {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.fillText(String(b.count), sx + 3, sy + 12);
      }
    }
    ctx.restore();
  }

  /** B4: each note as a pin in its cell, its text beside it when hovered (or when zoomed in). */
  private drawNotes(ctx: CanvasRenderingContext2D): void {
    if (!this.notes.length) return;
    const cam = this.camera, v = cam.visible();
    ctx.save();
    ctx.font = '600 12px system-ui, sans-serif';
    for (const n of this.notes) {
      if (n.x < v.x0 || n.x > v.x1 || n.y < v.y0 || n.y > v.y1) continue;
      const [sx, sy] = cam.toScreen(n.x * CELL + CELL / 2, n.y * CELL + CELL / 2);
      ctx.fillStyle = n.color;
      ctx.strokeStyle = 'rgba(10,12,10,0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(sx, sy + 8); ctx.lineTo(sx - 6, sy - 2); ctx.arc(sx, sy - 4, 7, Math.PI * 0.85, Math.PI * 0.15); ctx.closePath(); ctx.fill(); ctx.stroke();
      const hovered = !!this.hover && this.hover.x === n.x && this.hover.y === n.y;
      if (!hovered && cam.zoom < 1.2) continue;
      const text = n.text.length > 60 && !hovered ? n.text.slice(0, 59) + '…' : n.text;
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(16,18,20,0.88)';
      ctx.fillRect(sx + 10, sy - 18, tw + 12, 20);
      ctx.fillStyle = n.color;
      ctx.fillText(text, sx + 16, sy - 4);
    }
    ctx.restore();
  }

  dispose(): void {
    for (const u of this.unlisten) u();
    this.unlisten = [];
    this.observer?.disconnect();
    this.unsubscribe();
    this.playtest.stop();
    setActiveImageMap(null);
    if (this.frame) cancelAnimationFrame(this.frame);
  }
}
