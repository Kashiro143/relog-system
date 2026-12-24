// Images privées de la maison : relog/visages/{membre}/{clé}. Elles ne sont ni dans
// le site ni dans le code public. La source OBS les lit avec la clé de son adresse ;
// sans clé, portrait() montre le logo power.

const NAMES = ["yeux", "coeur", "salut", "boit"] as const;
export type Visage = (typeof NAMES)[number];
export type Images = Partial<Record<Visage, string>>;

const KEY = /^[A-Za-z0-9]{32}$/;
const IMAGE = /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/;

export const visagesPath = (actorId: string, key = "") => `relog/visages/${actorId}${key && `/${key}`}`;

/** Clé d'une adresse (`#k=…`). Après le #, le navigateur ne l'envoie jamais au site. */
export function keyOf(hash: string): string | null {
  const k = hash.startsWith("#k=") ? hash.slice(3) : "";
  return KEY.test(k) ? k : null;
}
/** Clé rangée chez le membre, lisible par lui seul. */
export const pickKey = (raw: unknown): string | null => Object.keys((raw ?? {}) as object).find((k) => KEY.test(k)) ?? null;

export const barreUrl = (page: string, actorId: string, key: string | null, jeu = false) => `${page}?u=${encodeURIComponent(actorId)}${jeu ? "&jeu=1" : ""}${key ? `#k=${key}` : ""}`;

/** Les adresses vont dans du HTML : tout ce qui n'est pas une image webp est ignoré. */
export function readImages(raw: unknown): Images {
  const o = (raw ?? {}) as Record<string, unknown>;
  return Object.fromEntries(NAMES.flatMap((n) => (typeof o[n] === "string" && IMAGE.test(o[n]) ? [[n, o[n]]] : [])));
}
