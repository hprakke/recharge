/**
 * #26: the review queue's reasoning, DOM-free. Every submission gets an automatic checklist (what a reviewer would look
 * at first), the queue is ordered and filtered, and rejection reasons come from short templates the reviewer can edit.
 * The hub's API is unchanged (approve / reject with a reason): this only helps the person deciding.
 */
import type { PendingSubmission } from './review.js';

export type CheckLevel = 'ok' | 'warn' | 'fail';
export interface Check { id: string; level: CheckLevel; text: string }

/** Files a mod should never ship: things that run on their own outside the game. */
const RISKY = /\.(exe|bat|cmd|com|scr|ps1|psm1|vbs|vbe|js|jse|wsf|msi|msp|lnk|reg|hta|cpl|jar|sh)$/i;
const BIG_BYTES = 50 * 1024 * 1024;
const MIN_DESCRIPTION = 20;

const kindOf = (item: Pick<PendingSubmission, 'kind'>): string => item.kind.toLowerCase().replace(/s$/, '');

export function reviewChecks(item: PendingSubmission): Check[] {
  const checks: Check[] = [];
  const kind = kindOf(item);
  const isMod = kind === 'mod';

  if (item.sourceUrl) checks.push({ id: 'source', level: 'ok', text: 'Source code on GitHub' });
  else checks.push({ id: 'source', level: isMod ? 'fail' : 'warn', text: isMod ? 'No GitHub source code (mods need it)' : 'No source link' });

  const desc = item.description.trim();
  if (desc.length >= MIN_DESCRIPTION) checks.push({ id: 'description', level: 'ok', text: 'Has a description' });
  else checks.push({ id: 'description', level: 'warn', text: desc ? 'Very short description' : 'No description' });

  const risky = item.files.filter((f) => RISKY.test(f));
  if (risky.length) checks.push({ id: 'files', level: 'fail', text: 'Runnable files: ' + risky.join(', ') });
  else if (!item.files.length) checks.push({ id: 'files', level: 'warn', text: 'No file list' });
  else if (isMod && !item.files.some((f) => /\.dll$/i.test(f))) checks.push({ id: 'files', level: 'warn', text: 'No .dll in a mod' });
  else checks.push({ id: 'files', level: 'ok', text: item.files.length === 1 ? '1 file' : item.files.length + ' files' });

  if (item.fileSize !== null && item.fileSize > BIG_BYTES) checks.push({ id: 'size', level: 'warn', text: 'Large upload (over 50 MB)' });

  if (!item.version.trim()) checks.push({ id: 'version', level: 'warn', text: 'No version number' });

  if (item.updateOf) checks.push({ id: 'update', level: 'ok', text: 'Update of a published item' });
  return checks;
}

/** The worst level of a checklist. */
export function verdict(checks: Check[]): CheckLevel {
  if (checks.some((c) => c.level === 'fail')) return 'fail';
  if (checks.some((c) => c.level === 'warn')) return 'warn';
  return 'ok';
}

export type QueueFilter = 'all' | 'new' | 'updates' | 'flagged';

/** Oldest first (whoever waited longest is next); unknown dates last. */
export function queueOrder(items: PendingSubmission[]): PendingSubmission[] {
  const t = (s: PendingSubmission): number => { const v = Date.parse(s.createdAt); return Number.isFinite(v) ? v : Number.POSITIVE_INFINITY; };
  return [...items].sort((a, b) => t(a) - t(b));
}

export function filterQueue(items: PendingSubmission[], filter: QueueFilter, kind = 'all'): PendingSubmission[] {
  return items.filter((s) => {
    if (kind !== 'all' && kindOf(s) !== kind.replace(/s$/, '')) return false;
    if (filter === 'new') return !s.updateOf;
    if (filter === 'updates') return !!s.updateOf;
    if (filter === 'flagged') return verdict(reviewChecks(s)) !== 'ok';
    return true;
  });
}

export const REASON_TEMPLATES: Array<{ id: string; label: string; text: string }> = [
  { id: 'source', label: 'No source', text: 'Please link the public GitHub repository with this mod\'s source code.' },
  { id: 'description', label: 'Description', text: 'Please add a description of what it does and how to use it.' },
  { id: 'files', label: 'Unsafe files', text: 'The upload contains files that run outside the game (executables or scripts). Please remove them.' },
  { id: 'broken', label: 'Doesn\'t work', text: 'It did not work when we tried it. Please check it on the current game version and upload again.' },
  { id: 'duplicate', label: 'Duplicate', text: 'This looks like a copy of an item that is already published.' },
  { id: 'content', label: 'Content rules', text: 'The content does not fit the community rules.' },
];

/** The templates that match a submission's failed or warned checks, first. */
export function suggestedReasons(item: PendingSubmission): string[] {
  const flagged = new Set(reviewChecks(item).filter((c) => c.level !== 'ok').map((c) => c.id));
  const first = REASON_TEMPLATES.filter((t) => flagged.has(t.id));
  return [...first, ...REASON_TEMPLATES.filter((t) => !flagged.has(t.id))].map((t) => t.id);
}

/** Add a template to a reason being written (new line, no repeats). */
export function addReason(current: string, templateId: string): string {
  const t = REASON_TEMPLATES.find((x) => x.id === templateId);
  if (!t || current.includes(t.text)) return current;
  const base = current.trimEnd();
  return base ? base + '\n' + t.text : t.text;
}
