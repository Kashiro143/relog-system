import { connectChat, type ChatConnection, type ChatMessage } from "../twitch/chat";
import { watchGiphyKey } from "../relog/gifs";
import { serverNow } from "../relog/serverTime";
import { closeInst, enqueue, extendInst, heartbeat, openInst, watchAllInst, writeResults, saveSettings, clearClaim, type GifResult, type InstAll } from "./data";
import { resumeUntil, HEARTBEAT, MAX_RESULTS, cleanSearch, cleanSettings, expired, findCode, isBlockedText, matchClaim, newInstance, nextFromQueue, planPurchase, type InstSettings } from "./model";

// Gardien des Instances : tourne dans la page du membre (onglet de fond du
// Cockpit). Il lit le chat en anonyme, repère la récompense et le code, ouvre
// les instances, gère la file, fait les recherches GIF (la clé GIPHY ne quitte
// jamais cette page) et ferme ce qui est fini. Les règles Firebase font le reste.

export interface GuardLog {
  at: number;
  kind: "opened" | "queued" | "nocode" | "banned" | "dup" | "closed" | "captured" | "cut";
  name: string;
}

export interface Guard {
  stop(): void;
  /** Le prochain achat du diffuseur enregistre la récompense. */
  capture(on: boolean): void;
  readonly capturing: boolean;
  /** Pour les tests de bout en bout (développement seulement). */
  handle(m: ChatMessage): void;
}

const GIPHY_OK = /^https:\/\/(media[0-9]*|i)\.giphy\.com\//;

async function searchGifs(key: string, q: string): Promise<GifResult[]> {
  const params = new URLSearchParams({ api_key: key, q, limit: String(MAX_RESULTS * 2), rating: "g", lang: "fr", bundle: "messaging_non_clips" });
  const res = await fetch(`https://api.giphy.com/v1/gifs/search?${params}`);
  if (!res.ok) throw new Error(`GIPHY ${res.status}`);
  const json = (await res.json()) as { data: { title?: string; images: Record<string, { url?: string; mp4?: string; webp?: string } | undefined> }[] };
  const out: GifResult[] = [];
  for (const it of json.data) {
    const url = (it.images.original?.mp4 || it.images.downsized_medium?.url || it.images.original?.url || "").split("?")[0];
    const preview = (it.images.fixed_width?.webp || it.images.fixed_width?.url || "").split("?")[0];
    const title = (it.title ?? "").slice(0, 200);
    if (!GIPHY_OK.test(url) || url.length > 600 || isBlockedText(title)) continue;
    out.push({ url, preview: GIPHY_OK.test(preview) ? preview : "", title });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

export function startGuard(actor: string, channel: string, log: (l: GuardLog) => void, onStatus?: (s: "connecting" | "connected" | "closed") => void): Guard {
  let all: InstAll = {};
  let settings: InstSettings = cleanSettings(null);
  let key: string | null = null;
  let capturing = false;
  const busy = new Set<string>(); // uid en cours d'ouverture (évite deux écritures)
  const searched = new Map<string, number>(); // uid -> dernier n traité
  // Début de la pause en cours (gardé si la page est rechargée pendant la pause).
  const pauseKey = `kos.inst.pausedAt.${actor}`;
  let pausedAt = Number(localStorage.getItem(pauseKey)) || 0;
  let first = true;

  const offAll = watchAllInst(actor, (a) => {
    all = a;
    const wasOn = settings.on;
    settings = cleanSettings(a.settings ?? null);
    if (settings.on && !wasOn) heartbeat(actor).catch(() => {});
    if (!settings.on && (first || wasOn) && !pausedAt) {
      pausedAt = serverNow();
      localStorage.setItem(pauseKey, String(pausedAt));
    }
    if (settings.on && pausedAt) {
      // Remis à zéro AVANT d'écrire : l'écriture rappelle aussitôt ce même écouteur.
      const since = pausedAt;
      pausedAt = 0;
      localStorage.removeItem(pauseKey);
      // Reprise : chaque instance ouverte récupère le temps passé en pause.
      if (!first) {
        const now = serverNow();
        for (const [uid, o] of Object.entries(a.open ?? {})) extendInst(actor, uid, resumeUntil(o.until, since, now)).catch(() => {});
      }
    }
    first = false;
    for (const [uid, s] of Object.entries(a.search ?? {})) {
      if (!a.open?.[uid] || searched.get(uid) === s.n) continue;
      searched.set(uid, s.n);
      const q = cleanSearch(s.q);
      if (!q || !key) {
        writeResults(actor, uid, []).catch(() => {});
        continue;
      }
      searchGifs(key, q)
        .then((r) => writeResults(actor, uid, r))
        .catch(() => writeResults(actor, uid, []).catch(() => {}));
    }
  });
  const offKey = watchGiphyKey((k) => (key = k));

  function handle(m: ChatMessage) {
    if (capturing && m.rewardId && m.broadcaster) {
      capturing = false;
      saveSettings(actor, { rewardId: m.rewardId }).catch(() => {});
      log({ at: serverNow(), kind: "captured", name: m.user });
      return;
    }
    if (!settings.on || !settings.rewardId || m.rewardId !== settings.rewardId) return;
    const now = serverNow();
    const code = findCode(m.text);
    const uid = code ? matchClaim(all.claims ?? {}, code, now) : null;
    if (!uid || busy.has(uid)) return log({ at: now, kind: "nocode", name: m.user });
    const plan = planPurchase({ open: all.open ?? {}, queue: all.queue ?? {}, banned: all.banned ?? {}, bannedLogins: all.bannedLogins ?? {} }, uid, m.login, settings.slots);
    if (plan === "banned") {
      clearClaim(actor, uid).catch(() => {});
      return log({ at: now, kind: "banned", name: m.user });
    }
    if (plan === "dup") return log({ at: now, kind: "dup", name: m.user });
    busy.add(uid);
    const done = () => busy.delete(uid);
    if (plan === "open") {
      openInst(actor, uid, newInstance(m.user, m.login, now, settings.seconds)).finally(done);
      log({ at: now, kind: "opened", name: m.user });
    } else {
      enqueue(actor, uid, { name: newInstance(m.user, m.login, now, 1).name, login: m.login.toLowerCase(), at: now }).finally(done);
      log({ at: now, kind: "queued", name: m.user });
    }
  }

  // Chaque seconde : fin des chronos, départs, file d'attente.
  const tick = setInterval(() => {
    const now = serverNow();
    const open = { ...(all.open ?? {}) };
    // En pause, les chronos sont gelés : seuls les départs volontaires ferment.
    const gone = new Set([...(settings.on ? expired(open, now) : []), ...Object.keys(all.leave ?? {})]);
    for (const uid of gone) {
      if (busy.has(uid)) continue;
      busy.add(uid);
      closeInst(actor, uid).finally(() => busy.delete(uid));
      if (open[uid]) log({ at: now, kind: "closed", name: open[uid].name });
      delete open[uid];
      searched.delete(uid);
    }
    if (!settings.on) return;
    const queue = { ...(all.queue ?? {}) };
    let next = nextFromQueue(open, queue, settings.slots);
    while (next && !busy.has(next)) {
      const q = queue[next];
      busy.add(next);
      const uid = next;
      openInst(actor, uid, newInstance(q.name, q.login, now, settings.seconds)).finally(() => busy.delete(uid));
      log({ at: now, kind: "opened", name: q.name });
      open[uid] = newInstance(q.name, q.login, now, settings.seconds);
      delete queue[uid];
      next = nextFromQueue(open, queue, settings.slots);
    }
  }, 1000);

  const beat = () => {
    if (settings.on) heartbeat(actor).catch(() => {});
  };
  const beatTimer = setInterval(beat, HEARTBEAT);
  setTimeout(beat, 1500);

  let chat: ChatConnection | null = channel ? connectChat(channel, { onMessage: handle, onStatus }) : null;

  return {
    stop() {
      clearInterval(tick);
      clearInterval(beatTimer);
      offAll();
      offKey();
      chat?.close();
      chat = null;
    },
    capture(on: boolean) {
      capturing = on;
    },
    get capturing() {
      return capturing;
    },
    handle,
  };
}
