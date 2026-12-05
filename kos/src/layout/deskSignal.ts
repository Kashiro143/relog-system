// Signal local entre sources OBS : la source Bureau (desk.html) annonce
// qu'elle est à l'écran, et l'overlay Re:log passe alors sur la disposition
// « bureau ». Les sources navigateur d'OBS partagent le même navigateur, donc
// un BroadcastChannel suffit : rien ne passe par Internet.

const CHANNEL = "kos-desk";
const BEAT_MS = 2000;
const TTL_MS = 5000;

interface Beat {
  actor: string;
  active: boolean;
}

/** Côté source Bureau : annonce sa présence à l'écran tant qu'elle est active. */
export function announceDesk(actor: string, enabled: () => boolean = () => true) {
  if (!("BroadcastChannel" in window) || !actor) return;
  const ch = new BroadcastChannel(CHANNEL);
  // Hors OBS (navigateur), la page est considérée comme active.
  let active = true;
  // Outil Bureau éteint : la source n'affiche rien, l'overlay garde sa disposition habituelle.
  const send = () => ch.postMessage({ actor, active: active && enabled() } satisfies Beat);
  // Événement d'obs-browser : la source passe (ou non) dans le programme.
  window.addEventListener("obsSourceActiveChanged", (e) => {
    active = !!(e as CustomEvent<{ active: boolean }>).detail?.active;
    send();
  });
  send();
  setInterval(send, BEAT_MS);
  window.addEventListener("pagehide", () => ch.postMessage({ actor, active: false } satisfies Beat));
}

/** Côté overlay : prévient quand le Bureau de ce membre apparaît ou disparaît. */
export function watchDesk(actor: string, cb: (active: boolean) => void) {
  if (!("BroadcastChannel" in window)) return;
  const ch = new BroadcastChannel(CHANNEL);
  let last = 0;
  let state = false;
  const set = (v: boolean) => {
    if (v === state) return;
    state = v;
    cb(v);
  };
  ch.onmessage = (e) => {
    const b = e.data as Beat;
    if (b?.actor !== actor) return;
    if (b.active) last = Date.now();
    set(b.active);
  };
  // Source Bureau fermée sans prévenir : retour à la disposition principale.
  setInterval(() => state && Date.now() - last > TTL_MS && set(false), 1000);
}
