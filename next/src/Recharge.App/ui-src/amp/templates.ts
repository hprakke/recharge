/**
 * A15: starting points for a new map. Each builds a fresh AmpMap; ground is the Plate tileset, the spawn stands on the
 * floor (cell y 0 over a floor at y -1), and the two built ones carry a start and an end gate so they play at once.
 * Pure: no DOM.
 */
import { AmpMap } from './core/map.js';
import { cellKey } from './core/types.js';
import { BLOCKS } from './content/blocks.js';
import { COURSE } from './content/coursedata.js';

export interface MapTemplate { id: string; label: string; about: string; build(name?: string): AmpMap }

const GROUND = 'plate';

function row(map: AmpMap, y: number, x0: number, x1: number): void {
  for (let x = x0; x <= x1; x++) map.layer(BLOCKS).set(cellKey(x, y), GROUND);
}
function column(map: AmpMap, x: number, y0: number, y1: number): void {
  for (let y = y0; y <= y1; y++) map.layer(BLOCKS).set(cellKey(x, y), GROUND);
}
function course(map: AmpMap, spawnX: number, startX: number, endX: number): void {
  const c = map.layer(COURSE);
  c.set('spawn', { x: spawnX, y: 0 });
  c.set('start', { x: startX, y: 0 });
  c.set('end', { x: endX, y: 0 });
}

export const TEMPLATES: MapTemplate[] = [
  { id: 'empty', label: 'Empty', about: 'A blank map.', build: (name) => new AmpMap(name) },
  {
    id: 'floor', label: 'Flat floor', about: 'A long floor with a spawn, a start gate and an end gate.',
    build: (name) => {
      const map = new AmpMap(name);
      row(map, -1, -20, 60);
      row(map, -2, -20, 60);
      course(map, -16, -10, 54);
      return map;
    },
  },
  {
    id: 'room', label: 'Boxed room', about: 'A closed room: floor, walls and ceiling, with a course inside.',
    build: (name) => {
      const map = new AmpMap(name);
      row(map, -1, -24, 24);
      row(map, 16, -24, 24);
      column(map, -24, -1, 16);
      column(map, 24, -1, 16);
      course(map, -20, -14, 18);
      return map;
    },
  },
];

export const templateById = (id: string): MapTemplate | undefined => TEMPLATES.find((t) => t.id === id);
