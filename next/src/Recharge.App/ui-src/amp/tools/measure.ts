/**
 * B1: the Measure tool. Drag from one cell to another to read the distance between them in tiles: across (dx), up (dy)
 * and the straight-line length. It never edits the map. `measure` is the pure maths (tested on its own).
 */
import { CELL, type Cell } from '../core/types.js';
import { highlightCells } from '../render.js';
import type { Tool } from './types.js';

export interface Measurement {
  /** Cells to the right (negative: left) from the start to the end. */
  dx: number;
  /** Cells up (negative: down), y up like the level. */
  dy: number;
  /** Straight-line distance between the two cell centres, in tiles. */
  length: number;
  /** The cells spanned, counting both ends (a run of 4 tiles is 4 wide, 3 apart). */
  w: number;
  h: number;
}

export function measure(a: Cell, b: Cell): Measurement {
  const dx = b.x - a.x, dy = b.y - a.y;
  return { dx, dy, length: Math.hypot(dx, dy), w: Math.abs(dx) + 1, h: Math.abs(dy) + 1 };
}

/** One line of text for a measurement: "dx 5  dy -2  len 5.39 tiles (6 x 3 cells)". */
export function measureText(m: Measurement): string {
  const len = Number.isInteger(m.length) ? String(m.length) : m.length.toFixed(2);
  return 'dx ' + m.dx + '  dy ' + m.dy + '  len ' + len + (m.length === 1 ? ' tile' : ' tiles') + ' (' + m.w + ' x ' + m.h + ' cells)';
}

let from: Cell | null = null;
/** (the last measurement stays on screen until the next drag or another tool) */
let to: Cell | null = null;

/** The measurement shown right now (the status bar reads it), or null. */
export function currentMeasure(): Measurement | null { return from && to ? measure(from, to) : null; }

export const measureTool: Tool = {
  id: 'measure', label: 'Measure', hotkey: 'Q', cursor: 'crosshair',
  hint: 'Drag between two cells to read the distance in tiles (dx, dy, length). Nothing is edited.',
  activate() { from = to = null; },
  deactivate() { from = to = null; },
  down(api, p) { from = p.cell; to = p.cell; api.redraw(); },
  move(api, p, pressed) { if (pressed && from) { to = p.cell; api.redraw(); } },
  up(api, p) { if (from) { to = p.cell; api.redraw(); } },
  overlay(api, ctx, hover) {
    if (!from || !to) { if (hover) highlightCells(ctx, api.camera, [hover]); return; }
    const cam = api.camera;
    const centre = (c: Cell): [number, number] => cam.toScreen(c.x * CELL + CELL / 2, c.y * CELL + CELL / 2);
    const [x0, y0] = centre(from), [x1, y1] = centre(to);
    const [, yMid] = centre({ x: from.x, y: to.y });
    ctx.save();
    highlightCells(ctx, cam, [from, to], 'rgba(255,210,74,0.18)', 'rgba(255,210,74,0.8)');
    // the dx / dy legs, dashed, then the straight line
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(255,210,74,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0, yMid); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffd24a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    const text = measureText(measure(from, to));
    ctx.font = '600 12px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const lx = (x0 + x1) / 2 + 10, ly = (y0 + y1) / 2 - 10;
    ctx.fillStyle = 'rgba(16,18,20,0.85)';
    ctx.fillRect(lx - 6, ly - 15, tw + 12, 21);
    ctx.fillStyle = '#ffd24a';
    ctx.fillText(text, lx, ly);
    ctx.restore();
  },
};
