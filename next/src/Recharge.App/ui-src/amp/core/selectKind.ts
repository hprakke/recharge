/**
 * B10: select every placed thing of a kind (all spikes, all trigger zones...), or every thing placed with the same brush
 * as the one selected ("select similar"). Only visible, unlocked editor layers count, so the result can be moved,
 * turned or deleted. Course parts are not cell things and are never part of it. Pure: no DOM.
 */
import type { AmpMap } from './map.js';
import { layerIdOf } from './layers.js';
import { CONTENT, contentOfLayer } from '../content/index.js';
import type { ContentType } from '../content/types.js';

export interface KindCount { id: string; label: string; count: number }

/** The data layers of a content type in the map that are visible and unlocked. */
function usableLayers(map: AmpMap, c: ContentType): string[] {
  return Object.keys(map.layers).filter((id) => {
    if (id !== c.layer && !id.startsWith(c.layer + '@')) return false;
    const def = map.layerDefs.find((l) => l.id === layerIdOf(id));
    return !!def && def.visible && !def.locked;
  });
}

/** The kinds a "select all" can pick, with how many of each are selectable now (kinds with none are left out). */
export function selectableKinds(map: AmpMap): KindCount[] {
  const out: KindCount[] = [];
  for (const c of CONTENT) {
    if (c.layer === 'course') continue;
    let n = 0;
    for (const id of usableLayers(map, c)) n += map.layers[id].size;
    if (n) out.push({ id: c.id, label: c.label, count: n });
  }
  return out;
}

/**
 * Every thing of a content type (by its id), in key order per layer. `brush`: only those its brush placed (the
 * eyedropper's notion of "the same thing").
 */
export function membersOfKind(map: AmpMap, contentId: string, brush?: string): Array<{ layer: string; key: string }> {
  const c = CONTENT.find((x) => x.id === contentId);
  if (!c || c.layer === 'course') return [];
  const out: Array<{ layer: string; key: string }> = [];
  for (const id of usableLayers(map, c)) {
    const keys = [...map.layers[id].keys()].sort();
    for (const key of keys) {
      if (brush !== undefined && c.brushOf(map.get(id, key))?.brush.id !== brush) continue;
      out.push({ layer: id, key });
    }
  }
  return out;
}

/** The kind and brush of a selected thing, for "select similar"; null for nothing or a course part. */
export function kindOfSelection(map: AmpMap, sel: { layer: string; key: string } | null): { content: string; brush: string | null } | null {
  if (!sel) return null;
  const c = contentOfLayer(sel.layer);
  const v = map.get(sel.layer, sel.key);
  if (!c || c.layer === 'course' || v === undefined) return null;
  return { content: c.id, brush: c.brushOf(v)?.brush.id ?? null };
}
