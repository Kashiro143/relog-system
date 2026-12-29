// EventSub (WebSocket) : lecture pure des messages de Twitch, testée par eventsubModel.test.ts.

export const REDEMPTION_TYPE = "channel.channel_points_custom_reward_redemption.add";

/** Une demande de récompense de points de chaîne, avec ou sans texte. */
export interface Redemption {
  /** Identifiant de la demande (sert au remboursement). */
  id: string;
  rewardId: string;
  rewardTitle: string;
  cost: number;
  userId: string;
  login: string;
  /** Nom d'affichage. */
  user: string;
  /** Texte écrit par le viewer ("" si la récompense n'en demande pas). */
  input: string;
  /** Date de la demande (ms). */
  at: number;
}

export type EventSubMessage =
  | { type: "welcome"; sessionId: string; keepalive: number }
  | { type: "keepalive" }
  | { type: "notification"; messageId: string; redemption: Redemption | null; toute: Redemption | null }
  | { type: "reconnect"; url: string }
  | { type: "revocation"; status: string }
  | { type: "unknown" };

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Événement Twitch → demande, ou null si elle n'est plus en attente (file sautée) ou incomplète. */
export function toRedemption(e: Record<string, unknown>): Redemption | null {
  return lire(e, ["unfulfilled"]);
}

/** Pour l'affichage seulement : aussi les récompenses validées d'office. */
export function toAnyRedemption(e: Record<string, unknown>): Redemption | null {
  return lire(e, ["unfulfilled", "fulfilled"]);
}

function lire(e: Record<string, unknown>, statuts: string[]): Redemption | null {
  const reward = e.reward as Record<string, unknown> | undefined;
  if (!reward || !statuts.includes(str(e.status).toLowerCase()) || !str(e.id) || !str(reward.id)) return null;
  const login = str(e.user_login);
  const at = Date.parse(str(e.redeemed_at));
  return {
    id: str(e.id),
    rewardId: str(reward.id),
    rewardTitle: str(reward.title),
    cost: typeof reward.cost === "number" ? reward.cost : 0,
    userId: str(e.user_id),
    login,
    user: str(e.user_name) || login,
    input: str(e.user_input),
    at: Number.isFinite(at) ? at : Date.now(),
  };
}

export function parseMessage(raw: string): EventSubMessage {
  let m: { metadata?: Record<string, unknown>; payload?: Record<string, any> };
  try {
    m = JSON.parse(raw);
  } catch {
    return { type: "unknown" };
  }
  const p = m?.payload ?? {};
  switch (m?.metadata?.message_type) {
    case "session_welcome":
      return { type: "welcome", sessionId: str(p.session?.id), keepalive: Number(p.session?.keepalive_timeout_seconds) || 10 };
    case "session_keepalive":
      return { type: "keepalive" };
    case "session_reconnect":
      return { type: "reconnect", url: str(p.session?.reconnect_url) };
    case "revocation":
      return { type: "revocation", status: str(p.subscription?.status) };
    case "notification": {
      const achat = p.subscription?.type === REDEMPTION_TYPE ? p.event : null;
      return {
        type: "notification",
        messageId: str(m.metadata?.message_id),
        redemption: achat ? toRedemption(achat) : null,
        toute: achat ? toAnyRedemption(achat) : null,
      };
    }
    default:
      return { type: "unknown" };
  }
}

/** Mémo borné : rend true si l'id a déjà été vu (Twitch envoie « au moins une fois »). */
export function makeSeen(max = 500): (id: string) => boolean {
  const ids = new Set<string>();
  return (id) => {
    if (ids.has(id)) return true;
    ids.add(id);
    if (ids.size > max) ids.delete(ids.values().next().value!);
    return false;
  };
}

export function subscriptionBody(broadcasterId: string, sessionId: string) {
  return {
    type: REDEMPTION_TYPE,
    version: "1",
    condition: { broadcaster_user_id: broadcasterId },
    transport: { method: "websocket", session_id: sessionId },
  };
}
