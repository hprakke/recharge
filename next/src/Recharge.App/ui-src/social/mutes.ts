/** S12: muted conversations, kept on this device. A muted chat raises no toast or desktop alert and leaves the badge count. */
import { Mutes, type KeyStore } from './chatTools.js';

function storage(): KeyStore | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

const mutes = new Mutes(storage());
let listeners: Array<() => void> = [];

export function isMuted(convId: string): boolean {
  return mutes.has(convId);
}

export function setMuted(convId: string, on: boolean): void {
  mutes.set(convId, on);
  for (const l of listeners.slice()) {
    try { l(); } catch (error) { console.error('mute listener failed', error); }
  }
}

export function onMutes(listener: () => void): () => void {
  listeners = listeners.concat(listener);
  return () => { listeners = listeners.filter((l) => l !== listener); };
}
