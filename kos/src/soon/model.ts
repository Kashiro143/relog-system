import { cleanName, sameName } from "../barre/model.ts";
import { remplir } from "./messages.ts";

// Starting soon du K-OS : les profils de textes (comme les groupes de l'ancien
// panneau starting-soon/controller.html) et les lignes écrites toutes seules
// à partir du programme de la Barre.

export type ProfileKind = "general" | "jeu" | "invite" | "event";
export const KINDS: ProfileKind[] = ["general", "jeu", "invite", "event"];

export interface SoonMsg { id: string; text: string; active: boolean; raid: boolean }
/** `on` sert seulement aux profils « event » (allumés à la main). */
export interface Profile { id: string; name: string; kind: ProfileKind; on: boolean; messages: SoonMsg[] }
export interface SoonCmd { seq: number; text: string; raid: boolean }

export interface SoonConfig {
  skin: "classic" | "techwear";
  holdSeconds: number;
  /** Change à chaque nouveau live (compte à rebours réglé, ou « Nouveau live »). */
  liveId: string;
  /** Heure de démarrage (heure du serveur, ms). Null : en attente de Kashiro. */
  startAt: number | null;
  guest: string;
  gameScene: string;
  profiles: Profile[];
  cmd: SoonCmd | null;
}

export const MAX_TEXT = 500;

const DEFAULT_MESSAGES: SoonMsg[] = [
  { id: "d0", text: "[SYSTEM] Initializing consciousness upload...\n[INFO] Power Core: STABLE\n[READY] Kashiro_Virus injected.", active: true, raid: false },
  { id: "d1", text: "[IDLE] Consciousness_Core operating at 143Hz. [STABLE]\n[LOG] Syncing with Saitho_Archives...\n[SYS] Cleaning_Residual_Data... DONE.", active: true, raid: false },
  { id: "d2", text: "[SCANNING] Target Archive: DIMENSION_Z\n[INFO] Mechanics: HARDCORE\n[STATUS] Stabilizing reality...", active: true, raid: false },
];

export const DEFAULT_SOON: SoonConfig = {
  skin: "classic",
  holdSeconds: 6,
  liveId: "",
  startAt: null,
  guest: "",
  gameScene: "Chat",
  profiles: [{ id: "general", name: "Général", kind: "general", on: false, messages: DEFAULT_MESSAGES }],
  cmd: null,
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object";
/** Tableau, ou objet { p00: …, p01: … } trié par clé. */
function listOf(v: unknown): [string, any][] {
  if (Array.isArray(v)) return v.map((x, i) => [String(i), x]);
  if (!isObj(v)) return [];
  return Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function normalizeMsg(k: string, v: unknown): SoonMsg | null {
  if (!isObj(v) || typeof v.text !== "string") return null;
  return { id: typeof v.id === "string" ? v.id : k, text: v.text.slice(0, MAX_TEXT), active: v.active !== false, raid: v.raid === true };
}

function normalizeProfile(k: string, v: unknown): Profile | null {
  if (!isObj(v)) return null;
  const messages = listOf(v.messages).map(([mk, m]) => normalizeMsg(mk, m)).filter((m): m is SoonMsg => !!m);
  return {
    id: typeof v.id === "string" ? v.id : k,
    name: cleanName(str(v.name, 80)) || "Profil",
    kind: KINDS.includes(v.kind) ? v.kind : "general",
    on: v.on === true,
    messages,
  };
}

/** Lecture tolérante de relog/startingsoon/{membre}. */
export function normalizeSoon(raw: unknown): SoonConfig {
  if (!isObj(raw)) return DEFAULT_SOON;
  const hold = Number(raw.holdSeconds);
  const cmd = isObj(raw.cmd) && Number.isFinite(raw.cmd.seq) && typeof raw.cmd.text === "string" ? { seq: raw.cmd.seq, text: raw.cmd.text.slice(0, MAX_TEXT), raid: raw.cmd.raid === true } : null;
  return {
    skin: raw.skin === "techwear" ? "techwear" : "classic",
    holdSeconds: Number.isFinite(hold) ? Math.min(30, Math.max(2, hold)) : DEFAULT_SOON.holdSeconds,
    liveId: str(raw.liveId, 20),
    startAt: typeof raw.startAt === "number" && Number.isFinite(raw.startAt) ? raw.startAt : null,
    guest: cleanName(str(raw.guest, 40)),
    gameScene: str(raw.gameScene, 80).trim() || DEFAULT_SOON.gameScene,
    profiles: "profiles" in raw ? listOf(raw.profiles).map(([k, p]) => normalizeProfile(k, p)).filter((p): p is Profile => !!p) : DEFAULT_SOON.profiles,
    cmd,
  };
}

export type Line = { text: string; raid: boolean };

/** Les messages à faire tourner, dans l'ordre : programme, invité, puis les profils allumés. */
export function playlist(cfg: SoonConfig, now: string, next: string, guest: string, heure = ""): Line[] {
  const jeu = cleanName(now), ensuite = cleanName(next), invite = cleanName(guest);
  const out: Line[] = [];
  const prog = [jeu && `[CHARGEMENT] ${jeu}`, ensuite && `[ENSUITE] ${ensuite}`].filter(Boolean).join("\n");
  if (prog) out.push({ text: prog, raid: false });
  if (invite) out.push({ text: `[INVITÉ] @${invite} se connecte au système...`, raid: false });
  for (const p of cfg.profiles) {
    const lit = p.kind === "general" || (p.kind === "jeu" && !!jeu && sameName(p.name, jeu)) || (p.kind === "invite" && !!invite && sameName(p.name, invite)) || (p.kind === "event" && p.on);
    if (!lit) continue;
    for (const m of p.messages) {
      if (!m.active) continue;
      const text = remplir(m.text, { jeu, ensuite, invite, heure });
      if (text.trim()) out.push({ text, raid: m.raid });
    }
  }
  if (out.length) return out;
  return DEFAULT_MESSAGES.map((m) => ({ text: m.text, raid: m.raid }));
}

/** La sauvegarde copiée par l'ancien panneau (groupes + bibliothèque, ou vieille liste de messages). */
export function importLegacy(json: string): Profile[] | null {
  let raw: any;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isObj(raw)) return null;
  const uid = () => Math.random().toString(36).slice(2, 10);
  const msg = (m: any): SoonMsg | null => (isObj(m) && typeof m.text === "string" ? { id: uid(), text: m.text.slice(0, MAX_TEXT), active: m.active !== false, raid: m.raid === true } : null);
  if (Array.isArray(raw.groups) && Array.isArray(raw.library)) {
    return raw.groups.filter(isObj).map((g: any) => ({
      id: uid(),
      name: cleanName(str(g.name, 80)) || "Groupe",
      kind: KINDS.includes(g.kind) ? g.kind : "general",
      on: false,
      messages: raw.library.filter((m: any) => isObj(m) && m.groupId === g.id).map(msg).filter(Boolean),
    }));
  }
  const old = Array.isArray(raw.messages) ? raw.messages : Array.isArray(raw.library) ? raw.library : null;
  if (!old) return null;
  return [{ id: uid(), name: "Général", kind: "general", on: false, messages: old.map(msg).filter((m: SoonMsg | null): m is SoonMsg => !!m) }];
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export const BOTS = new Set(["nightbot", "streamelements", "streamlabs", "moobot", "wizebot", "soundalerts", "fossabot"]);

/** Une personne qui écrit « se connecte » au système : jamais la chaîne ni un bot. */
export function isJoinVisible(login: string, broadcaster: boolean): boolean {
  return !broadcaster && !!login && !BOTS.has(login.toLowerCase());
}

const key = (p: string, i: number) => `${p}${String(i).padStart(2, "0")}`;
/** Profils au format stocké : clés p00, p01… et messages m00, m01… pour garder l'ordre. */
export function profilesToDb(profiles: Profile[]): Record<string, unknown> | null {
  if (!profiles.length) return null;
  return Object.fromEntries(
    profiles.slice(0, 100).map((p, i) => [
      key("p", i),
      {
        name: p.name.slice(0, 40),
        kind: p.kind,
        on: p.on,
        messages: p.messages.length ? Object.fromEntries(p.messages.slice(0, 100).map((m, j) => [key("m", j), { text: m.text.slice(0, MAX_TEXT), active: m.active, raid: m.raid }])) : null,
      },
    ]),
  );
}
