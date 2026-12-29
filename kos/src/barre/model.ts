// Barre K-OS : la barre des tâches du stream (programme + notifications).
// Logique pure, sans Firebase ni DOM (testée par model.test.ts).

import type { ChatEvent, ChatMessage } from "../twitch/chat";
import { isCid } from "../atelier/model.ts";
import { normalizeEpreuve, type Epreuve } from "./epreuve.ts";
import { normalizeFaults, type Fault } from "./faults.ts";
import { normalizeIntrusion, type Intrusion } from "./intrusion.ts";
import { DEFAULT_SON, normalizeSon, type Son } from "./sonModel.ts";
import { normalizeEffets, type Effets } from "./variants.ts";

export type NotifKind = "sub" | "gift" | "bits" | "lurk" | "raid" | "bug";

export interface Notif {
  kind: NotifKind;
  /** Titre affiché à l'écran, façon message système (jamais un mot de Twitch). */
  title: string;
  who: string;
  /** Détail affiché après le pseudo. */
  text: string;
  color: string;
  /** true : la notification « s'ouvre » en pop-up sur l'écran. */
  popup: boolean;
  /** 1 = normal, 2 = plus marqué, 3 = gros moment (coin qui pulse, plus de fenêtres). */
  level: 1 | 2 | 3;
  count?: number;
  /** Bug annoncé : donne le son. */
  bug?: BugId;
}

export interface ProgramItem {
  id: string;
  name: string;
}

export type BugId = "fakead" | "popups" | "crash" | "projectile" | "ecranbleu" | "scan" | "captcha" | "intrusion" | "maj" | "surcharge" | "corruption";

export interface BarreEvent {
  seq: number;
  /** hack : bug lancé par le pirate, sans notification ; info : message système. */
  kind: "bug" | "test" | "hack" | "info";
  /** bug, hack : id du bug ; test : type de notification ; info : « injoignable », « occupee » ou « bouclier ». */
  text: string;
  user?: string;
  at: number;
  /** Fin tirée au sort par le dock (0 à 9). */
  variant?: number;
  /** Fausse pub : création de viewer à jouer à la place d'une pub maison. */
  creation?: string;
  /** Fusible grillé au lancement : ce bug compte double. */
  double?: true;
}

export interface BarreState {
  current: { name: string; from: "twitch" | "dock" };
  next: ProgramItem[];
  intensity: "normal" | "reduced";
  /** Récompense Twitch créée pour chaque bug. */
  rewards: Partial<Record<BugId, string>>;
  event?: BarreEvent;
  /** Pannes à réparer depuis K-OS Défense. */
  faults: Fault[];
  /** Dernier signal de K-OS Défense (0 = jamais). */
  defenseSeen: number;
  intrusion?: Intrusion;
  /** Surcharge ou corruption en cours. */
  epreuve?: Epreuve;
  /** Effets qui durent après leur bug. */
  effets: Effets;
  son: Son;
}

export type Program = Pick<BarreState, "current" | "next">;

export const MAX_NEXT = 20;
export const MAX_NAME = 40;
export const MAX_QUEUE = 20;
export const EVENT_FRESH_MS = 15000;
export const BITS_COOLDOWN_MS = 30000;

export const NOTIF_COLORS: Record<NotifKind, string> = {
  sub: "#ff5fa2",
  gift: "#ff5fa2",
  bits: "#a46bff",
  lurk: "#9fd8ff",
  raid: "#ff9a3c",
  bug: "#ff4757",
};

/** Titres par défaut, façon système. Dans l'histoire, Kashiro est le virus et les viewers sont les programmes du système. */
export const NOTIF_LABELS: Record<NotifKind, string> = { sub: "INSTALLATION", gift: "PAQUET REÇU", bits: "TRANSFERT", lurk: "VEILLE", raid: "CONNEXION ENTRANTE", bug: "ERREUR CRITIQUE" };

export const BUGS: { id: BugId; title: string; prompt: string; cost: number }[] = [
  { id: "fakead", title: "Fausse pub", prompt: "Le K-OS affiche une fausse pub impossible à fermer.", cost: 500 },
  { id: "popups", title: "Pluie de pop-ups", prompt: "Des fenêtres d'erreur s'ouvrent partout sur l'écran.", cost: 1000 },
  { id: "crash", title: "Barre qui plante", prompt: "La barre des tâches du K-OS plante et redémarre.", cost: 750 },
  { id: "projectile", title: "Projectile raté", prompt: "Une roquette traverse l'écran et rate Kashiro de peu.", cost: 300 },
  { id: "ecranbleu", title: "Écran bleu du K-OS", prompt: "Le K-OS plante en grand pendant quelques secondes.", cost: 750 },
  { id: "scan", title: "Scan antivirus", prompt: "Le K-OS lance une analyse et trouve le coupable.", cost: 500 },
  { id: "captcha", title: "Captcha", prompt: "Kashiro doit prouver ne pas être un virus.", cost: 1000 },
  { id: "intrusion", title: "Intrusion", prompt: "Pendant 90 s, lance tous les bugs depuis le chat : !pub !popups !plantage !projectile !ecranbleu !scan !captcha !maj", cost: 5000 },
  { id: "maj", title: "Mise à jour forcée", prompt: "Le K-OS installe une mise à jour que personne n'a demandée.", cost: 750 },
  { id: "surcharge", title: "Surcharge", prompt: "Tu envoies trop d'énergie au K-OS. Si Kashiro ne déleste pas à temps, les bugs comptent double.", cost: 1000 },
  { id: "corruption", title: "Corruption", prompt: "La corruption entre par les bords. Kashiro doit recharger le power pour la chasser.", cost: 1500 },
];

export const isBug = (v: unknown): v is BugId => BUGS.some((b) => b.id === v);

export const DEFAULT_BARRE: BarreState = { current: { name: "", from: "dock" }, next: [], intensity: "normal", rewards: {}, faults: [], defenseSeen: 0, effets: { stop: 0 }, son: DEFAULT_SON };

export const cleanName = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export function sameName(a: string, b: string): boolean {
  return fold(a) === fold(b);
}

/** Lecture tolérante de relog/barre/{membre}. `next` est un objet { n00: {name}, … } trié par clé. */
export function normalizeBarre(raw: unknown): BarreState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const cur = r.current ?? {};
  const nextRaw = r.next && typeof r.next === "object" ? r.next : {};
  const entries: [string, any][] = Array.isArray(nextRaw) ? nextRaw.map((v, i) => [String(i), v]) : Object.entries(nextRaw).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const next = entries
    .filter(([, v]) => v && typeof v.name === "string" && cleanName(v.name))
    .slice(0, MAX_NEXT)
    .map(([id, v]) => ({ id: typeof v.id === "string" ? v.id : id, name: cleanName(v.name) }));
  const rewards: BarreState["rewards"] = {};
  for (const b of BUGS) if (typeof r.rewards?.[b.id] === "string") rewards[b.id] = r.rewards[b.id];
  const ev = r.event;
  const out: BarreState = {
    current: { name: typeof cur.name === "string" ? cleanName(cur.name) : "", from: cur.from === "twitch" ? "twitch" : "dock" },
    next,
    intensity: r.intensity === "reduced" ? "reduced" : "normal",
    rewards,
    faults: normalizeFaults(r.faults),
    defenseSeen: typeof r.defense?.seen === "number" ? r.defense.seen : 0,
    effets: normalizeEffets(r.effets),
    son: normalizeSon(r.son),
  };
  if (ev && typeof ev.seq === "number" && ["bug", "test", "hack", "info"].includes(ev.kind) && typeof ev.text === "string")
    out.event = { seq: ev.seq, kind: ev.kind, text: ev.text, user: typeof ev.user === "string" ? ev.user : undefined, at: Number(ev.at) || 0, variant: Number.isInteger(ev.variant) && ev.variant >= 0 && ev.variant <= 9 ? ev.variant : 0, ...(isCid(ev.creation) ? { creation: ev.creation } : {}), ...(ev.double === true ? { double: true as const } : {}) };
  const intrusion = normalizeIntrusion(r.intrusion);
  if (intrusion) out.intrusion = intrusion;
  const epreuve = normalizeEpreuve(r.epreuve);
  if (epreuve) out.epreuve = epreuve;
  return out;
}

export type Command = { op: "add"; name: string } | { op: "skip" } | { op: "remove"; name: string } | { op: "set"; name: string };

export function parseCommand(text: string): Command | null {
  const m = /^!(ensuite|passer|retirer|jeu)\b\s*(.*)$/i.exec(text.trim());
  if (!m) return null;
  const op = m[1].toLowerCase();
  if (op === "passer") return { op: "skip" };
  // Le nom entier sert à chercher le jeu sur Twitch ; la barre le coupe ensuite.
  if (op === "jeu") return m[2].trim() ? { op: "set", name: m[2].replace(/\s+/g, " ").trim().slice(0, 100) } : null;
  const name = cleanName(m[2]);
  if (!name) return null;
  return op === "ensuite" ? { op: "add", name } : { op: "remove", name };
}

/** Met un jeu en cours. S'il était prévu ensuite, il quitte la suite et garde le nom qu'on lui avait donné. */
export function setCurrent(s: Program, name: string, from: "twitch" | "dock"): Program {
  const nom = cleanName(name);
  const prevu = s.next.find((i) => sameName(i.name, nom));
  return { current: { name: prevu?.name ?? nom, from }, next: s.next.filter((i) => i !== prevu) };
}

export function applyCommand(s: Program, c: Command, newId: () => string): Program {
  if (c.op === "add") {
    if (s.next.length >= MAX_NEXT || s.next.some((i) => sameName(i.name, c.name))) return s;
    return { current: s.current, next: [...s.next, { id: newId(), name: cleanName(c.name) }] };
  }
  if (c.op === "skip") {
    if (!s.next.length) return s;
    return { current: { name: s.next[0].name, from: "dock" }, next: s.next.slice(1) };
  }
  if (c.op === "set") return setCurrent(s, c.name, "dock");
  return { current: s.current, next: s.next.filter((i) => !sameName(i.name, c.name)) };
}

/**
 * La catégorie Twitch a été relue. On ne réagit qu'à un changement réel par
 * rapport au relevé précédent : un !passer ou une modif du dock tient jusqu'au
 * prochain changement de jeu. null = rien à écrire.
 */
export function categoryChange(s: Program, prevCategory: string | null, category: string): Program | null {
  const cat = cleanName(category);
  if (!cat) return null;
  if (prevCategory !== null && sameName(cleanName(prevCategory), cat)) return null;
  // Premier relevé (dock qui démarre) : on ne connaît pas la catégorie d'avant, on ne touche
  // à rien sauf si la barre est vide. Sinon un !passer serait annulé à chaque rechargement.
  if (prevCategory === null && s.current.name) return null;
  return setCurrent(s, cat, "twitch");
}

// ---------- Notifications ----------
// Dans l'histoire, Kashiro est le virus et les viewers sont les programmes du
// système : chaque notification ressemble à un message d'ordinateur, jamais à Twitch.
// {u} pseudo, {r} destinataire, {n} nombre, {s} pluriel (« s » si n > 1).

export interface Phrase {
  title: string;
  who: string;
  text: string;
}
const P = (title: string, who: string, text: string): Phrase => ({ title, who, text });

export const PHRASES = {
  sub: [
    P("INSTALLATION", "{u}.exe", "installé"),
    P("NOUVEAU PROGRAMME", "{u}.exe", "ajouté au démarrage"),
    P("PILOTE DÉTECTÉ", "{u}.sys", "prêt à l'emploi"),
    P("ANTIVIRUS", "{u}", "rejoint la défense du système"),
    P("PARE-FEU", "{u}.exe", "autorisé sur le réseau"),
  ],
  subPrime: [
    P("LICENCE OFFERTE", "{u}.exe", "activé sans frais"),
    P("VERSION D'ESSAI", "{u}.exe", "installé gratuitement"),
    P("PROGRAMME GRATUIT", "{u}.exe", "ajouté à la bibliothèque"),
  ],
  subTier2: [
    P("ÉDITION PRO", "{u}.exe", "version Pro installée"),
    P("MODULE AVANCÉ", "{u}.dll", "chargé en mémoire"),
    P("COMPOSANT PREMIUM", "{u}.sys", "performances améliorées"),
  ],
  subTier3: [
    P("ÉDITION ULTIME", "{u}.exe", "version Ultime installée"),
    P("ACCÈS ADMINISTRATEUR", "{u}", "droits complets accordés"),
    P("NOYAU RENFORCÉ", "{u}.sys", "intégré au cœur du système"),
  ],
  resub: [
    P("MISE À JOUR", "{u}.exe", "version {n}"),
    P("CORRECTIF", "{u}.exe", "patch {n}.0 appliqué"),
    P("REDÉMARRAGE", "{u}.exe", "toujours là après {n} mois"),
    P("SAUVEGARDE", "{u}", "{n} mois de données conservées"),
  ],
  resubMilestone: [
    P("MISE À JOUR MAJEURE", "{u}.exe", "version {n}.0 stable"),
    P("ANNIVERSAIRE SYSTÈME", "{u}.exe", "{n} mois sans plantage"),
    P("CERTIFICAT RENOUVELÉ", "{u}", "fidèle depuis {n} mois"),
  ],
  giftOne: [
    P("PAQUET REÇU", "{u}", "installe {r}.exe"),
    P("PARTAGE RÉSEAU", "{u}", "envoie {r}.exe sur le réseau"),
    P("COPIE TERMINÉE", "{u}", "a dupliqué {r}.exe"),
    P("DON DE LICENCE", "{u}", "offre une licence à {r}"),
  ],
  giftFew: [
    P("PAQUET REÇU", "{u}", "installe {n} copie{s}"),
    P("INSTALLATION GROUPÉE", "{u}", "déploie {n} programme{s}"),
    P("TÉLÉCHARGEMENT", "{u}", "{n} fichier{s} reçu{s}"),
  ],
  giftMany: [
    P("DÉPLOIEMENT", "{u}", "{n} machines équipées"),
    P("MISE À JOUR RÉSEAU", "{u}", "{n} postes installés d'un coup"),
    P("DISTRIBUTION", "{u}", "{n} licences envoyées"),
  ],
  giftHuge: [
    P("DÉPLOIEMENT MASSIF", "{u}", "{n} licences distribuées"),
    P("SURCHARGE RÉSEAU", "{u}", "{n} programmes installés en même temps"),
    P("INSTALLATION GÉNÉRALE", "{u}", "équipe {n} machines d'un coup"),
  ],
  bitsSmall: [
    P("TRANSFERT", "{u}", "envoie {n} Ko"),
    P("PAQUET DE DONNÉES", "{u}", "{n} Ko reçus"),
    P("SYNCHRO", "{u}", "{n} Ko synchronisés"),
  ],
  bitsMid: [
    P("TÉLÉVERSEMENT", "{u}", "{n} Ko en route"),
    P("CACHE REMPLI", "{u}", "{n} Ko stockés"),
    P("FLUX ENTRANT", "{u}", "transfère {n} Ko"),
  ],
  bitsBig: [
    P("TRANSFERT MASSIF", "{u}", "{n} Ko d'un coup"),
    P("DISQUE SATURÉ", "{u}", "{n} Ko écrits en une fois"),
    P("BANDE PASSANTE MAX", "{u}", "pousse {n} Ko dans le système"),
  ],
  lurk: [
    P("VEILLE", "{u}.exe", "tourne en arrière-plan"),
    P("MISE EN VEILLE", "{u}.exe", "écran éteint, processus actif"),
    P("TÂCHE DE FOND", "{u}.exe", "réduit dans la barre"),
    P("ÉCONOMIE D'ÉNERGIE", "{u}.exe", "passe en mode silencieux"),
  ],
  raid: [
    P("CONNEXION ENTRANTE", "{u}", "{n} utilisateur{s} connecté{s}"),
    P("NOUVEAU RÉSEAU", "{u}", "relie {n} machine{s} au système"),
    P("ACCÈS DISTANT", "{u}", "arrive avec {n} utilisateur{s}"),
  ],
  raidHuge: [
    P("AFFLUX MASSIF", "{u}", "{n} connexions simultanées"),
    P("RÉSEAU SATURÉ", "{u}", "{n} utilisateurs débarquent"),
    P("SERVEUR SURCHARGÉ", "{u}", "ouvre {n} sessions d'un coup"),
  ],
  fakead: [
    P("OFFRE SPÉCIALE", "{u}", "vous a envoyé un cadeau"),
    P("FÉLICITATIONS", "{u}", "vous a désigné gagnant"),
    P("MESSAGE PROMOTIONNEL", "{u}", "partage une offre exclusive"),
  ],
  popups: [
    P("MISE À JOUR", "{u}", "installe 14 fichiers…"),
    P("NETTOYAGE DISQUE", "{u}", "lance une analyse rapide"),
    P("OPTIMISATION", "{u}", "accélère votre système"),
  ],
  crash: [
    P("AVERTISSEMENT", "{u}.exe", "ne répond pas"),
    P("PROCESSUS BLOQUÉ", "{u}.exe", "attend une réponse"),
    P("MÉMOIRE FAIBLE", "{u}.exe", "consomme trop de ressources"),
  ],
  projectile: [
    P("OBJET NON IDENTIFIÉ", "{u}.exe", "a lancé quelque chose"),
    P("ALERTE PROXIMITÉ", "{u}", "verrouille une cible"),
    P("ERREUR DE VISÉE", "{u}.exe", "calcule une trajectoire…"),
  ],
  ecranbleu: [
    P("ERREUR FATALE", "{u}.exe", "a touché au noyau"),
    P("VIOLATION D'ACCÈS", "{u}.sys", "écrit là où il ne faut pas"),
    P("ARRÊT D'URGENCE", "{u}.exe", "a tiré sur la prise"),
  ],
  scan: [
    P("ANALYSE PLANIFIÉE", "{u}", "lance l'antivirus"),
    P("MENACE POSSIBLE", "{u}", "demande une vérification"),
    P("SÉCURITÉ", "{u}.exe", "examine le système"),
  ],
  captcha: [
    P("VÉRIFICATION REQUISE", "{u}", "doute de votre humanité"),
    P("CONTRÔLE D'IDENTITÉ", "{u}.exe", "demande une preuve"),
    P("ACCÈS SUSPENDU", "{u}", "a verrouillé la session"),
  ],
  intrusion: [
    P("INTRUSION DÉTECTÉE", "{u}.exe", "a franchi le pare-feu"),
    P("BRÈCHE OUVERTE", "{u}.exe", "entre dans le système"),
    P("PRISE DE CONTRÔLE", "{u}.exe", "demande les clés du noyau"),
  ],
  maj: [
    P("MISE À JOUR", "{u}", "n'a pas demandé ton avis"),
    P("CORRECTIF URGENT", "{u}.exe", "corrige ce qui marchait"),
    P("VERSION 2.0", "{u}", "installe sans prévenir"),
  ],
  surcharge: [
    P("SURTENSION", "{u}.exe", "envoie beaucoup trop d'énergie"),
    P("TENSION ANORMALE", "{u}", "a branché une centrale"),
    P("FUSIBLE EN DANGER", "{u}.sys", "pousse tout à fond"),
  ],
  corruption: [
    P("DONNÉES CORROMPUES", "{u}.exe", "a touché le bras"),
    P("CONTAMINATION", "{u}", "laisse entrer quelque chose"),
    P("INTÉGRITÉ PERDUE", "{u}.dll", "ronge les bords du système"),
  ],
  bouclier: [P("ACCÈS BLOQUÉ", "{u}.exe", "bloqué, crédits rendus")],
  injoignable: [P("CIBLE INJOIGNABLE", "{u}.exe", "crédits rendus")],
  occupee: [P("CIBLE OCCUPÉE", "{u}.exe", "crédits rendus")],
} satisfies Record<string, Phrase[]>;
export type PhraseKey = keyof typeof PHRASES;

/** Tire un texte au hasard dans une liste, jamais le même deux fois de suite. */
export class Phrases {
  private last = new Map<string, number>();
  private rng: () => number;
  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }
  pick(key: PhraseKey): Phrase {
    const list = PHRASES[key];
    let i = Math.min(list.length - 1, Math.floor(this.rng() * list.length));
    if (list.length > 1 && i === this.last.get(key)) i = (i + 1) % list.length;
    this.last.set(key, i);
    return list[i];
  }
}
export const phrases = new Phrases();

const fill = (t: string, u: string, n = 0, r = "") => t.replaceAll("{u}", u).replaceAll("{r}", r).replaceAll("{n}", n.toLocaleString("fr-FR")).replaceAll("{s}", n > 1 ? "s" : "");

function mk(kind: NotifKind, key: PhraseKey, p: Phrases, o: { user: string; n?: number; r?: string; level?: 1 | 2 | 3; popup: boolean; count?: number }): Notif {
  const ph = p.pick(key);
  return {
    kind,
    title: ph.title,
    who: fill(ph.who, o.user, o.n, o.r),
    text: fill(ph.text, o.user, o.n, o.r),
    color: NOTIF_COLORS[kind],
    popup: o.popup,
    level: o.level ?? 1,
    ...(o.count !== undefined ? { count: o.count } : {}),
  };
}

const tierLevel = (tier: string): 1 | 2 | 3 => (tier === "3000" ? 3 : tier === "2000" ? 2 : 1);

export function notifFromEvent(e: ChatEvent, p: Phrases = phrases): Notif {
  if (e.kind === "sub") {
    const lv = tierLevel(e.tier);
    if (e.months >= 6 && e.months % 6 === 0) return mk("sub", "resubMilestone", p, { user: e.user, n: e.months, level: 3, popup: false, count: e.months });
    if (e.months > 1) return mk("sub", "resub", p, { user: e.user, n: e.months, level: lv, popup: false, count: e.months });
    const key: PhraseKey = e.tier === "Prime" ? "subPrime" : lv === 3 ? "subTier3" : lv === 2 ? "subTier2" : "sub";
    return mk("sub", key, p, { user: e.user, level: lv, popup: false, count: 1 });
  }
  if (e.kind === "gift") {
    if (e.recipient) return mk("gift", "giftOne", p, { user: e.user, r: e.recipient, popup: false, count: 1 });
    const n = e.count;
    if (n >= 50) return mk("gift", "giftHuge", p, { user: e.user, n, level: 3, popup: true, count: n });
    if (n >= 10) return mk("gift", "giftMany", p, { user: e.user, n, level: 2, popup: false, count: n });
    return mk("gift", "giftFew", p, { user: e.user, n, popup: false, count: n });
  }
  const v = e.viewers;
  return mk("raid", v >= 100 ? "raidHuge" : "raid", p, { user: e.user, n: v, level: v >= 100 ? 3 : v >= 10 ? 2 : 1, popup: true, count: v });
}

export function notifFromMessage(m: ChatMessage, p: Phrases = phrases): Notif | null {
  if (!m.bits || m.bits <= 0) return null;
  const n = m.bits;
  if (n >= 1000) return mk("bits", "bitsBig", p, { user: m.user, n, level: 3, popup: true, count: n });
  if (n >= 100) return mk("bits", "bitsMid", p, { user: m.user, n, level: 2, popup: false, count: n });
  return mk("bits", "bitsSmall", p, { user: m.user, n, popup: false, count: n });
}

export const lurkNotif = (user: string, p: Phrases = phrases) => mk("lurk", "lurk", p, { user, popup: true });

export function bugNotif(bug: BugId, user: string, p: Phrases = phrases): Notif {
  return { ...mk("bug", bug, p, { user, level: 2, popup: true }), bug };
}

/** Résultat d'un bug, affiché dans le coin à la place de son annonce. */
export const resultNotif = (title: string, text: string, tone: "ok" | "bad"): Notif => ({ kind: "bug", title, who: "", text, color: tone === "bad" ? "#ff3347" : "#00d4ff", popup: false, level: 2 });

export type InfoId = "injoignable" | "occupee" | "bouclier";
/** Message système : un bug n'a pas pu partir. */
export function infoNotif(text: InfoId, user: string, p: Phrases = phrases): Notif {
  return mk("bug", text, p, { user, level: 1, popup: true });
}
export const isInfo = (v: unknown): v is InfoId => v === "injoignable" || v === "occupee" || v === "bouclier";

/** Notification de démonstration pour le bouton « Tester » du dock. */
export function testNotif(kind: string): Notif {
  const base = { id: "t", user: "Agent_Test", login: "agent_test", userId: "0", text: "", broadcaster: false, moderator: false, vip: false, subscriber: false, firstMessage: false };
  switch (kind) {
    case "gift":
      return notifFromEvent({ kind: "gift", user: "Agent_Test", recipient: "", count: 5 });
    case "giftHuge":
      return notifFromEvent({ kind: "gift", user: "Agent_Test", recipient: "", count: 50 });
    case "bits":
      return notifFromMessage({ ...base, bits: 500 })!;
    case "bitsBig":
      return notifFromMessage({ ...base, bits: 5000 })!;
    case "lurk":
      return lurkNotif("Agent_Test");
    case "raid":
      return notifFromEvent({ kind: "raid", user: "Agent_Test", viewers: 42 });
    case "raidHuge":
      return notifFromEvent({ kind: "raid", user: "Agent_Test", viewers: 150 });
    case "subMilestone":
      return notifFromEvent({ kind: "sub", user: "Agent_Test", months: 12, tier: "1000", text: "" });
    default:
      return notifFromEvent({ kind: "sub", user: "Agent_Test", months: 3, tier: "1000", text: "" });
  }
}

export const TEST_KINDS: { id: string; label: string }[] = [
  { id: "sub", label: "Sub" },
  { id: "subMilestone", label: "Sub 12 mois" },
  { id: "gift", label: "5 subs offerts" },
  { id: "giftHuge", label: "50 subs offerts" },
  { id: "bits", label: "500 bits" },
  { id: "bitsBig", label: "5 000 bits" },
  { id: "lurk", label: "!lurk" },
  { id: "raid", label: "Raid 42" },
  { id: "raidHuge", label: "Raid 150" },
];

export class NotifQueue {
  private items: Notif[] = [];
  push(n: Notif) {
    this.items.push(n);
    // File pleine : on jette d'abord la plus vieille notification « légère », jamais un raid ou un bug avant elles.
    while (this.items.length > MAX_QUEUE) {
      const i = this.items.findIndex((x) => x.kind !== "raid" && x.kind !== "bug");
      this.items.splice(i < 0 ? 0 : i, 1);
    }
  }
  shift(): Notif | undefined {
    return this.items.shift();
  }
  get size() {
    return this.items.length;
  }
}

/**
 * Twitch annonce une rafale de subs offerts une fois (« Bob offre 50 subs »), puis
 * envoie un événement par personne. On garde l'annonce et on avale les N suivants.
 */
export class GiftBombFilter {
  private pending = new Map<string, number>();
  keep(e: ChatEvent): boolean {
    if (e.kind !== "gift") return true;
    const who = e.user.toLowerCase();
    if (!e.recipient) {
      this.pending.set(who, (this.pending.get(who) ?? 0) + e.count);
      return true;
    }
    const left = this.pending.get(who) ?? 0;
    if (left <= 0) return true;
    if (left === 1) this.pending.delete(who);
    else this.pending.set(who, left - 1);
    return false;
  }
}

export class LurkTracker {
  private seen = new Set<string>();
  /** true la première fois qu'on voit ce viewer passer en veille. */
  first(login: string): boolean {
    if (this.seen.has(login)) return false;
    this.seen.add(login);
    return true;
  }
}

export class BitsLimiter {
  private last = new Map<string, number>();
  allow(login: string, now: number): boolean {
    const t = this.last.get(login);
    if (t !== undefined && now - t < BITS_COOLDOWN_MS) return false;
    this.last.set(login, now);
    return true;
  }
}

export const isFresh = (at: number, now: number) => now - at <= EVENT_FRESH_MS;
