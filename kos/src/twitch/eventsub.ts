// Demandes de récompenses en direct (EventSub WebSocket), partagées entre toutes les pages K-OS
// ouvertes sur l'appareil.
//
// Twitch limite à 3 connexions par (application, chaîne) et envoie « au moins une fois » :
// une seule page écoute (verrou « kos.eventsub.leader », en pratique le Cockpit qui reste ouvert),
// enlève les doublons et diffuse aux autres pages par BroadcastChannel. Si elle se ferme,
// une autre page qui a besoin des demandes prend le relais.

import { current, helix, missingTwitchScopes, onTwitchChange } from "./auth";
import { tenirVerrou } from "../verrou";
import { makeSeen, parseMessage, subscriptionBody, type Redemption } from "./eventsubModel";

export type { Redemption } from "./eventsubModel";
export type EventSubStatus = "off" | "connecting" | "on" | "error";

const WS_URL = "wss://eventsub.wss.twitch.tv/ws";
type Wire = { k: "r"; r: Redemption } | { k: "a"; r: Redemption } | { k: "s"; s: EventSubStatus } | { k: "ask" };

const subs = new Set<(r: Redemption) => void>();
/** Affichage seulement (chat) : aussi les récompenses validées d'office. */
const toutes = new Set<(r: Redemption) => void>();
const statusSubs = new Set<(s: EventSubStatus) => void>();
let status: EventSubStatus = "off";
let leader = false;
let candidate = false;
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("kos.twitch.redemptions") : null;

function emitLocal(r: Redemption, a = subs) {
  for (const cb of a) {
    try {
      cb(r);
    } catch (e) {
      console.error("onRedemption", e);
    }
  }
}
function setStatus(s: EventSubStatus, broadcast = true) {
  status = s;
  for (const cb of statusSubs) cb(s);
  if (broadcast && leader) channel?.postMessage({ k: "s", s } satisfies Wire);
}

channel?.addEventListener("message", (ev: MessageEvent<Wire>) => {
  const m = ev.data;
  if (m.k === "r" && !leader) emitLocal(m.r);
  else if (m.k === "a" && !leader) emitLocal(m.r, toutes);
  else if (m.k === "s" && !leader) setStatus(m.s, false);
  else if (m.k === "ask" && leader) channel.postMessage({ k: "s", s: status } satisfies Wire);
});

/** Reçoit chaque demande de récompense encore en attente (une seule fois par page). */
export function onRedemption(cb: (r: Redemption) => void): () => void {
  subs.add(cb);
  candidacy();
  return () => subs.delete(cb);
}

/**
 * Toutes les récompenses, même validées d'office. Pour les montrer, jamais pour agir.
 * Ne se propose pas comme écouteur : une fenêtre qu'on ferme souvent ferait perdre des achats aux autres.
 */
export function onAnyRedemption(cb: (r: Redemption) => void): () => void {
  toutes.add(cb);
  return () => toutes.delete(cb);
}

/** État de l'écoute : off (Twitch non connecté), connecting, on, error. */
export function onEventSubStatus(cb: (s: EventSubStatus) => void): () => void {
  statusSubs.add(cb);
  cb(status);
  return () => statusSubs.delete(cb);
}

function candidacy() {
  if (candidate) return;
  candidate = true;
  channel?.postMessage({ k: "ask" } satisfies Wire);
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return void lead();
  // Le verrou reste tenu tant que la page est ouverte : à sa fermeture, la suivante devient l'écouteur.
  tenirVerrou("kos.eventsub.leader", lead);
}

// ---------- Écouteur ----------

function lead() {
  leader = true;
  const seen = makeSeen(500);
  const montrees = makeSeen(500);
  let ws: WebSocket | null = null;
  let gen = 0;
  let retry = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let keepalive = 10;

  const ready = () => {
    const s = current();
    return s && !missingTwitchScopes(s).length ? s : null;
  };

  const stop = () => {
    gen++;
    clearTimeout(retryTimer);
    clearTimeout(watchdog);
    const old = ws;
    ws = null;
    old?.close();
  };

  const later = () => {
    stop();
    if (!ready()) return setStatus("off");
    setStatus("connecting");
    retryTimer = setTimeout(() => open(WS_URL), Math.min(30000, 1000 * 2 ** retry++));
  };

  const arm = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(later, (keepalive + 5) * 1000);
  };

  const subscribe = async (sessionId: string, myGen: number) => {
    const s = ready();
    if (!s) return later();
    try {
      const r = await helix("eventsub/subscriptions", { method: "POST", body: JSON.stringify(subscriptionBody(s.userId, sessionId)) });
      if (myGen !== gen) return;
      if (!r.ok) {
        console.warn("EventSub : abonnement refusé", r.status);
        setStatus("error");
        return later();
      }
      retry = 0;
      setStatus("on");
    } catch {
      if (myGen === gen) later();
    }
  };

  /** `replacing` : connexion de remplacement demandée par Twitch (session_reconnect). */
  const open = (url: string, replacing = false) => {
    const myGen = replacing ? gen : ++gen;
    const sock = new WebSocket(url);
    if (!replacing) ws = sock;
    sock.onmessage = (ev) => {
      const m = parseMessage(String(ev.data));
      if (m.type === "welcome") {
        keepalive = m.keepalive;
        if (replacing) {
          // Les abonnements suivent : on ferme l'ancienne seulement maintenant.
          const old = ws;
          ws = sock;
          old?.close();
          arm();
          return;
        }
        arm();
        void subscribe(m.sessionId, myGen);
      } else if (m.type === "keepalive") arm();
      else if (m.type === "notification") {
        arm();
        if (m.redemption && !seen(`m:${m.messageId}`) && !seen(`r:${m.redemption.id}`)) {
          emitLocal(m.redemption);
          channel?.postMessage({ k: "r", r: m.redemption } satisfies Wire);
        }
        if (m.toute && !montrees(m.toute.id)) {
          emitLocal(m.toute, toutes);
          channel?.postMessage({ k: "a", r: m.toute } satisfies Wire);
        }
      } else if (m.type === "reconnect" && m.url) open(m.url, true);
      else if (m.type === "revocation") {
        setStatus("error");
        later();
      }
    };
    sock.onclose = () => {
      if (sock === ws && myGen === gen) later();
    };
  };

  onTwitchChange(() => {
    if (!ready()) {
      stop();
      setStatus("off");
    } else if (!ws) {
      retry = 0;
      later();
    }
  });
  if (ready()) open(WS_URL);
  else setStatus("off");
}
