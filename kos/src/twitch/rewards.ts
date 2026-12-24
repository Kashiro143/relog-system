// Récompenses de points de chaîne via Helix, pour la chaîne connectée dans Mon compte.
// Twitch ne laisse modifier / supprimer que les récompenses créées par l'application K-OS.

import { current, helix } from "./auth";
import { toRedemption, type Redemption } from "./eventsubModel";
import { explainError, type ApiReward, type RewardForm } from "./rewardsModel";

export type { ApiReward, RewardForm } from "./rewardsModel";

const BASE = "channel_points/custom_rewards";

function broadcaster(): string {
  const s = current();
  if (!s) throw new Error("Twitch n'est pas connecté : va dans Mon compte.");
  return encodeURIComponent(s.userId);
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  let r: Response;
  try {
    r = await helix(path, init);
  } catch (e) {
    throw new Error((e as Error).message === "Twitch non connecté" ? "Twitch n'est pas connecté : va dans Mon compte." : "Twitch ne répond pas : vérifie ta connexion.");
  }
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as { message?: string };
    throw new Error(explainError(r.status, body.message ?? ""));
  }
  return r;
}

const data = async (r: Response) => ((await r.json()) as { data: ApiReward[] }).data ?? [];

/** Toutes les récompenses de la chaîne, et l'ensemble de celles que K-OS peut gérer. */
export async function listRewards(): Promise<{ all: ApiReward[]; manageable: Set<string> }> {
  const b = broadcaster();
  const [all, mine] = await Promise.all([call(`${BASE}?broadcaster_id=${b}`).then(data), call(`${BASE}?broadcaster_id=${b}&only_manageable_rewards=true`).then(data)]);
  return { all, manageable: new Set(mine.map((r) => r.id)) };
}

export async function createReward(body: Record<string, unknown>): Promise<ApiReward> {
  const r = await call(`${BASE}?broadcaster_id=${broadcaster()}`, { method: "POST", body: JSON.stringify(body) });
  return (await data(r))[0];
}

export async function updateReward(id: string, body: Record<string, unknown>): Promise<ApiReward> {
  const r = await call(`${BASE}?broadcaster_id=${broadcaster()}&id=${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
  return (await data(r))[0];
}

export async function deleteReward(id: string): Promise<void> {
  await call(`${BASE}?broadcaster_id=${broadcaster()}&id=${encodeURIComponent(id)}`, { method: "DELETE" });
}

/**
 * Valide (FULFILLED) ou rembourse (CANCELED) une demande en attente.
 * Seulement pour une récompense créée par K-OS ; sinon Twitch répond 403.
 */
export async function resolveRedemption(rewardId: string, redemptionId: string, status: "FULFILLED" | "CANCELED"): Promise<void> {
  const q = `broadcaster_id=${broadcaster()}&reward_id=${encodeURIComponent(rewardId)}&id=${encodeURIComponent(redemptionId)}`;
  try {
    await call(`${BASE}/redemptions?${q}`, { method: "PATCH", body: JSON.stringify({ status }) });
  } catch (e) {
    const m = (e as Error).message;
    if (m.startsWith("Cette récompense n'a pas été créée par K-OS")) throw new Error("Récompense pas créée par K-OS : rembourse à la main sur Twitch (ou recrée-la dans Récompenses).");
    if (m.startsWith("Récompense introuvable")) throw new Error("Demande déjà traitée sur Twitch (ou récompense supprimée).");
    throw e;
  }
}

/** Met une récompense en pause (personne ne peut l'acheter), ou la rouvre. */
export async function pauseReward(id: string, paused: boolean): Promise<void> {
  await updateReward(id, { is_paused: paused });
}

const PAGE = 50;

/** Demandes encore en attente, de la plus ancienne à la plus récente. */
export async function listWaiting(rewardId: string): Promise<Redemption[]> {
  const out: Redemption[] = [];
  const q = `broadcaster_id=${broadcaster()}&reward_id=${encodeURIComponent(rewardId)}&status=UNFULFILLED&sort=OLDEST&first=${PAGE}`;
  for (let after = ""; ; ) {
    const r = (await (await call(`${BASE}/redemptions?${q}${after && `&after=${encodeURIComponent(after)}`}`)).json()) as { data?: Record<string, unknown>[]; pagination?: { cursor?: string } };
    const rows = r.data ?? [];
    out.push(...rows.map(toRedemption).filter((x) => x !== null));
    after = r.pagination?.cursor ?? "";
    if (rows.length < PAGE || !after) return out;
  }
}

// ---------- Recréer une ancienne récompense dans K-OS ----------
// Les réglages de l'ancienne sont gardés sur l'appareil (rien de secret) le temps que
// le streamer la supprime sur Twitch : le titre doit être libre pour la copie.

const RECREATE = "kos.rewards.recreate";

export type Pending = Record<string, RewardForm>;

export function pendingCopies(): Pending {
  try {
    const v = JSON.parse(localStorage.getItem(RECREATE) || "{}");
    return v && typeof v === "object" ? (v as Pending) : {};
  } catch {
    return {};
  }
}

export function setPendingCopy(oldId: string, f: RewardForm | null) {
  const p = pendingCopies();
  if (f) p[oldId] = f;
  else delete p[oldId];
  localStorage.setItem(RECREATE, JSON.stringify(p));
}
