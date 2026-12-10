// « Se souvenir sur ce PC » : port et mot de passe OBS gardés dans ce navigateur
// (localStorage), pour se reconnecter tout seul après un rechargement.
// Le mot de passe ne quitte jamais le PC : OBS écoute en local.

export interface KeyStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const KEY = "kos.obs.login";

export function loadObsLogin(s: KeyStore): { port: number; password: string } | null {
  try {
    const raw = s.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { port?: unknown; password?: unknown };
    if (typeof v.port !== "number" || !Number.isInteger(v.port) || v.port < 1 || v.port > 65535) return null;
    if (typeof v.password !== "string") return null;
    return { port: v.port, password: v.password };
  } catch {
    return null;
  }
}

export function saveObsLogin(s: KeyStore, port: number, password: string): void {
  try {
    s.setItem(KEY, JSON.stringify({ port, password }));
  } catch {
    /* stockage refusé : rien n'est gardé */
  }
}

export function forgetObsLogin(s: KeyStore): void {
  try {
    s.removeItem(KEY);
  } catch {
    /* rien à faire */
  }
}
