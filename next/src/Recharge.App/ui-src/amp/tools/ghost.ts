/**
 * B5: the brush ghost. While the Paint tool hovers (not pressed), the brush's draft is drawn faintly in the cells a click
 * would fill, so you see what lands where before placing it. Movers and arrows are drawn along a drag and course parts
 * by their own tools, so they get the plain outline instead. Pure: which cells and what; the editor draws it.
 */
import { brushOf } from '../content/index.js';
import type { Cell } from '../core/types.js';
import { footprint } from './cells.js';
import type { EditorState } from './types.js';

/** Content that is not stamped cell by cell (no ghost). */
export const NO_GHOST = new Set(['movers', 'arrows', 'moss', 'course']);
/** Tools that place the brush where the pointer is. */
export const GHOST_TOOLS = new Set(['paint']);

export interface GhostPlan { content: string; cells: Cell[]; value: unknown }

export function ghostPlan(toolId: string, state: Pick<EditorState, 'content' | 'brush' | 'size' | 'draft'>, hover: Cell | null, pressed: boolean, shift = false): GhostPlan | null {
  if (!hover || pressed || shift || !GHOST_TOOLS.has(toolId) || NO_GHOST.has(state.content)) return null;
  if (state.draft === undefined || !brushOf({ content: state.content, brush: state.brush })) return null;
  const size = state.content === 'blocks' ? state.size : 1;
  return { content: state.content, cells: footprint(hover, size), value: state.draft };
}
