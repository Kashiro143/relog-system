import type { Profile, ProfileKind } from "./model.ts";

// Messages du Starting soon : étiquettes « [INFO] » par ligne, mots magiques
// ({jeu}, {ensuite}, {invité}, {heure}), idées prêtes et profils tout faits. Pur (messages.test.ts).

export const TAGS = ["SYSTEM", "INFO", "LOG", "STATUS", "READY", "SCAN", "ALERTE", "ERREUR", "IDLE", "CHARGEMENT", "ENSUITE", "INVITÉ"] as const;
/** Étiquettes déjà présentes dans d'anciens messages : reconnues, mais pas proposées. */
const ANCIENS = ["SYS", "SCANNING", "WARN", "WARNING", "ERROR", "BOOT", "OK"];
const CONNUES = new Set<string>([...TAGS, ...ANCIENS]);

export interface Ligne { tag: string; texte: string }

export function decouper(text: string): Ligne[] {
  return text.split("\n").map((l) => {
    const m = /^\[([^\]\s]{1,16})\]\s?(.*)$/.exec(l);
    const tag = m?.[1].toUpperCase() ?? "";
    return m && CONNUES.has(tag) ? { tag, texte: m[2] } : { tag: "", texte: l };
  });
}

export const assembler = (lignes: Ligne[]) => lignes.map((l) => (l.tag ? `[${l.tag}] ${l.texte}` : l.texte)).join("\n");

export const MOTS = ["{jeu}", "{ensuite}", "{invité}", "{heure}"];
export interface Vars { jeu: string; ensuite: string; invite: string; heure: string }

const plier = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Remplace les mots magiques ; une ligne dont un mot est vide disparaît. */
export function remplir(text: string, v: Vars): string {
  const table: Record<string, string> = { jeu: v.jeu, ensuite: v.ensuite, invite: v.invite, heure: v.heure };
  const out: string[] = [];
  for (const ligne of text.split("\n")) {
    let vide = false;
    const r = ligne.replace(/\{([^{}\s]{1,12})\}/g, (tout, mot: string) => {
      const k = plier(mot);
      if (!(k in table)) return tout;
      if (!table[k]) vide = true;
      return table[k];
    });
    if (!vide) out.push(r);
  }
  return out.join("\n");
}

/** L'heure du live (hh:mm, heure locale), ou rien si elle n'est pas réglée. */
export function heureDe(startAt: number | null): string {
  if (startAt === null) return "";
  const d = new Date(startAt);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function deplacer<T>(l: T[], de: number, vers: number): T[] {
  if (de < 0 || de >= l.length || vers < 0 || vers >= l.length) return [...l];
  const c = [...l];
  const [x] = c.splice(de, 1);
  c.splice(vers, 0, x);
  return c;
}

export interface Idee { nom: string; texte: string; raid?: boolean }

export const IDEES: Idee[] = [
  { nom: "Arrivée", texte: "[SYSTEM] Nouveau signal détecté.\n[INFO] Installe-toi, le live démarre bientôt." },
  { nom: "Programme", texte: "[CHARGEMENT] {jeu}\n[ENSUITE] {ensuite}" },
  { nom: "Heure", texte: "[INFO] Démarrage prévu à {heure}." },
  { nom: "Invité", texte: "[INVITÉ] {invité} se connecte au système..." },
  { nom: "Chat", texte: "[INFO] Écris dans le chat pour te connecter au système." },
  { nom: "Pause", texte: "[IDLE] Kashiro_Virus en veille.\n[STATUS] Retour imminent." },
  { nom: "Lore K-OS", texte: "[ALERTE] Le K-OS est instable.\n[LOG] Kashiro est le virus. Vous êtes les bugs." },
  { nom: "Raid", texte: "[ALERTE] Raid détecté !\n[READY] Bienvenue à tous les nouveaux.", raid: true },
];

/** `label` : le nom du bouton, quand il diffère du nom du jeu. */
export interface ProfilModele { name: string; label?: string; kind: Exclude<ProfileKind, "general">; messages: string[] }

export const PROFILS_PRETS: ProfilModele[] = [
  {
    name: "Garry's Mod",
    label: "RP (Garry's Mod)",
    kind: "jeu",
    messages: [
      "[SYSTEM] Chargement de l'identité RP...\n[STATUS] Kashiro_Virus prend un autre visage.",
      "[LOG] Mémoire du personnage restaurée à 87 %.\n[ALERTE] Les 13 % restants sont des mensonges.",
      "[INFO] Ce soir : RP. Ce qui se passe en ville reste en ville.",
      "[SCAN] Recherche de témoins...\n[STATUS] {invité} repéré dans les parages.",
      "[ERREUR] Conscience morale introuvable.\n[READY] Parfait pour le RP.",
      "[INFO] Pas de méta, pas de spoil : on vit l'histoire en direct.",
      "[ERREUR] Modèle introuvable : un ERROR géant traverse la ville.\n[STATUS] Comportement normal sur Garry's Mod.",
    ],
  },
  {
    name: "League of Legends",
    kind: "jeu",
    messages: [
      "[CHARGEMENT] Faille de l'invocateur...\n[STATUS] Ping : instable. Moral : aussi.",
      "[SCAN] Analyse du jungler adverse...\n[ALERTE] Il est déjà derrière toi.",
      "[INFO] Objectif du jour : grimper. Objectif réel : ne pas tilt.",
      "[LOG] Ward posée. Ward détruite. Ward reposée.\n[STATUS] Vision : 3 %.",
      "[ERREUR] Flash utilisé dans un mur.\n[SYSTEM] Incident classé : normal.",
      "[INFO] Propose un champion dans le chat. Il sera peut-être joué. Peut-être.",
      "[READY] Duo avec {invité} : synchronisation des pings...",
    ],
  },
  {
    name: "Arknights",
    kind: "jeu",
    messages: [
      "[SYSTEM] Connexion à Rhodes Island...\n[STATUS] Docteur Kashiro : réveillé (à peu près).",
      "[SCAN] Originium détecté dans le système...\n[ALERTE] Contamination du K-OS : légère. Pour l'instant.",
      "[INFO] Au programme : stratégie, placement d'opérateurs et beaucoup de réflexion.",
      "[LOG] Sanité restaurée.\n[STATUS] Elle sera dépensée dans 5 minutes.",
      "[ERREUR] Opérateur posé sur la mauvaise case.\n[SYSTEM] On recommence la carte.",
      "[READY] Recrutement terminé. Les tags sont... intéressants.",
    ],
  },
];

export function profilPret(m: ProfilModele, newId: () => string): Profile {
  return { id: newId(), name: m.name, kind: m.kind, on: false, messages: m.messages.map((text) => ({ id: newId(), text, active: true, raid: false })) };
}
