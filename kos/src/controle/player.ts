// Lecteur Twitch intégré (Embed JS) d'un membre, pour la Salle de contrôle.
// Il sert aussi de détecteur de live sans jeton : Twitch envoie ONLINE / OFFLINE.
// L'iframe n'est jamais déplacée dans le DOM (sinon elle se recharge) : la page
// change seulement les classes CSS de la tuile qui la contient.

interface EmbedPlayer {
  addEventListener(event: string, cb: () => void): void;
  setMuted(muted: boolean): void;
  setVolume(volume: number): void;
  play(): void;
  pause(): void;
}
type EmbedCtor = (new (id: string, opts: unknown) => EmbedPlayer) & { READY: string; PLAYING: string; ONLINE: string; OFFLINE: string };

const twitchGlobal = () => (window as unknown as { Twitch?: { Player?: EmbedCtor } }).Twitch?.Player;

let loading: Promise<EmbedCtor> | null = null;
function loadEmbed(): Promise<EmbedCtor> {
  const ready = twitchGlobal();
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://player.twitch.tv/js/embed/v1.js";
    s.onload = () => {
      const T = twitchGlobal();
      if (T) resolve(T);
      else reject(new Error("Twitch Embed absent"));
    };
    s.onerror = () => reject(new Error("Twitch Embed injoignable"));
    document.head.appendChild(s);
  });
  return loading;
}

/** Domaines autorisés à intégrer le lecteur (paramètre « parent » de Twitch). */
const PARENTS = [...new Set([location.hostname, "kashiro143.github.io", "localhost", "127.0.0.1"])];

let uid = 0;

export interface LivePlayer {
  setMuted(muted: boolean): void;
  /** Lecture (true) ou pause (false) : un lecteur rangé hors de l'écran ne consomme rien. */
  setActive(active: boolean): void;
}

export function mountPlayer(slot: HTMLElement, channel: string, onLive: (live: boolean) => void, onError: () => void): LivePlayer {
  const id = `ctl-player-${++uid}`;
  slot.id = id;
  let p: EmbedPlayer | null = null;
  let muted = true;
  let active = true;
  let live: boolean | null = null;
  const report = (v: boolean) => {
    if (live === v) return;
    live = v;
    onLive(v);
  };
  loadEmbed()
    .then((T) => {
      p = new T(id, { channel, parent: PARENTS, width: "100%", height: "100%", muted: true, autoplay: true });
      p.addEventListener(T.ONLINE, () => report(true));
      p.addEventListener(T.OFFLINE, () => report(false));
      p.addEventListener(T.PLAYING, () => {
        report(true);
        p!.setMuted(muted);
        if (!muted) p!.setVolume(0.8);
        if (!active) p!.pause();
      });
      p.addEventListener(T.READY, () => {
        p!.setMuted(muted);
        if (!active) p!.pause();
      });
    })
    .catch(onError);
  return {
    setMuted(m) {
      muted = m;
      if (!p) return;
      p.setMuted(m);
      if (!m) p.setVolume(0.8);
    },
    setActive(a) {
      if (active === a) return;
      active = a;
      if (!p || !live) return;
      if (a) p.play();
      else p.pause();
    },
  };
}
