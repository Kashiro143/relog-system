import "../theme.css";
import { onAuthStateChanged, signInAnonymously, type User } from "firebase/auth";
import { ref, get } from "firebase/database";
import { auth, db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { DEFAULT_PROFILE, posOf, watchLayout, type Layout } from "../layout/layout";
import { askSearch, claim, leave, sendClip, sendGif, sendThrow, watchGuard, watchMine, watchSettings, type Mine } from "../instances/data";
import { watchClips, type ClipItem } from "../instances/clips";
import { mountControl, type InstView } from "../instances/control";
import { CODE_TTL, GUARD_STALE, MAX_SEARCHES, cleanSettings, isCode, makeCode, type InstSettings } from "../instances/model";

// Page publique d'une instance, ouverte par le QR code du stream ou le lien
// de la récompense. Connexion anonyme (comme la Console agent) : le téléphone
// affiche un code, le viewer le tape dans la récompense, le gardien du
// streamer ouvre l'instance sur ce téléphone.

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const actor = new URLSearchParams(location.search).get("u") ?? "";
const CODE_KEY = `kos.inst.code.${actor}`;

function stop(text: string): never {
  document.getElementById("boot")!.innerHTML = text;
  throw new Error(text);
}

if (!/^[A-Za-z0-9_-]{1,40}$/.test(actor)) stop("Lien incomplet : scanne le QR code affiché sur le stream.");
const nameSnap = await get(ref(db, `registry/users/${actor}/name`)).catch(() => null);
const channel = (nameSnap?.val() as string | null) ?? null;
if (!channel) stop("Cette page n'existe pas (chaîne inconnue).");
document.getElementById("ch")!.innerHTML = `chez<br><b>${esc(channel)}</b>`;
document.title = `K-OS // Instance · ${channel}`;

function authReady(): Promise<User | null> {
  return new Promise((res) => {
    const off = onAuthStateChanged(auth, (u) => {
      off();
      res(u);
    });
  });
}

let user = await authReady();
if (!user) {
  try {
    user = (await signInAnonymously(auth)).user;
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    stop(
      code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation"
        ? "Les instances ne sont pas encore ouvertes : le streamer doit activer la connexion anonyme dans Firebase."
        : `Connexion impossible (${esc(code || "réseau")}). Recharge la page.`,
    );
  }
}
const uid = user!.uid;
document.getElementById("boot")!.remove();

// Code gardé 15 min sur ce téléphone (même code après un rechargement).
function storedCode(): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CODE_KEY) ?? "null") as { code: string; at: number } | null;
    return raw && isCode(raw.code) && Date.now() - raw.at < CODE_TTL - 60_000 ? raw.code : null;
  } catch {
    return null;
  }
}
async function freshCode() {
  const code = makeCode();
  try {
    localStorage.setItem(CODE_KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {}
  await claim(actor, uid, code).catch(() => {});
  return code;
}

let settings: InstSettings = cleanSettings(null);
let guardAt = 0;
let mine: Mine = { claim: null, open: null, queuePos: 0, used: {}, results: null, searchN: 0, banned: false };
let clips: ClipItem[] = [];
let layout: Layout = {};
let code = storedCode() ?? "";
let claiming = false;

const listeners = new Set<(v: InstView) => void>();
function view(): InstView {
  const now = serverNow();
  const paused = !settings.on || guardAt < now - GUARD_STALE;
  const state: InstView["state"] = mine.banned ? "banned" : mine.open && mine.open.until > now ? "open" : mine.queuePos > 0 ? "queue" : paused ? "paused" : "code";
  const o = mine.open;
  const a = posOf(layout, "avatar");
  return {
    state,
    code,
    queuePos: mine.queuePos,
    until: o ? o.until - (now - Date.now()) : 0,
    gifsLeft: o ? Math.max(0, o.gifs - (mine.used.gif ?? 0)) : 0,
    clipsLeft: o ? Math.max(0, o.clips - (mine.used.clip ?? 0)) : 0,
    searchesLeft: Math.max(0, MAX_SEARCHES - mine.searchN),
    // Le gardien n'écrit rien quand une recherche ne donne rien : liste vide.
    results: mine.searchN === 0 ? null : (mine.results ?? []),
    clips,
    aim: settings.aim,
    gap: settings.gap,
    avatar: { x: a.x, y: a.y, w: a.w, h: a.h },
  };
}

let wasOpen = false;
async function update() {
  const v = view();
  // Instance finie : un nouveau code pour la prochaine fois.
  if (wasOpen && v.state !== "open") {
    try {
      localStorage.removeItem(CODE_KEY);
    } catch {}
    code = "";
  }
  wasOpen = v.state === "open";
  // Pas de demande valide en attente : on en écrit une (code gardé tant qu'il vaut).
  if (v.state === "code" && !claiming && (!mine.claim || mine.claim.code !== code)) {
    claiming = true;
    if (!code || !storedCode()) code = await freshCode();
    else await claim(actor, uid, code).catch(() => {});
    claiming = false;
  }
  listeners.forEach((cb) => cb(view()));
}

watchSettings(actor, (s) => ((settings = s), update()));
watchGuard(actor, (g) => ((guardAt = g), update()));
watchMine(actor, uid, (m) => ((mine = m), update()));
watchClips(actor, (c) => ((clips = c), update()));
watchLayout(actor, DEFAULT_PROFILE, (l) => ((layout = l), update()));
setInterval(update, 5000);

mountControl(document.getElementById("app")!, {
  watch(cb) {
    listeners.add(cb);
    cb(view());
    return () => listeners.delete(cb);
  },
  throwAt: (item, x, y) => sendThrow(actor, uid, item, mine.used, x, y),
  search: (q) => askSearch(actor, uid, q, mine.searchN),
  pickGif: (i) => sendGif(actor, uid, i, mine.used),
  pickClip: (id) => sendClip(actor, uid, id, mine.used),
  leave: () => leave(actor, uid),
});
