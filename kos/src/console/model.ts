// Console agent : modèle pur (sans Firebase), partagé par la page agent,
// le dock du membre et l'overlay. Testé par model.test.ts.
//
// Données sous relog/console/{membre}/ :
//   mission            mission en cours (écrite par le dock, lue par tous)
//   display            { qr, panel, pos } : ce que l'overlay montre
//   secret             { mid, correct?, code? } : réponse du quiz, code à casser (membre seul)
//   results            totaux publiés par le dock (votes, indices du casse-code)
//   board              top 10 publié par le dock (pseudo, n° d'agent, points)
//   pts/{uid}/{mid}    points gagnés par mission (dock)
//   agents/{uid}       { name, num, at } : pseudo choisi (lu par le membre et l'agent seulement)
//   banned/{uid}       agent écarté par le membre
//   nodes/{uid}        heure du dernier « je suis là » (public, anonyme)
//   mood/{uid}         { r, at } : dernière réaction (public, anonyme)
//   answers/{mid}/{uid}  { c, at } : vote ou réponse au quiz (membre et agent seulement)
//   taps/{mid}/{uid}     { n, at } : taps de la jauge collective (public, anonyme)
//   guesses/{mid}/{uid}  { g, h, n, at } : essais du casse-code (membre et agent seulement)
//   feedback/{mid}/{uid} "21,40" : bien placés / mal placés de chaque essai (dock)

export type MissionType = "vote" | "quiz" | "gauge" | "crack";

export interface Mission {
  id: string;
  type: MissionType;
  state: "live" | "closed";
  title: string;
  options?: string[];
  /** Jauge : nombre de taps à atteindre. */
  goal?: number;
  /** Jauge : récompense de groupe affichée quand l'objectif est atteint. */
  reward?: string;
  /** Vote : résultats visibles pendant le vote. */
  live?: boolean;
  startedAt: number;
  endsAt?: number;
  /** Quiz : bonne réponse, publiée à la fin seulement. */
  correct?: number;
  /** Casse-code : code révélé à la fin. */
  code?: string;
  /** Jauge remplie. */
  done?: boolean;
  winner?: { name: string; num: number };
}

export interface Display {
  qr: boolean;
  panel: boolean;
  pos: "tl" | "tr" | "bl" | "br";
}

export const DEFAULT_DISPLAY: Display = { qr: false, panel: true, pos: "tl" };

export interface Clue {
  g: string;
  b: number;
  w: number;
}

export interface Results {
  mid: string;
  total: number;
  counts?: Record<string, number>;
  best?: Clue[];
}

export interface BoardRow {
  name: string;
  num: number;
  pts: number;
}

export interface Agent {
  name: string;
  num: number;
  at: number;
}

export interface Tap {
  n: number;
  at: number;
}

export interface Guess {
  /** Dernier essai. */
  g: string;
  /** Tous les essais, collés (4 symboles chacun). */
  h: string;
  n: number;
  at: number;
}

export interface Answer {
  c: number;
  at: number;
}

// ---------- Limites (identiques aux règles Firebase) ----------

export const LIMITS = {
  title: 120,
  option: 60,
  options: 6,
  reward: 80,
  name: 20,
  goalMin: 5,
  goalMax: 100000,
  /** Taps envoyés par écriture au plus. */
  tapBatch: 8,
  /** Écart minimal entre deux envois de taps (ms). */
  tapEvery: 400,
  /** Écart minimal entre deux essais du casse-code (ms). */
  guessEvery: 3000,
  guessMax: 20,
  moodEvery: 1000,
};

/** Un nœud compte comme connecté s'il a pingé depuis moins de 3 minutes. */
export const NODE_TTL = 3 * 60 * 1000;
/** Les réactions comptent pendant 60 s. */
export const MOOD_TTL = 60 * 1000;
export const HEARTBEAT = 60 * 1000;

export const MOODS = [
  { emoji: "🔥", label: "Chaud" },
  { emoji: "😂", label: "Drôle" },
  { emoji: "😱", label: "Choc" },
  { emoji: "🧠", label: "Malin" },
  { emoji: "💤", label: "Calme" },
];

// ---------- Casse-code ----------

export const CODE_LEN = 4;
export const SYMBOLS = [
  { s: "◆", c: "#00d4ff" },
  { s: "▲", c: "#3dffb0" },
  { s: "●", c: "#ffcc33" },
  { s: "■", c: "#ff5470" },
  { s: "✚", c: "#c58bff" },
  { s: "★", c: "#ffffff" },
];

export function isCode(code: string): boolean {
  return new RegExp(`^[0-${SYMBOLS.length - 1}]{${CODE_LEN}}$`).test(code);
}

export function randomCode(rand: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < CODE_LEN; i++) s += Math.floor(rand() * SYMBOLS.length);
  return s;
}

/** Retour façon Mastermind : b = bien placés, w = bons symboles mal placés. */
export function scoreGuess(code: string, guess: string): { b: number; w: number } {
  let b = 0;
  const restCode = new Map<string, number>();
  const restGuess = new Map<string, number>();
  for (let i = 0; i < code.length; i++) {
    if (code[i] === guess[i]) b++;
    else {
      restCode.set(code[i], (restCode.get(code[i]) ?? 0) + 1);
      restGuess.set(guess[i], (restGuess.get(guess[i]) ?? 0) + 1);
    }
  }
  let w = 0;
  for (const [s, n] of restGuess) w += Math.min(n, restCode.get(s) ?? 0);
  return { b, w };
}

/** Découpe l'historique collé en essais de 4 symboles. */
export function splitHistory(h: string): string[] {
  const out: string[] = [];
  for (let i = 0; i + CODE_LEN <= h.length; i += CODE_LEN) out.push(h.slice(i, i + CODE_LEN));
  return out;
}

/** Retour de chaque essai sous forme "21,40" (b puis w). */
export function feedbackString(code: string, h: string): string {
  return splitHistory(h)
    .map((g) => {
      const { b, w } = scoreGuess(code, g);
      return `${b}${w}`;
    })
    .join(",");
}

export function parseFeedback(f: string | null | undefined): { b: number; w: number }[] {
  if (!f) return [];
  return f.split(",").map((p) => ({ b: Number(p[0]) || 0, w: Number(p[1]) || 0 }));
}

/** Les meilleurs indices (sans doublon) : plus de bien placés, puis de mal placés. */
export function bestClues(clues: Clue[], max = 6): Clue[] {
  const seen = new Set<string>();
  return clues
    .filter((c) => (seen.has(c.g) ? false : (seen.add(c.g), true)))
    .sort((a, b) => b.b - a.b || b.w - a.w)
    .slice(0, max);
}

// ---------- Scores ----------

/** Quiz : 50 points pour une bonne réponse, jusqu'à 50 de plus selon la vitesse. */
export function quizPoints(answerAt: number, startedAt: number, endsAt?: number): number {
  const span = Math.max(5000, (endsAt ?? startedAt + 30000) - startedAt);
  const ratio = Math.min(1, Math.max(0, (answerAt - startedAt) / span));
  return 50 + Math.round(50 * (1 - ratio));
}

export const CRACK_WIN = 100;
export const CRACK_PLAY = 10;

/** Additionne les points de chaque agent, toutes missions confondues, et garde le top. */
export function buildBoard(
  pts: Record<string, Record<string, number>>,
  agents: Record<string, Agent>,
  banned: Record<string, unknown>,
  max = 10,
): BoardRow[] {
  return Object.entries(pts)
    .filter(([uid]) => !banned[uid])
    .map(([uid, per]) => ({
      name: agents[uid]?.name ?? "",
      num: agents[uid]?.num ?? agentNumber(uid),
      pts: Object.values(per ?? {}).reduce((a, n) => a + (Number(n) || 0), 0),
    }))
    .filter((r) => r.pts > 0)
    .sort((a, b) => b.pts - a.pts || a.num - b.num)
    .slice(0, max);
}

// ---------- Agents ----------

/** Numéro d'agent stable, tiré de l'identifiant anonyme (0000 à 9999). */
export function agentNumber(uid: string): number {
  let h = 2166136261;
  for (let i = 0; i < uid.length; i++) {
    h ^= uid.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10000;
}

export function agentLabel(num: number): string {
  return `AGENT ${String(num).padStart(4, "0")}`;
}

/** Pseudo propre : espaces réduits, sans chevrons ni caractères de contrôle. */
export function cleanName(name: string): string {
  return name
    .replace(/[\u0000-\u001f<>"'`\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LIMITS.name);
}

export function displayName(row: { name?: string; num: number }): string {
  return row.name ? row.name : agentLabel(row.num);
}

// ---------- Comptages ----------

export function countActive(nodes: Record<string, number>, now: number): number {
  return Object.values(nodes).filter((t) => typeof t === "number" && now - t < NODE_TTL).length;
}

export function moodCounts(mood: Record<string, { r: number; at: number }>, now: number): number[] {
  const out = MOODS.map(() => 0);
  for (const m of Object.values(mood)) if (m && now - m.at < MOOD_TTL && out[m.r] !== undefined) out[m.r]++;
  return out;
}

export function tapTotal(taps: Record<string, Tap>): number {
  return Object.values(taps).reduce((a, t) => a + (Number(t?.n) || 0), 0);
}

export function voteCounts(answers: Record<string, Answer>, options: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < options; i++) out[i] = 0;
  for (const a of Object.values(answers)) if (a && out[a.c] !== undefined) out[a.c]++;
  return out;
}

export function missionId(rand: () => number = Math.random): string {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  for (let i = 0; i < 10; i++) s += abc[Math.floor(rand() * abc.length)];
  return s;
}

/** Temps restant affiché mm:ss. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const TYPE_LABEL: Record<MissionType, string> = {
  vote: "Vote secret",
  quiz: "Quiz",
  gauge: "Jauge collective",
  crack: "Casse-code",
};

/**
 * Quiz en lignes : « Question | réponse A | *bonne réponse | réponse C ».
 * L'astérisque marque la bonne réponse.
 */
export function parseQuiz(text: string): { title: string; options: string[]; correct: number }[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.split("|").map((p) => p.trim()))
    .filter((parts) => parts.length >= 3 && parts[0])
    .map((parts) => {
      const opts = parts.slice(1, 1 + LIMITS.options);
      let correct = opts.findIndex((o) => o.startsWith("*"));
      if (correct < 0) correct = 0;
      return {
        title: parts[0].slice(0, LIMITS.title),
        options: opts.map((o) => o.replace(/^\*/, "").trim().slice(0, LIMITS.option)).filter(Boolean),
        correct,
      };
    })
    .filter((q) => q.options.length >= 2 && q.correct < q.options.length);
}
