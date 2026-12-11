/**
 * G6: the pointer's place as text, and reading a "go to" place typed by the user. Pure: no DOM.
 */
import { CELL, type Cell } from './types.js';

/** "cell 12, -3 · x 384 y -96": the cell under the pointer and its bottom-left corner in level units (y up). */
export function cellReadout(c: Cell | null | undefined): string {
  if (!c) return '';
  return 'cell ' + c.x + ', ' + c.y + ' · x ' + c.x * CELL + ' y ' + c.y * CELL;
}

/**
 * A cell from typed text: "12, -3", "12 -3", "x=12 y=-3", "(12;-3)". A trailing "u" or "px" on both numbers ("384u, -96u")
 * means level units, turned into the cell that holds that point. Null when it is not two numbers.
 */
export function parseGoto(text: string): Cell | null {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t) return null;
  const nums = t.match(/-?\d+(?:\.\d+)?\s*(?:u|px)?/g);
  if (!nums || nums.length !== 2) return null;
  // anything besides the two numbers must be separators or x= / y= labels
  const rest = t.replace(/-?\d+(?:\.\d+)?\s*(?:u|px)?/g, '').replace(/[xy]\s*[=:]/g, '').replace(/[\s,;()[\]]/g, '');
  if (rest) return null;
  const units = nums.every((n) => /(?:u|px)$/.test(n));
  const [a, b] = nums.map((n) => parseFloat(n));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (units) return { x: Math.floor(a / CELL), y: Math.floor(b / CELL) };
  if (!Number.isInteger(a) || !Number.isInteger(b)) return null;
  return { x: a, y: b };
}
