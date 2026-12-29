// La chaîne Twitch connectée : chercher un jeu, lire et changer la catégorie et le titre.
// `appel` a la forme de helix() (auth.ts), donné par l'appelant : tout se teste sans réseau.

export type Appel = (path: string, init?: RequestInit) => Promise<Response>;

export interface Jeu {
  /** Identifiant Twitch ; "" = activité qui n'existe pas sur Twitch. */
  id: string;
  name: string;
  image: string;
}

/** droit : il manque l'accord ; absent : Twitch n'est pas connecté. */
export type Envoi = "ok" | "droit" | "absent" | "refus";

/** Un appel sans réponse ne doit pas bloquer les ordres suivants. */
const DELAI_MS = 8000;

async function lire(appel: Appel, path: string): Promise<Record<string, unknown>[] | null> {
  try {
    const r = await appel(path, { signal: AbortSignal.timeout(DELAI_MS) });
    if (!r.ok) return null;
    const { data } = (await r.json()) as { data?: unknown };
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

const versJeu = (g: Record<string, unknown>): Jeu[] =>
  typeof g?.id === "string" && typeof g.name === "string" && g.name
    ? [{ id: g.id, name: g.name, image: typeof g.box_art_url === "string" ? g.box_art_url.replace("{width}x{height}", "104x144") : "" }]
    : [];

/** null : Twitch ne répond pas. Aucun accord n'est nécessaire. */
export async function chercherJeux(appel: Appel, q: string): Promise<Jeu[] | null> {
  return (await lire(appel, `search/categories?query=${encodeURIComponent(q)}&first=8`))?.flatMap(versJeu) ?? null;
}

export async function jeuParId(appel: Appel, id: string): Promise<Jeu | null> {
  return (await lire(appel, `games?id=${encodeURIComponent(id)}`))?.flatMap(versJeu)[0] ?? null;
}

export async function lireChaine(appel: Appel, userId: string): Promise<{ jeu: Jeu; titre: string } | null> {
  const c = (await lire(appel, `channels?broadcaster_id=${encodeURIComponent(userId)}`))?.[0];
  if (!c || typeof c.game_name !== "string") return null;
  return { jeu: { id: typeof c.game_id === "string" ? c.game_id : "", name: c.game_name, image: "" }, titre: typeof c.title === "string" ? c.title : "" };
}

export async function ecrireChaine(appel: Appel, userId: string, c: { game_id?: string; title?: string }): Promise<Envoi> {
  try {
    const r = await appel(`channels?broadcaster_id=${encodeURIComponent(userId)}`, { method: "PATCH", signal: AbortSignal.timeout(DELAI_MS), body: JSON.stringify(c) });
    if (r.ok) return "ok";
    return r.status === 401 || r.status === 403 ? "droit" : "refus";
  } catch {
    return "refus";
  }
}
