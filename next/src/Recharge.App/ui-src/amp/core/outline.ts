/**
 * G8: the course outline: every course with its gates, resets and reward, and the cell box that frames it. Pure: no DOM.
 */
import type { AmpMap } from './map.js';
import type { Cell } from './types.js';
import { courses, courseColor } from '../content/coursedata.js';

export interface CourseRow {
  id: string;
  /** "Course 2" (its place among the map's courses). */
  label: string;
  color: string;
  start: Cell | null;
  end: Cell | null;
  resets: number;
  reward: string;
  /** The cells to frame (both gates and the resets, with room for the gates' height); null when it has no gate. */
  frame: { x0: number; y0: number; x1: number; y1: number } | null;
  /** What is missing ("no end gate"), or ''. */
  problem: string;
}

const at = (c: Cell | null): string => (c ? c.x + ', ' + c.y : '-');

export function courseOutline(map: AmpMap): CourseRow[] {
  return courses(map).map((c, i) => {
    const cells: Cell[] = [c.start, c.end, ...c.resets.map((r) => r.cell)].filter((x): x is Cell => !!x);
    const frame = cells.length
      ? { x0: Math.min(...cells.map((p) => p.x)) - 2, y0: Math.min(...cells.map((p) => p.y)) - 1, x1: Math.max(...cells.map((p) => p.x)) + 2, y1: Math.max(...cells.map((p) => p.y)) + 5 }
      : null;
    const amount = c.reward.amount;
    return {
      id: c.id, label: 'Course ' + (i + 1), color: courseColor(map, c.id),
      start: c.start ?? null, end: c.end ?? null, resets: c.resets.length,
      reward: amount + ' ' + (c.reward.currency === 'Cash' ? 'cash' : c.reward.currency),
      frame,
      problem: !c.start ? 'no start gate' : !c.end ? 'no end gate' : '',
    };
  });
}

/** One line under a course's name: "start 3, 1 → end 40, 6 · 2 resets · 10 cash" */
export function outlineText(r: CourseRow): string {
  const resets = r.resets ? ' · ' + r.resets + (r.resets === 1 ? ' reset' : ' resets') : '';
  return 'start ' + at(r.start) + ' → end ' + at(r.end) + resets + ' · ' + r.reward;
}
