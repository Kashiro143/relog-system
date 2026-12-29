// Connexion Twitch depuis le programme : on accepte dans son navigateur habituel, et K-OS
// demande à Twitch, toutes les quelques secondes, si c'est fait (« Device Code Flow »).
// La page de connexion de Twitch restait bloquée quand on l'affichait dans le programme.
// Fonctions pures, testées par appareil.test.ts.

export interface Demande {
  /** Gardé par K-OS : sert à récupérer l'accès. */
  appareil: string;
  /** Montré au streamer, déjà rempli dans l'adresse. */
  code: string;
  adresse: string;
  expireA: number;
  pauseMs: number;
}

export interface Jeton {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope?: string[];
}

export type FinAttente = Jeton | "denied" | "failed" | "expired" | "cancelled";

export function lireDemande(v: unknown, maintenant: number): Demande | null {
  const o = (v ?? {}) as Record<string, unknown>;
  const { device_code: appareil, user_code: code, verification_uri: adresse } = o;
  if (typeof appareil !== "string" || typeof code !== "string" || typeof adresse !== "string") return null;
  if (!appareil || !adresse.startsWith("https://www.twitch.tv/")) return null;
  const duree = typeof o.expires_in === "number" ? o.expires_in : 600;
  const pause = typeof o.interval === "number" ? o.interval : 5;
  return { appareil, code, adresse, expireA: maintenant + duree * 1000, pauseMs: Math.max(1, pause) * 1000 };
}

export function lireReponse(status: number, corps: unknown): Jeton | "attendre" | "ralentir" | "denied" | "failed" {
  const o = (corps ?? {}) as Partial<Jeton> & { message?: unknown };
  if (status >= 200 && status < 300) return o.access_token && o.refresh_token ? (o as Jeton) : "failed";
  if (status === 429 || o.message === "slow_down") return "ralentir";
  if (status >= 500 || o.message === "authorization_pending") return "attendre";
  return o.message === "access_denied" ? "denied" : "failed";
}

export async function attendreAccord(o: {
  demande: Demande;
  interroger: () => Promise<{ status: number; corps: unknown }>;
  dormir: (ms: number) => Promise<void>;
  maintenant: () => number;
  annule: () => boolean;
}): Promise<FinAttente> {
  let pause = o.demande.pauseMs;
  while (o.maintenant() < o.demande.expireA) {
    await o.dormir(pause);
    if (o.annule()) return "cancelled";
    const r = await o.interroger().then((x) => lireReponse(x.status, x.corps), () => "attendre" as const);
    if (o.annule()) return "cancelled";
    if (r === "ralentir") pause += 5000;
    else if (r !== "attendre") return r;
  }
  return "expired";
}
