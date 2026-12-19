// Annuler / rétablir du studio : une pile d'instantanés (texte JSON de la
// scène). Logique pure, sans DOM.

export class History {
  private past: string[] = [];
  private future: string[] = [];
  private current: string;
  private max: number;

  constructor(initial: string, max = 100) {
    this.current = initial;
    this.max = max;
  }

  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }

  /** Ferme une étape ; false si rien n'a changé depuis la précédente. */
  commit(state: string): boolean {
    if (state === this.current) return false;
    this.past.push(this.current);
    if (this.past.length > this.max) this.past.shift();
    this.future = [];
    this.current = state;
    return true;
  }

  undo(): string | null {
    return this.move(this.past, this.future);
  }
  redo(): string | null {
    return this.move(this.future, this.past);
  }

  private move(from: string[], to: string[]): string | null {
    const s = from.pop();
    if (s === undefined) return null;
    to.push(this.current);
    this.current = s;
    return s;
  }
}
