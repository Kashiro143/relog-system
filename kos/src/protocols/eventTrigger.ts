import type { ChatEvent } from "../twitch/chat.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";

// Déclencheur « Abonnement, cadeau ou raid » et récompenses sans texte. Logique pure.

export interface EventRule {
  sub: boolean;
  gift: boolean;
  raid: boolean;
}

/** Une case absente compte comme cochée. */
export function normalizeEventRule(raw: unknown): EventRule {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { sub: r.sub !== false, gift: r.gift !== false, raid: r.raid !== false };
}

/** {message} pour cet événement : texte de l'abonné, nombre d'abonnements offerts, nombre de viewers. null = ne se lance pas. */
export function eventMessage(r: EventRule, e: ChatEvent): string | null {
  if (!r[e.kind]) return null;
  return e.kind === "sub" ? e.text : String(e.kind === "gift" ? e.count : e.viewers);
}

/** Récompense sans texte : invisible dans le chat, elle se lance par la demande en direct. */
export const isTextless = (r: Pick<Redemption, "input">) => !r.input.trim();
