/**
 * B2: snap for things placed off the cell grid. Every placed thing sits in a cell, but a trigger zone's size and a
 * teleport / respawn zone's end marker are free values in level units; dragging them snaps to a step. The step is the
 * editor's snap setting (off, 8, 16 or 32 units); holding Shift while dragging flips it (snap off when on, 16 when off).
 * Pure.
 */

export const SNAP_STEPS = [0, 8, 16, 32] as const;
export const DEFAULT_SNAP = 16;
/** The step Shift gives while snap is off. */
export const SHIFT_SNAP = 16;

/** The step to use: the setting, or (Shift held) its opposite. 0 means no snapping (whole units). */
export function snapStep(setting: number, shift: boolean): number {
  const s = SNAP_STEPS.includes(setting as (typeof SNAP_STEPS)[number]) ? setting : DEFAULT_SNAP;
  if (!shift) return s;
  return s > 0 ? 0 : SHIFT_SNAP;
}

/** A value snapped to a step (0: rounded to a whole unit). */
export function snapTo(v: number, step: number): number {
  return step > 0 ? Math.round(v / step) * step : Math.round(v);
}

/** The next snap setting in the cycle off -> 8 -> 16 -> 32 -> off. */
export function nextSnap(setting: number): number {
  const i = SNAP_STEPS.indexOf(setting as (typeof SNAP_STEPS)[number]);
  return SNAP_STEPS[(i + 1) % SNAP_STEPS.length];
}

export function snapLabel(setting: number): string { return setting > 0 ? setting + ' units' : 'Off'; }
