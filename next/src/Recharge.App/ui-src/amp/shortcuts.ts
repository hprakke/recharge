/**
 * A3: every key the editor answers to, for the shortcut sheet (opened with ?). Tool keys come from the tools themselves;
 * the rest mirror the handlers in pages/amp.ts, editor.ts and sim/playtest.ts. Pure data: no DOM.
 */
import { TOOLS } from './tools/index.js';

export interface Shortcut { keys: string; what: string }
export interface ShortcutGroup { title: string; items: Shortcut[] }

export function shortcutSheet(): ShortcutGroup[] {
  return [
    { title: 'Tools', items: TOOLS.map((t) => ({ keys: t.hotkey, what: t.label })) },
    {
      title: 'Edit',
      items: [
        { keys: 'Ctrl+Z', what: 'Undo' },
        { keys: 'Ctrl+Y / Ctrl+Shift+Z', what: 'Redo' },
        { keys: 'Ctrl+C', what: 'Copy the selection' },
        { keys: 'Ctrl+X', what: 'Cut the selection' },
        { keys: 'Ctrl+V', what: 'Paste at the pointer' },
        { keys: 'Ctrl+D', what: 'Duplicate the selection' },
        { keys: 'Delete / Backspace', what: 'Delete the selection' },
        { keys: '[ / ]', what: 'Brush smaller / bigger' },
        { keys: ', / .', what: 'Rotate left / right (a box-selection turns as a whole)' },
        { keys: 'H / Shift+H', what: 'Mirror left-right / up-down' },
        { keys: 'Ctrl+Shift+A', what: 'Select everything like the selection' },
        { keys: 'Shift+S', what: 'Cycle the snap step (off / 8 / 16 / 32)' },
        { keys: 'Ctrl+S', what: 'Save' },
      ],
    },
    {
      title: 'View',
      items: [
        { keys: 'Space + drag, right / middle drag', what: 'Pan' },
        { keys: 'Wheel', what: 'Zoom' },
        { keys: 'F', what: 'Fit the map in view' },
        { keys: '1 / 2', what: 'Zoom 100% / 200%' },
        { keys: 'M', what: 'Minimap' },
        { keys: 'Shift+G', what: 'Grid on / off' },
        { keys: '?', what: 'This sheet' },
      ],
    },
    {
      title: 'Playtest',
      items: [
        { keys: 'T', what: 'Start playtest; while playing: pause / resume' },
        { keys: 'Arrows / WASD', what: 'Move' },
        { keys: 'Space / Z / K', what: 'Jump' },
        { keys: 'Shift / X / L', what: 'Dash' },
        { keys: 'R', what: 'Restart from the spawn' },
        { keys: 'C', what: 'Clear the trail' },
        { keys: 'F', what: 'Camera follows the player on / off' },
        { keys: 'Esc', what: 'Stop playtest' },
      ],
    },
  ];
}
