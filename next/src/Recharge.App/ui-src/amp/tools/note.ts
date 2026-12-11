/** B4: the Note tool. Click a cell to pin an editor-only note there (or edit the one already there); notes never reach the game file. */
import { highlightCells } from '../render.js';
import type { Tool } from './types.js';

export const noteTool: Tool = {
  id: 'note', label: 'Note', hotkey: 'N', cursor: 'copy',
  hint: 'Click to pin a note for yourself (or edit the one there). Notes stay in the editor; they are never exported to the game.',
  down(api, p) { api.requestNote?.(p.cell); },
  overlay(api, ctx, hover) { if (hover) highlightCells(ctx, api.camera, [hover], 'rgba(255,210,74,0.16)', 'rgba(255,210,74,0.7)'); },
};
