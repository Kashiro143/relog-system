// Emotes 7TV, BTTV et FFZ : celles de tout le monde et celles de la chaîne.

export type Service = "7tv" | "bttv" | "ffz";
type Lire = (url: string) => Promise<any>;
type Liste = [nom: string, url: string][];

/** null : cette chaîne n'a pas de compte chez ce service. Ce n'est pas une panne. */
const lireJson: Lire = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${url} : ${r.status}`);
  return r.json();
};

const sept = (l: any[] = []): Liste => l.map((e) => [e.name, `https://cdn.7tv.app/emote/${e.id}/2x.webp`]);
const bttv = (l: any[] = []): Liste => l.map((e) => [e.code, `https://cdn.betterttv.net/emote/${e.id}/2x`]);
const ffz = (set: any): Liste =>
  (set?.emoticons ?? []).flatMap((e: any) => {
    const url = e.animated?.["2"] ?? e.animated?.["1"] ?? e.urls?.["2"] ?? e.urls?.["1"];
    return url ? [[e.name, url]] : [];
  });

/** Pour chaque service : tout le monde d'abord, puis la chaîne, qui gagne. */
const SOURCES: Record<Service, (salon: string, lire: Lire) => Promise<Liste>> = {
  async "7tv"(salon, lire) {
    const [g, c] = await Promise.all([lire("https://7tv.io/v3/emote-sets/global"), lire(`https://7tv.io/v3/users/twitch/${salon}`)]);
    return [...sept(g?.emotes), ...sept(c?.emote_set?.emotes)];
  },
  async bttv(salon, lire) {
    const [g, c] = await Promise.all([lire("https://api.betterttv.net/3/cached/emotes/global"), lire(`https://api.betterttv.net/3/cached/users/twitch/${salon}`)]);
    return [...bttv(g ?? []), ...bttv(c?.channelEmotes), ...bttv(c?.sharedEmotes)];
  },
  async ffz(salon, lire) {
    const [g, c] = await Promise.all([lire("https://api.frankerfacez.com/v1/set/global"), lire(`https://api.frankerfacez.com/v1/room/id/${salon}`)]);
    return [...(g?.default_sets ?? []).flatMap((id: number) => ffz(g.sets?.[id])), ...ffz(c?.sets?.[c?.room?.set])];
  },
};
/** Même nom chez plusieurs services : le dernier de cette liste gagne. */
const ORDRE: Service[] = ["ffz", "bttv", "7tv"];
export const SERVICES: Service[] = [...ORDRE];

export type Recues = Partial<Record<Service, Map<string, string>>>;
export const fusionner = (r: Recues): Map<string, string> => new Map(ORDRE.flatMap((s) => [...(r[s] ?? [])]));

/** Rend les emotes de ce qui a répondu, et les services à réessayer. */
export async function chargerEmotes(salon: string, services: Service[], lire: Lire = lireJson): Promise<{ recues: Recues; rates: Service[] }> {
  const recus = await Promise.allSettled(services.map((s) => SOURCES[s](encodeURIComponent(salon), lire)));
  return {
    recues: Object.fromEntries(recus.flatMap((r, i) => (r.status === "fulfilled" ? [[services[i], new Map(r.value)]] : []))),
    rates: services.filter((_, i) => recus[i].status === "rejected"),
  };
}
