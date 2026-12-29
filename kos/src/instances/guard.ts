import { noterManuel } from "../app/coupeLive";
import { connectChat, type ChatConnection, type ChatMessage } from "../twitch/chat";
import { current as twitchSession } from "../twitch/auth";
import { onEventSubStatus, onRedemption, type EventSubStatus, type Redemption } from "../twitch/eventsub";
import { resolveRedemption } from "../twitch/rewards";
import { watchGiphyKey } from "../relog/gifs";
import { serverNow } from "../relog/serverTime";
import { closeInst, enqueue, extendInst, heartbeat, openInst, watchAllInst, writeResults, saveSettings, clearClaim, type GifResult, type InstAll } from "./data";
import { resumeUntil, settleFor, droppedFromQueue, type Settle, HEARTBEAT, MAX_RESULTS, cleanSearch, cleanSettings, expired, findCode, isBlockedText, matchClaim, newInstance, nextFromQueue, planPurchase, type InstSettings } from "./model";

// Gardien des Instances : tourne dans la page du membre (onglet de fond du
// Cockpit). Il lit le chat en anonyme, repère la récompense et le code, ouvre
// les instances, gère la file, fait les recherches GIF (la clé GIPHY ne quitte
// jamais cette page) et ferme ce qui est fini. Les règles Firebase font le reste.
//
// Twitch connecté (EventSub) : les achats arrivent directement de Twitch et le
// chat est ignoré pour eux. Instance ouverte = achat validé ; rien d'ouvert
// (code introuvable, banni, doublon, retiré de la file) = remboursé.
// Seulement pour une récompense créée par K-OS (sinon Twitch refuse : à la main).

export interface GuardLog {
  at: number;
  kind: "opened" | "queued" | "nocode" | "banned" | "dup" | "closed" | "captured" | "cut" | "cutQueue" | "refunded";
  name: string;
  /** Achat Twitch : remboursé tout seul (true) ou remboursement refusé par Twitch (texte). */
  refund?: true | string;
  /** Pourquoi rien ne s'est ouvert (ligne « refunded »). */
  why?: "nocode" | "banned" | "dup" | "paused" | "dropped";
}

export interface Guard {
  stop(): void;
  /** Le prochain achat du diffuseur enregistre la récompense. */
  capture(on: boolean): void;
  readonly capturing: boolean;
  /** Pour les tests de bout en bout (développement seulement). */
  handle(m: ChatMessage): void;
  redeem(r: Redemption): void;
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
  let file: NonNullable<InstAll["queue"]> = {};
  // Avant watchAllInst : quand la page a déjà les données, il appelle aussitôt.
  const waiting = new Map<string, Ref & { name: string }>(); // uid en file -> achat à rembourser s'il disparaît

  const offAll = watchAllInst(actor, (a) => {
    all = a;
    // Retiré de la file sans s'ouvrir : un achat lu dans le chat ne peut être remboursé qu'à la main.
    for (const uid of droppedFromQueue(Object.keys(file), a.open ?? {}, a.queue ?? {})) {
      if (busy.has(uid) || waiting.has(uid)) continue;
      log({ at: serverNow(), kind: "cutQueue", name: file[uid].name });
      noterManuel(actor, file[uid].name, "Instance");
    }
    file = a.queue ?? {};
    for (const uid of droppedFromQueue(waiting.keys(), a.open ?? {}, a.queue ?? {})) {
      if (busy.has(uid)) continue; // pas encore inscrit dans la file
      const ref = waiting.get(uid)!;
      waiting.delete(uid);
      settle(ref, "CANCELED", ref.name, "dropped");
    }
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

  // ---------- Achats Twitch : valider / rembourser ----------
  let esStatus: EventSubStatus = "off";
  const offEsStatus = onEventSubStatus((s) => (esStatus = s));
  const seenRedemptions = new Set<string>(); // r.id déjà traités (EventSub peut renvoyer)

  function settle(ref: Ref | undefined, status: Settle, name: string, why?: GuardLog["why"]) {
    if (!ref) return;
    resolveRedemption(ref.rewardId, ref.id, status).then(
      () => status === "CANCELED" && log({ at: serverNow(), kind: "refunded", name, refund: true, why }),
      (e: Error) => {
        if (status !== "CANCELED") return;
        log({ at: serverNow(), kind: "refunded", name, refund: e.message, why });
        noterManuel(actor, name, "Instance");
      },
    );
  }

  type Ref = { rewardId: string; id: string };
  type Purchase = { user: string; login: string; text: string; at: number; ref?: Ref };

  function purchase(p: Purchase) {
    // Outil en pause ou coupé : rien ne peut s'ouvrir, on rembourse.
    if (!settings.on) return p.ref ? settle(p.ref, "CANCELED", p.user, "paused") : noterManuel(actor, p.user, "Instance");
    const now = serverNow();
    const code = findCode(p.text);
    // Une demande de code écrite avant l'achat : l'heure Twitch de l'achat quand on l'a.
    const uid = code ? matchClaim(all.claims ?? {}, code, Math.min(p.at, now)) : null;
    const done = (kind: "opened" | "queued" | "nocode" | "banned" | "dup") => {
      const st = settleFor(kind);
      // Le journal dit « remboursé » une fois que Twitch a répondu (ligne « refunded »).
      if (!(p.ref && st === "CANCELED")) log({ at: now, kind, name: p.user });
      if (st) settle(p.ref, st, p.user, kind === "opened" || kind === "queued" ? undefined : kind);
    };
    if (!uid || busy.has(uid)) return done("nocode");
    const plan = planPurchase({ open: all.open ?? {}, queue: all.queue ?? {}, banned: all.banned ?? {}, bannedLogins: all.bannedLogins ?? {} }, uid, p.login, settings.slots);
    if (plan === "banned") {
      clearClaim(actor, uid).catch(() => {});
      return done("banned");
    }
    if (plan === "dup") return done("dup");
    busy.add(uid);
    const free = () => busy.delete(uid);
    if (plan === "open") {
      openInst(actor, uid, newInstance(p.user, p.login, now, settings.seconds)).finally(free);
      done("opened");
    } else {
      if (p.ref) waiting.set(uid, { ...p.ref, name: p.user });
      enqueue(actor, uid, { name: newInstance(p.user, p.login, now, 1).name, login: p.login.toLowerCase(), at: now }).finally(free);
      done("queued");
    }
  }

  // Un même achat peut arriver par le chat ET par EventSub. EventSub ne transmet que les achats
  // en attente (pas ceux d'une récompense validée d'office) : on ne peut donc pas ignorer le chat.
  // Le chat attend un peu ; si la copie EventSub (remboursable) arrive, c'est elle qui compte.
  const CHAT_WAIT = 4000;
  const pendingChat = new Map<string, ReturnType<typeof setTimeout>>();
  // clé d'achat -> heure et canal du traitement. Seule la copie venue de L'AUTRE canal est écartée :
  // deux achats par le même canal sont deux vrais achats (le 2e sera « doublon », donc remboursé).
  const handled = new Map<string, { t: number; by: "chat" | "es" }>();
  const keyOf = (login: string, text: string) => `${login.toLowerCase()}|${findCode(text) ?? text.trim().toLowerCase()}`;
  function firstTime(key: string, by: "chat" | "es"): boolean {
    const now = Date.now();
    for (const [k, h] of handled) if (h.t < now - 20000) handled.delete(k);
    const h = handled.get(key);
    if (h && h.by !== by) {
      handled.delete(key); // une copie par canal au plus
      return false;
    }
    handled.set(key, { t: now, by });
    return true;
  }

  function handle(m: ChatMessage) {
    if (capturing && m.rewardId && m.broadcaster) {
      capturing = false;
      saveSettings(actor, { rewardId: m.rewardId }).catch(() => {});
      log({ at: serverNow(), kind: "captured", name: m.user });
      return;
    }
    if (!settings.rewardId || m.rewardId !== settings.rewardId) return;
    const p = { user: m.user, login: m.login, text: m.text, at: serverNow() };
    if (esStatus !== "on") return purchase(p);
    const key = keyOf(m.login, m.text);
    if (pendingChat.has(key)) return;
    if (handled.get(key)?.by === "es") return void handled.delete(key); // copie d'un achat déjà reçu de Twitch
    pendingChat.set(key, setTimeout(() => {
      pendingChat.delete(key);
      if (firstTime(key, "chat")) purchase(p);
    }, CHAT_WAIT));
  }

  function redeem(r: Redemption) {
    if (seenRedemptions.has(r.id)) return;
    seenRedemptions.add(r.id);
    if (capturing && r.userId === twitchSession()?.userId) {
      capturing = false;
      saveSettings(actor, { rewardId: r.rewardId }).catch(() => {});
      log({ at: serverNow(), kind: "captured", name: r.user });
      return;
    }
    if (!settings.rewardId || r.rewardId !== settings.rewardId) return;
    const key = keyOf(r.login, r.input);
    const wait = pendingChat.get(key);
    if (wait) {
      clearTimeout(wait);
      pendingChat.delete(key);
    }
    if (!wait && !firstTime(key, "es")) return; // déjà traité depuis le chat
    if (wait) handled.set(key, { t: Date.now(), by: "es" });
    const ref = { rewardId: r.rewardId, id: r.id };
    purchase({ user: r.user, login: r.login, text: r.input, at: r.at, ref });
  }
  const offRedemption = onRedemption(redeem);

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
      const ref = waiting.get(uid);
      waiting.delete(uid);
      openInst(actor, uid, newInstance(q.name, q.login, now, settings.seconds)).finally(() => busy.delete(uid));
      settle(ref, "FULFILLED", q.name);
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
      pendingChat.forEach((t) => clearTimeout(t));
      clearInterval(beatTimer);
      offAll();
      offKey();
      offRedemption();
      offEsStatus();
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
    redeem,
  };
}
