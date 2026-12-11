/** Undo / redo: every edit is a change of one value in one layer; a stroke groups the changes of one drag. */
export interface Change { layer: string; key: string; before: unknown; after: unknown }

export class History {
  private undoStack: Change[][] = [];
  private redoStack: Change[][] = [];
  private open: Change[] | null = null;
  limit = 500;
  /** Bumped on every push, undo, redo and clear (the history list redraws when it changes). */
  version = 0;

  /** Start grouping changes (a drag). Nested begins join the outer stroke. */
  begin(): void { if (!this.open) this.open = []; }
  /** Record one change; outside a stroke it is its own step. */
  record(c: Change): void {
    if (c.before === c.after || JSON.stringify(c.before) === JSON.stringify(c.after)) return;
    if (this.open) {
      // keep the oldest "before" of a cell touched twice in one stroke
      const prior = this.open.find((o) => o.layer === c.layer && o.key === c.key);
      if (prior) prior.after = c.after; else this.open.push(c);
    } else this.push([c]);
  }
  end(): boolean {
    const stroke = this.open;
    this.open = null;
    if (!stroke) return false;
    const real = stroke.filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
    if (!real.length) return false;
    this.push(real);
    return true;
  }
  private push(step: Change[]): void {
    this.version++;
    this.undoStack.push(step);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }
  get canUndo(): boolean { return this.undoStack.length > 0; }
  /** How many steps are applied, and how many there are in all (undone ones included). */
  get done(): number { return this.undoStack.length; }
  get total(): number { return this.undoStack.length + this.redoStack.length; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  /** The step to revert (newest first), or null. The caller applies each change's `before`. */
  undo(): Change[] | null {
    const step = this.undoStack.pop();
    if (!step) return null;
    this.version++;
    this.redoStack.push(step);
    return step.slice().reverse();
  }
  redo(): Change[] | null {
    const step = this.redoStack.pop();
    if (!step) return null;
    this.version++;
    this.undoStack.push(step);
    return step;
  }
  clear(): void { this.undoStack = []; this.redoStack = []; this.open = null; this.version++; }

  /** A14: every step, oldest first: done steps then undone ones (newest undone last). `done` is how many are applied. */
  list(): { steps: Array<{ label: string; size: number }>; done: number } {
    const all = [...this.undoStack, ...this.redoStack.slice().reverse()];
    return { steps: all.map((s) => ({ label: describeStep(s), size: s.length })), done: this.undoStack.length };
  }
}

const NOUNS: Record<string, [string, string]> = {
  blocks: ['tile', 'tiles'], spikes: ['spike', 'spikes'], vines: ['vine', 'vines'], moss: ['moss patch', 'moss patches'], arrows: ['arrow', 'arrows'],
  objects: ['object', 'objects'], movers: ['mover', 'movers'], deco: ['scenery piece', 'scenery'], images: ['image', 'images'],
  triggers: ['trigger', 'triggers'], nodes: ['node', 'nodes'], course: ['course part', 'course parts'],
};
const noun = (layer: string, n: number): string => {
  const at = layer.indexOf('@');
  const base = at < 0 ? layer : layer.slice(0, at);
  const w = NOUNS[base] ?? ['thing', 'things'];
  return n === 1 ? w[0] : w[1];
};

/** A14: a short label for one undo step ("Add 12 tiles", "Move 3 things", "Edit trigger"). */
export function describeStep(step: Change[]): string {
  if (!step.length) return 'Nothing';
  let adds = 0, removes = 0, edits = 0;
  const layers = new Set<string>();
  for (const c of step) {
    layers.add(c.layer);
    if (c.before === undefined && c.after !== undefined) adds++;
    else if (c.before !== undefined && c.after === undefined) removes++;
    else edits++;
  }
  const one = layers.size === 1 ? [...layers][0] : null;
  const what = (n: number): string => (one ? noun(one, n) : n === 1 ? 'thing' : 'things');
  if (adds && removes && !edits && adds === removes) return 'Move ' + adds + ' ' + what(adds);
  if (adds && !removes && !edits) return 'Add ' + adds + ' ' + what(adds);
  if (removes && !adds && !edits) return 'Remove ' + removes + ' ' + what(removes);
  if (edits === 1 && !adds && !removes) return 'Edit ' + what(1);
  return 'Change ' + step.length + ' ' + what(step.length);
}
