import { h } from '../dom.js';
import { icon } from '../icons.js';

export type ToastKind = 'info' | 'success' | 'error';

function container(): HTMLElement {
  let existing = document.getElementById('toast-container');
  if (existing) return existing;
  const root = h('div', {
    className: 'toast-container',
    attrs: { id: 'toast-container', 'aria-live': 'polite', 'aria-atomic': 'false' },
  });
  document.body.appendChild(root);
  return root;
}

/** The last toasts, newest first, for the "Recent notifications" sheet (G8). */
export interface ToastRecord { text: string; kind: ToastKind; at: number }
const history: ToastRecord[] = [];
export const TOAST_HISTORY_MAX = 30;

export function recordToast(list: ToastRecord[], entry: ToastRecord, max = TOAST_HISTORY_MAX): ToastRecord[] {
  list.unshift(entry);
  if (list.length > max) list.length = max;
  return list;
}

export function toastHistory(): ToastRecord[] {
  return history.slice();
}

/** A short-lived message at the bottom right. Pass `onClick` to make it act on a click (it still dismisses). */
export function toast(text: string, kind: ToastKind = 'info', onClick?: () => void): HTMLElement {
  recordToast(history, { text, kind, at: Date.now() });
  const node = h('div', {
    className: 'toast toast-' + kind + (onClick ? ' toast-clickable' : ''),
    attrs: { role: 'status' },
  });
  node.appendChild(icon(kind === 'success' ? 'check' : kind === 'error' ? 'alert' : 'sparkles', 18));
  node.appendChild(h('span', { className: 'toast-text', text }));
  let timer = 0;
  const dismiss = () => {
    window.clearTimeout(timer);
    if (node.parentNode) node.parentNode.removeChild(node);
  };
  node.addEventListener('click', () => { if (onClick) { try { onClick(); } catch (e) { console.error('toast action failed', e); } } dismiss(); });
  container().appendChild(node);
  timer = window.setTimeout(dismiss, onClick ? 6000 : 4200);
  return node;
}
