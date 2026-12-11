/**
 * G9: the overlay colours of gates, course lines and trigger zones, with a colour-blind safe set (Okabe-Ito) as an option.
 * A view preference: the map file never stores a colour from here. Pure module state, no DOM; the editor redraws after a switch.
 */

/** Okabe & Ito's palette: told apart with any common colour-vision deficiency. */
export const SAFE = { orange: '#E69F00', sky: '#56B4E9', green: '#009E73', yellow: '#F0E442', blue: '#0072B2', vermillion: '#D55E00', purple: '#CC79A7', white: '#FFFFFF' } as const;

/** The old editor's course colours, by course number. */
export const COURSE_COLORS = ['#41f88d', '#4fc3ff', '#ffb347', '#ff6fd8', '#c792ea', '#f5e663', '#7ee0c3', '#ff8a80'];
export const SAFE_COURSE_COLORS = [SAFE.sky, SAFE.orange, SAFE.yellow, SAFE.purple, SAFE.green, SAFE.vermillion, SAFE.white, SAFE.blue];

export type GateRole = 'spawn' | 'reset' | 'checkpoint' | 'courseCheckpoint';
const GATES: Record<GateRole, string> = { spawn: '#5ec8f0', reset: '#f0a040', checkpoint: '#5ec8f0', courseCheckpoint: '#ffb347' };
const SAFE_GATES: Record<GateRole, string> = { spawn: SAFE.sky, reset: SAFE.orange, checkpoint: SAFE.sky, courseCheckpoint: SAFE.orange };

/** Trigger kinds in the safe set: grouped by what they do (danger vermillion, help green, groups / camera / sound apart). */
export const SAFE_TRIGGERS: Record<string, string> = {
  background: SAFE.purple, media: SAFE.purple, music: SAFE.purple, sfx: SAFE.purple, slowmo: SAFE.purple, teleport: SAFE.purple,
  show: SAFE.green, respawn: SAFE.green, refill: SAFE.green, abilities: SAFE.green,
  hide: SAFE.orange, launch: SAFE.orange,
  toggle: SAFE.yellow, swapBlocks: SAFE.yellow, message: SAFE.yellow,
  move: SAFE.sky, zoom: SAFE.sky, boost: SAFE.sky, wind: SAFE.sky,
  kill: SAFE.vermillion,
};

let safe = false;

export function setSafeColors(on: boolean): boolean { const changed = safe !== !!on; safe = !!on; return changed; }
export const safeColors = (): boolean => safe;

/** The colour of course number n (1-based). */
export function courseColorAt(n: number): string {
  const list = safe ? SAFE_COURSE_COLORS : COURSE_COLORS;
  return list[Math.max(0, n - 1) % list.length];
}

export const gateColor = (role: GateRole): string => (safe ? SAFE_GATES : GATES)[role];

/** A trigger zone's colour: its kind's own (`own`), or the safe one. */
export const triggerColor = (kind: string, own: string): string => (safe ? SAFE_TRIGGERS[kind] ?? SAFE.white : own);
