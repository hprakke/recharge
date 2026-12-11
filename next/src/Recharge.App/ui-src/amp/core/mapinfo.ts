/**
 * B6: the map's info - its description and #tags - as the Library shows them. Tags are not a separate field: the Library
 * reads them out of the description (lib/libraryNav extractTags), so adding a tag appends "#tag" to the description and
 * removing one takes every "#tag" of it out. The description saves as the map file's `description` (and the upload form
 * starts from it), capped like the upload form. Pure.
 */
import { extractTags } from '../../lib/libraryNav.js';
import { DESCRIPTION_MAX } from '../../lib/upload.js';

export { extractTags, DESCRIPTION_MAX };

/** A tag as the Library would read it from "#text": lower case, letters / digits / - / _, starting with a letter; '' if none. */
export function normalizeTag(text: string): string {
  const t = text.trim().replace(/^#+/, '');
  return extractTags('#' + t)[0] ?? '';
}

/** The description with a tag added at the end (on its own line of tags); unchanged if it already has it or the tag is not one. */
export function addTag(description: string, tag: string): string {
  const t = normalizeTag(tag);
  if (!t || extractTags(description).includes(t)) return description;
  const body = description.replace(/\s+$/, '');
  if (!body) return '#' + t;
  // keep tags together: a description ending in a line of tags gets the new one on that line
  const lastLine = body.slice(body.lastIndexOf('\n') + 1);
  const tagLine = lastLine.trim().split(/\s+/).every((w) => /^#[a-z][\w-]*$/i.test(w));
  return body + (tagLine ? ' ' : '\n\n') + '#' + t;
}

/** The description with every "#tag" of a tag removed (case-insensitive), tidying the spaces it leaves. */
export function removeTag(description: string, tag: string): string {
  const t = normalizeTag(tag);
  if (!t) return description;
  const escaped = t.replace(/[-]/g, '\\-');
  const re = new RegExp('(^|[^\\w&#])#' + escaped + '(?![\\w-])', 'gi');
  return description
    .replace(re, '$1')
    .split('\n').map((l) => l.replace(/[ \t]{2,}/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** What the card preview shows of a description: the text without its trailing tag line, on one line, cut at `max` chars. */
export function cardBlurb(description: string, max = 140): string {
  const lines = description.trim().split('\n');
  while (lines.length && lines[lines.length - 1].trim().split(/\s+/).every((w) => /^#[a-z][\w-]*$/i.test(w))) lines.pop();
  const text = lines.join(' ').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

/** Problems the upload form would raise about the description, or null. */
export function descriptionIssue(description: string): string | null {
  return description.trim().length > DESCRIPTION_MAX ? 'The description is over ' + DESCRIPTION_MAX + ' characters.' : null;
}
