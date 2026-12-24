import { firebaseAtelier } from "../atelier/data";
import type { AtelierSettings } from "../atelier/model";
import { saveBarre, watchBarre } from "../barre/data";
import type { BugId } from "../barre/model";
import { createReward, deleteReward, listRewards, updateReward, type ApiReward } from "../twitch/rewards";
import { atelierReward, createBugReward } from "./kosRewards";
import type { Links, Row } from "./model";

/** Ce dont la page a besoin, en vrai (Twitch et Firebase) ou en démo. */
export interface Backend {
  list(): Promise<{ all: ApiReward[]; manageable: Set<string> }>;
  create(body: Record<string, unknown>): Promise<unknown>;
  createBug(id: BugId, cost: number): Promise<unknown>;
  createPub(cost: number): Promise<unknown>;
  update(id: string, body: Record<string, unknown>): Promise<unknown>;
  /** Mettre en vente ou en pause ; pour « Créer une pub », ouvre ou ferme l'Atelier avec. */
  sell(row: Row, on: boolean): Promise<unknown>;
  remove(row: Row): Promise<unknown>;
  watchLinks(cb: (l: Links) => void): void;
}

export function liveBackend(me: string): Backend {
  const store = firebaseAtelier(me);
  let settings: AtelierSettings = { on: false, rewardId: "" };
  const pub = atelierReward(me, store, () => settings);
  return {
    list: listRewards,
    create: createReward,
    createBug: (id, cost) => createBugReward(me, id, cost),
    createPub: (cost) => pub.create(cost),
    update: updateReward,
    async sell(row, on) {
      // Masquée aux viewers : la remettre en vente la montre aussi.
      if (on && !row.reward!.is_enabled) await updateReward(row.reward!.id, { is_enabled: true });
      return row.kind === "pub" ? pub.open(on) : updateReward(row.reward!.id, { is_paused: !on });
    },
    async remove(row) {
      // L'Atelier d'abord : fermé, il ne propose plus une récompense qui disparaît.
      if (row.kind === "pub") await store.patch({ "settings/on": false });
      await deleteReward(row.reward!.id);
      if (row.kind === "pub") await store.patch({ "settings/rewardId": "" });
      if (row.bug) await saveBarre(me, { [`rewards/${row.bug}`]: null });
    },
    watchLinks(cb) {
      const links: Partial<Links> = {};
      const got = (l: Partial<Links>) => {
        Object.assign(links, l);
        if (links.bugs && links.pub !== undefined) cb(links as Links);
      };
      watchBarre(me, (s) => got({ bugs: s.rewards }));
      store.watchSettings((s) => ((settings = s), got({ pub: s.rewardId })));
    },
  };
}
