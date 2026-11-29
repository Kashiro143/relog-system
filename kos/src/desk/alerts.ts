import type { ChatEvent, ChatMessage } from "../twitch/chat";

// Alertes « ERREUR SYSTÈME » du Bureau K-OS, tirées du chat anonyme.
// (Les follows ne passent pas par le chat : impossibles sans jeton Twitch.)

export interface DeskAlert {
  /** Code affiché dans la barre de titre de la pop-up. */
  code: string;
  title: string;
  /** Pseudo mis en valeur (échappé à l'affichage). */
  who: string;
  /** Texte autour du pseudo : "{who}" est remplacé. */
  line: string;
  detail?: string;
}

const tierLabel = (tier: string) => (tier === "Prime" ? "Prime" : tier === "2000" ? "Tier 2" : tier === "3000" ? "Tier 3" : "Tier 1");

export function alertFromEvent(e: ChatEvent): DeskAlert {
  if (e.kind === "sub")
    return {
      code: "0x5UB",
      title: "INFECTION",
      who: e.user,
      line: "{who} vient d'être infecté(e)",
      detail: `${e.months > 1 ? `${e.months} mois d'incubation` : "Premier contact"} · ${tierLabel(e.tier)}${e.text ? ` — « ${e.text.slice(0, 90)} »` : ""}`,
    };
  if (e.kind === "gift")
    return e.recipient
      ? { code: "0xG1FT", title: "PROPAGATION", who: e.user, line: "{who} a infecté " + e.recipient, detail: "Sub offert" }
      : { code: "0xG1FT", title: "PROPAGATION", who: e.user, line: "{who} propage le virus", detail: `${e.count} sub${e.count > 1 ? "s" : ""} offert${e.count > 1 ? "s" : ""}` };
  return {
    code: "0xRA1D",
    title: "INTRUSION",
    who: e.user,
    line: "Intrusion détectée : {who}",
    detail: `${e.viewers} agent${e.viewers > 1 ? "s" : ""} entrent dans le système`,
  };
}

/** Alerte portée par un message (bits, premier message), ou null. */
export function alertFromMessage(m: ChatMessage): DeskAlert | null {
  if (m.bits && m.bits > 0)
    return { code: "0xB175", title: "INJECTION", who: m.user, line: "{who} injecte " + m.bits + " bits", detail: m.text.replace(/\b(cheer|[a-z]+)\d+\b/gi, "").trim().slice(0, 90) || undefined };
  if (m.firstMessage) return { code: "0xA6E7", title: "NOUVEL AGENT", who: m.user, line: "Nouvel agent détecté : {who}", detail: m.text.slice(0, 90) };
  return null;
}

/** Fausse alerte pour le bouton « tester une alerte » du dock. */
export function testAlert(kind: string): DeskAlert {
  switch (kind) {
    case "gift":
      return alertFromEvent({ kind: "gift", user: "Agent_Test", recipient: "", count: 5 });
    case "raid":
      return alertFromEvent({ kind: "raid", user: "Agent_Test", viewers: 42 });
    case "bits":
      return { code: "0xB175", title: "INJECTION", who: "Agent_Test", line: "{who} injecte 500 bits", detail: "Ceci est un test" };
    case "first":
      return { code: "0xA6E7", title: "NOUVEL AGENT", who: "Agent_Test", line: "Nouvel agent détecté : {who}", detail: "Ceci est un test" };
    default:
      return alertFromEvent({ kind: "sub", user: "Agent_Test", months: 3, tier: "1000", text: "" });
  }
}

/** Commande « mise en veille » (!lurk, !veille). */
export function isLurkCommand(text: string): boolean {
  return /^!(lurk|veille)\b/i.test(text.trim());
}

/**
 * Garde-fou photosensible : jamais plus de 3 flashs par seconde (seuil WCAG).
 * Chaque changement brusque de luminosité plein écran compte pour un flash.
 */
export class FlashGuard {
  private times: number[] = [];
  private readonly max: number;
  private readonly windowMs: number;
  constructor(max = 3, windowMs = 1000) {
    this.max = max;
    this.windowMs = windowMs;
  }
  /** true si un flash est permis maintenant (et le compte) ; sinon il faut un fondu. */
  take(now = performance.now()): boolean {
    this.times = this.times.filter((t) => now - t < this.windowMs);
    if (this.times.length >= this.max) return false;
    this.times.push(now);
    return true;
  }
}
