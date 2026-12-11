/** Settings search (G4), preference backup (G5) and section reset (G6). The logic is DOM-free for tests. */

/** Lowercase words of a query; a row matches when every word appears in its text. */
export function queryWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export function rowMatches(text: string, words: string[]): boolean {
  if (words.length === 0) return true;
  const t = text.toLowerCase();
  return words.every((w) => t.includes(w));
}

/** Device preferences that belong in a backup: Recharge UI keys, never anything that looks like a credential. */
export function isBackupKey(key: string): boolean {
  if (!key.startsWith('recharge.') && !key.startsWith('recharge-')) return false;
  return !/token|session|secret|password|auth|cookie/i.test(key);
}

export interface Backup { app: 'recharge'; kind: 'preferences'; version: 1; savedAt: string; values: Record<string, string> }

export function makeBackup(entries: Array<[string, string]>, now = new Date()): Backup {
  const values: Record<string, string> = {};
  for (const [key, value] of entries) if (isBackupKey(key)) values[key] = value;
  return { app: 'recharge', kind: 'preferences', version: 1, savedAt: now.toISOString(), values };
}

/** Reads a backup file; returns the entries to write, or an error message. Values are capped so a bad file can't fill storage. */
export function readBackup(text: string): { entries: Array<[string, string]> } | { error: string } {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return { error: 'That file is not a Recharge preferences backup.' }; }
  const b = parsed as Partial<Backup> | null;
  if (!b || b.app !== 'recharge' || b.kind !== 'preferences' || typeof b.values !== 'object' || !b.values) {
    return { error: 'That file is not a Recharge preferences backup.' };
  }
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(b.values)) {
    if (isBackupKey(key) && typeof value === 'string' && value.length <= 20000) entries.push([key, value]);
  }
  if (entries.length === 0) return { error: 'The backup holds no preferences.' };
  return { entries };
}

/** Keys the Appearance reset clears (display, navigation animation, icons-only, sidebar). */
export const APPEARANCE_KEYS = ['recharge.display', 'recharge.nav.anim', 'recharge.nav.glyphs', 'recharge.sidebar.collapsed'];
