import { watchActors } from "../registry";
import { serverNow } from "../relog/serverTime";
import { watchVisu } from "./data";
import { placer, position, type EtatVisu } from "./model";

// Ce que le Visualiseur montre sur le stream : une vidéo ou une image du PC,
// servie par le programme sur ce PC. Aucun texte, sauf « K-OS » dans l'onglet
// du cadre A. Quand une vidéo finit, elle se ferme d'elle-même (secours si le
// programme ne l'a pas déjà retirée).

export const VISU_HOTE = "http://localhost:5274";

const ECART_S = 1;
const ANIM_MS = 250;

const CSS = `
.visu-win { position: absolute; transform-origin: center; transform: scaleY(.02); opacity: 0;
  transition: transform ${ANIM_MS}ms cubic-bezier(.2,.8,.2,1), opacity ${ANIM_MS}ms; }
.visu-win.on { transform: none; opacity: 1; }
.visu-media { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
.visu-win .v-line { position: absolute; inset: 0; translate: calc(10px * var(--k)) calc(10px * var(--k));
  border: calc(3px * var(--k)) solid var(--c); z-index: -1; }
.visu-win .v-tab { position: absolute; left: 0; top: calc(-34px * var(--k)); height: calc(34px * var(--k));
  padding: 0 calc(52px * var(--k)) 0 calc(18px * var(--k)); background: #000; color: #c4cdf3;
  font: 400 calc(16px * var(--k)) "MADE Outer Sans Alt", "MADE Outer Sans", Michroma, sans-serif; letter-spacing: calc(4px * var(--k));
  display: flex; align-items: center; gap: calc(12px * var(--k)); white-space: nowrap;
  clip-path: polygon(0 0, calc(100% - 28px * var(--k)) 0, 100% 100%, 0 100%); }
.visu-win .v-pw { width: calc(16px * var(--k)); height: calc(16px * var(--k)); box-sizing: border-box;
  border: calc(3px * var(--k)) solid var(--c); border-top-color: transparent; border-radius: 50%; position: relative; }
.visu-win .v-pw::after { content: ""; position: absolute; left: 50%; top: calc(-7px * var(--k)); width: calc(3px * var(--k));
  height: calc(12px * var(--k)); background: var(--c); translate: -50% 0; }
.visu-win .v-k { position: absolute; width: calc(36px * var(--k)); height: calc(36px * var(--k)); box-sizing: border-box;
  border: calc(4px * var(--k)) solid var(--c); }
.visu-win .v-k.tl { left: calc(-12px * var(--k)); top: calc(-12px * var(--k)); border-right: 0; border-bottom: 0; }
.visu-win .v-k.br { right: calc(-12px * var(--k)); bottom: calc(-12px * var(--k)); border-left: 0; border-top: 0; }
.visu-win .v-hatch { position: absolute; right: 0; top: calc(-22px * var(--k)); width: calc(68px * var(--k)); height: calc(12px * var(--k));
  background: repeating-linear-gradient(-60deg, var(--c) 0 calc(4px * var(--k)), transparent calc(4px * var(--k)) calc(10px * var(--k))); }
.visu-win.full .v-line, .visu-win.full .v-tab, .visu-win.full .v-k, .visu-win.full .v-hatch { display: none; }
`;

let styleMis = false;
function mettreStyle() {
  if (styleMis) return;
  styleMis = true;
  const police = document.createElement("link");
  police.rel = "stylesheet";
  police.href = "https://fonts.googleapis.com/css2?family=Michroma&display=swap";
  document.head.appendChild(police);
  const s = document.createElement("style");
  s.textContent = CSS;
  document.head.appendChild(s);
}

interface Montre {
  cle: string;
  id: string;
  win: HTMLDivElement;
  media: HTMLVideoElement | HTMLImageElement;
  pret: boolean;
}

export function mountVisuDisplay(
  root: HTMLElement,
  membre: string,
  opts: {
    actif(on: boolean): void;
    watch?: (cb: (e: EtatVisu | null) => void) => () => void;
    /** Aperçu de la page : le son seulement si on veut l'écouter ici. */
    ecouter?: () => boolean;
  },
): { setCoupe(on: boolean): void; maj(): void; media(): HTMLVideoElement | HTMLImageElement | null; destroy(): void } {
  mettreStyle();
  Object.assign(root.style, { pointerEvents: "none", overflow: "hidden" });
  root.style.setProperty("--c", "#00d4ff");

  let etat: EtatVisu | null = null;
  let montre: Montre | null = null;
  let coupe = false;
  let actifDit = false;
  /** Vidéo finie ici : on ne la rouvre pas tant que l'état ne change pas. */
  let finie: string | null = null;

  const cleDe = (e: EtatVisu) => `${e.id}:${e.genre}`;
  const dire = (on: boolean) => {
    if (on === actifDit) return;
    actifDit = on;
    opts.actif(on);
  };

  function ratio(m: Montre): number {
    const el = m.media;
    const w = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const h = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    return w > 0 && h > 0 ? w / h : 16 / 9;
  }

  function placerMaintenant() {
    if (!montre || !etat) return;
    const H = root.clientHeight || 1080, W = root.clientWidth || 1920;
    root.style.setProperty("--k", String(H / 1080));
    const p = placer(etat, ratio(montre), W, H);
    Object.assign(montre.win.style, { left: `${p.left}px`, top: `${p.top}px`, width: `${p.w}px`, height: `${p.h}px` });
    const plein = etat.width >= 1920;
    montre.win.classList.toggle("full", plein);
    montre.win.classList.toggle("a", etat.cadre === "fenetre");
    montre.win.classList.toggle("b", etat.cadre === "coins");
    for (const el of montre.win.querySelectorAll<HTMLElement>(".v-line, .v-tab")) el.style.display = etat.cadre === "fenetre" ? "" : "none";
    for (const el of montre.win.querySelectorAll<HTMLElement>(".v-k, .v-hatch")) el.style.display = etat.cadre === "coins" ? "" : "none";
  }

  function synchroniser() {
    if (!montre || !etat || !montre.pret) return;
    const v = montre.media;
    if (!(v instanceof HTMLVideoElement)) return;
    if (coupe) {
      v.muted = true;
      if (!v.paused) v.pause();
      return;
    }
    v.volume = Math.min(1, Math.max(0, etat.volume / 100));
    v.muted = opts.ecouter ? !opts.ecouter() : false;
    const cible = position(etat, serverNow());
    if (Number.isFinite(v.duration) && cible >= v.duration) {
      finie = `${etat.id}:${etat.updatedAt}`;
      fermer();
      return;
    }
    if (Math.abs(v.currentTime - cible) > ECART_S) v.currentTime = cible;
    if (etat.state === "playing") {
      if (v.paused) v.play().catch(() => {});
    } else if (!v.paused) v.pause();
  }

  function fermer() {
    const m = montre;
    if (!m) return;
    montre = null;
    if (m.media instanceof HTMLVideoElement) {
      m.media.pause();
      m.media.muted = true;
    }
    m.win.classList.remove("on");
    setTimeout(() => {
      if (m.media instanceof HTMLVideoElement) {
        m.media.removeAttribute("src");
        m.media.load();
      }
      m.win.remove();
    }, ANIM_MS);
    dire(false);
  }

  function ouvrir(e: EtatVisu) {
    const win = document.createElement("div");
    win.className = "visu-win";
    win.innerHTML =
      '<div class="v-line"></div><div class="v-tab"><span class="v-pw"></span>K-OS</div>' +
      '<span class="v-k tl"></span><span class="v-k br"></span><span class="v-hatch"></span>';
    const src = `${VISU_HOTE}/visu/${e.id}`;
    let media: HTMLVideoElement | HTMLImageElement;
    if (e.genre === "video") {
      const v = document.createElement("video");
      v.playsInline = true;
      v.preload = "auto";
      v.muted = true;
      media = v;
    } else {
      media = document.createElement("img");
      media.alt = "";
    }
    media.className = "visu-media";
    win.prepend(media);
    win.style.visibility = "hidden";
    root.appendChild(win);
    const m: Montre = { cle: cleDe(e), id: e.id, win, media, pret: false };
    montre = m;

    const pret = () => {
      if (montre !== m || m.pret) return;
      m.pret = true;
      placerMaintenant();
      win.style.visibility = "";
      requestAnimationFrame(() => win.classList.add("on"));
      dire(true);
      synchroniser();
    };
    media.addEventListener("error", () => {
      if (montre === m) {
        montre = null;
        win.remove();
        dire(false);
      }
    });
    if (media instanceof HTMLVideoElement) {
      media.addEventListener("loadedmetadata", pret);
      media.addEventListener("ended", () => {
        if (montre !== m || !etat) return;
        finie = `${etat.id}:${etat.updatedAt}`;
        fermer();
      });
    } else media.addEventListener("load", pret);
    media.src = src;
  }

  function appliquer(e: EtatVisu | null) {
    etat = e;
    if (!e) {
      finie = null;
      fermer();
      return;
    }
    if (finie && finie === `${e.id}:${e.updatedAt}`) return;
    finie = null;
    if (!montre || montre.cle !== cleDe(e)) {
      fermer();
      ouvrir(e);
      return;
    }
    placerMaintenant();
    synchroniser();
  }

  const offEtat = (opts.watch ?? ((cb) => watchVisu(membre, cb)))(appliquer);
  const offCouleur = watchActors((actors) => {
    const c = actors[membre]?.color;
    root.style.setProperty("--c", c || "#00d4ff");
  });
  const resize = new ResizeObserver(placerMaintenant);
  resize.observe(root);
  const minuteur = setInterval(synchroniser, 2000);

  return {
    setCoupe(on: boolean) {
      coupe = on;
      root.style.visibility = on ? "hidden" : "";
      synchroniser();
    },
    maj: synchroniser,
    media: () => montre?.media ?? null,
    destroy() {
      offEtat();
      offCouleur();
      resize.disconnect();
      clearInterval(minuteur);
      fermer();
    },
  };
}
