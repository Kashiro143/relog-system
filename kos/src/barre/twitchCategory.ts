import { current, helix } from "../twitch/auth";

// Catégorie Twitch actuelle de la chaîne connectée (GET /helix/channels, aucun scope requis).

/** Nom de la catégorie, "" si la chaîne n'en a jamais eu, null si Twitch n'est pas connecté ou refuse. */
export async function readCategory(): Promise<string | null> {
  const s = current();
  if (!s) return null;
  try {
    const res = await helix(`channels?broadcaster_id=${encodeURIComponent(s.userId)}`);
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: { game_name?: unknown }[] };
    const name = body.data?.[0]?.game_name;
    return typeof name === "string" ? name : null;
  } catch {
    return null;
  }
}
