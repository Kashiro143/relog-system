// Ce que la barre garde sur ce PC : jeux et titres. Jamais dans la base.

export function lireMemoire(cle: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(cle) ?? "null");
  } catch {
    return null;
  }
}

/** false : le stockage refuse, rien n'est gardé. */
export function ecrireMemoire(cle: string, v: unknown): boolean {
  try {
    localStorage.setItem(cle, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}
