/**
 * G10: swap one tile set for another across the whole map (every block layer), with a count before doing it. Locked
 * layers are left alone and not counted. Pure: no DOM, no editor.
 */
import type { AmpMap } from './map.js';
import { contentLayerOf, layerIdOf } from './layers.js';
import { BLOCKS } from '../content/blocks.js';
import { TILESETS } from '../tiling.js';

/** The tile sets painted in the map (unlocked layers), most used first: id, label and how many cells. */
export function tileSetCounts(map: AmpMap): Array<{ id: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const [id, data] of Object.entries(map.layers)) {
    if (contentLayerOf(id) !== BLOCKS || lockedLayer(map, id)) continue;
    for (const v of data.values()) if (typeof v === 'string') counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([id, count]) => ({ id, label: TILESETS.find((t) => t.id === id)?.label ?? id, count }))
    .sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : 1));
}

const lockedLayer = (map: AmpMap, dataId: string): boolean => !!map.layerDefs.find((l) => l.id === layerIdOf(dataId))?.locked;

/** The edits that turn every `from` tile into `to` (none when they are the same or `to` is not a tile set). Its length is the preview count. */
export function replaceTileSetEdits(map: AmpMap, from: string, to: string): Array<{ layer: string; key: string; value: unknown }> {
  if (!from || from === to || !TILESETS.some((t) => t.id === to)) return [];
  const out: Array<{ layer: string; key: string; value: unknown }> = [];
  for (const [id, data] of Object.entries(map.layers)) {
    if (contentLayerOf(id) !== BLOCKS || lockedLayer(map, id)) continue;
    for (const [key, v] of data) if (v === from) out.push({ layer: id, key, value: to });
  }
  return out;
}
