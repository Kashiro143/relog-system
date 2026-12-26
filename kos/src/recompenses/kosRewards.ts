import type { AtelierStore } from "../atelier/data";
import type { AtelierSettings } from "../atelier/model";
import { appUrl } from "../appUrl";
import { saveBarre } from "../barre/data";
import { BUGS, type BugId } from "../barre/model";
import { current } from "../twitch/auth";
import { createReward, deleteReward, listRewards, pauseReward, updateReward, type ApiReward } from "../twitch/rewards";
import { EMPTY_FORM, LIMITS, toBody } from "../twitch/rewardsModel";
import { PUB, PUB_BEFORE } from "./model";

// Récompenses liées à un outil du K-OS : les bugs de la barre et l'Atelier.
// Le dock et la page Récompenses passent tous les deux par ici.

const GONE = "La récompense n'existe plus sur Twitch : crée-la à nouveau.";
const needTwitch = () => {
  if (!current()) throw new Error("Connecte d'abord Twitch dans Mon compte.");
};
/** Pas enregistrée, K-OS ne verrait pas ses achats : elle ne doit pas rester en vente. */
async function keep(r: ApiReward, save: Promise<void>) {
  await save.catch(async (e) => {
    await deleteReward(r.id).catch(() => {});
    throw e;
  });
}

export async function createBugReward(me: string, id: BugId, cost?: number): Promise<ApiReward> {
  needTwitch();
  const bug = BUGS.find((b) => b.id === id)!;
  const r = await createReward(toBody({ ...EMPTY_FORM, title: bug.title, cost: cost ?? bug.cost, prompt: bug.prompt, color: "#ff4757", cooldownOn: true, cooldown: 60 }, "create"));
  await keep(r, saveBarre(me, { [`rewards/${id}`]: r.id }));
  return r;
}

export function atelierReward(me: string, store: Pick<AtelierStore, "patch">, settings: () => AtelierSettings) {
  const link = `${appUrl("atelier.html")}?u=${encodeURIComponent(me)}`;
  const long = `Crée ton bug ici : ${link} puis écris ton code. Kashiro lit tout avant de l'afficher.`;
  const prompt = long.length <= LIMITS.prompt ? long : `Crée ton bug ici : ${link} puis écris ton code.`;
  /** Pause ou reprise de la récompense. Supprimée sur Twitch : on l'oublie, pour pouvoir la recréer. */
  async function pause(on: boolean) {
    try {
      await pauseReward(settings().rewardId, on);
    } catch (e) {
      if (!(e as Error).message.startsWith("Récompense introuvable")) throw e;
      await store.patch({ "settings/on": false, "settings/rewardId": "" });
      throw new Error(GONE);
    }
  }
  return {
    link,
    async create(cost = PUB.cost) {
      needTwitch();
      const r = await createReward(toBody({ ...EMPTY_FORM, title: PUB.title, cost, input: true, prompt, color: "#ff4757" }, "create"));
      await keep(r, store.patch({ "settings/rewardId": r.id }));
      // Twitch la met en vente tout de suite : en pause tant que l'Atelier est fermé.
      if (!settings().on) await pauseReward(r.id, true);
    },
    /** La récompense porte encore son nom d'avant. */
    async outdated() {
      const id = settings().rewardId;
      if (!id || !current()) return false;
      return (await listRewards()).all.some((r) => r.id === id && r.title === PUB_BEFORE);
    },
    /** Nouveau nom et nouveau texte. Prix, pause et achats en attente ne changent pas. */
    async rename() {
      needTwitch();
      await updateReward(settings().rewardId, { title: PUB.title, prompt });
    },
    /** L'Atelier et sa récompense s'ouvrent et se ferment ensemble. */
    async open(on: boolean) {
      if (on) {
        needTwitch();
        if (!settings().rewardId) throw new Error("Crée d'abord la récompense.");
        await store.patch({ "settings/on": true });
        try {
          await pause(false);
        } catch (e) {
          await store.patch({ "settings/on": false });
          throw e;
        }
        return;
      }
      let problem = "";
      if (settings().rewardId) await pause(true).catch((e) => (problem = (e as Error).message));
      await store.patch({ "settings/on": false });
      if (problem) throw new Error(problem === GONE ? GONE : `Atelier fermé, mais la récompense est encore en vente : mets-la en pause sur Twitch. (${problem})`);
    },
  };
}
