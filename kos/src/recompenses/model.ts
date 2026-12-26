import { BUGS, type BugId } from "../barre/model.ts";
import { LIMITS, splitRewards, type ApiReward } from "../twitch/rewardsModel.ts";

// Page Récompenses : rangement par outil et changements de prix (modèle pur).

export const PUB = { title: "Créer un bug", cost: 2000 };
/** Son nom d'avant, quand on ne créait que des pubs. */
export const PUB_BEFORE = "Créer une pub";

export interface Links {
  /** Récompense de chaque bug (relog/barre). */
  bugs: Partial<Record<BugId, string>>;
  /** Récompense de l'Atelier. */
  pub: string;
}
export interface Row {
  key: string;
  title: string;
  cost: number;
  /** Absente : pas encore créée sur Twitch. */
  reward?: ApiReward;
  bug?: BugId;
  kind?: "pub";
}

export function groupRewards(all: ApiReward[], manageable: Set<string>, links: Links): { bugs: Row[]; tools: Row[]; others: ApiReward[] } {
  const { mine, others } = splitRewards(all, manageable);
  const byId = new Map(mine.map((r) => [r.id, r]));
  const row = (key: string, base: { title: string; cost: number }, id: string | undefined, o: Partial<Row>): Row => {
    const reward = id ? byId.get(id) : undefined;
    if (reward) byId.delete(reward.id);
    return { key, ...o, title: reward?.title ?? base.title, cost: reward?.cost ?? base.cost, ...(reward && { reward }) };
  };
  const bugs = BUGS.map((b) => row(`bug:${b.id}`, b, links.bugs[b.id], { bug: b.id }));
  const pub = row("pub", PUB, links.pub, { kind: "pub" });
  return { bugs, tools: [pub, ...[...byId.values()].map((r) => ({ key: r.id, title: r.title, cost: r.cost, reward: r }))], others };
}

/** Prix écrit à la main ; null s'il ne va pas. */
export function readCost(text: string): number | null {
  const t = text.replace(/\s/g, "");
  const n = Number(t);
  return /^\d+$/.test(t) && n >= 1 && n <= LIMITS.cost ? n : null;
}

/** `drafts` : id de la récompense → prix écrit. */
export function priceChanges(drafts: Map<string, string>, all: ApiReward[]): { changes: { id: string; title: string; cost: number }[]; bad: string[] } {
  const changes: { id: string; title: string; cost: number }[] = [];
  const bad: string[] = [];
  for (const [id, text] of drafts) {
    const r = all.find((x) => x.id === id);
    if (!r) continue;
    const cost = readCost(text);
    if (cost === null) bad.push(id);
    else if (cost !== r.cost) changes.push({ id, title: r.title, cost });
  }
  return { changes, bad };
}

export type Sale = "vente" | "pause" | "masquee";
export const saleOf = (r: ApiReward): Sale => (!r.is_enabled ? "masquee" : r.is_paused ? "pause" : "vente");

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[-'’.]/g, "");
/** Chaque mot cherché est dans le titre, sans tenir compte des accents ni des tirets. */
export const matches = (title: string, query: string) => plain(query).split(/\s+/).every((w) => plain(title).includes(w));

export type Filter = "tout" | "vente" | "pause" | "creer" | "ailleurs";
export const filterOf = (r: ApiReward | undefined, elsewhere: boolean): Exclude<Filter, "tout"> => (elsewhere ? "ailleurs" : !r ? "creer" : saleOf(r) === "vente" ? "vente" : "pause");
