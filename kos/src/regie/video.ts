import { bouton, el } from "../app/dom";
import { siteUrl } from "../app/siteUrl";
import { serverNow } from "../relog/serverTime";
import { createVideoLayer } from "../relog/videoLayer";
import { DEFAULT_WIDTH, SOURCE_LABELS, VIDEO_SIZES, controlVideo, expectedPosition, parseVideoLink, setVideoLayout, setVideoTitle, setVolume, sourceOf, startVideo, stopVideo, watchVideo, watchVolume, type RoomVideo, type VideoStyle } from "../relog/watch";
import { cadreEcran, type Bloc } from "./ecran";

// Watch-party dans la régie : choisir la vidéo et sa place avant de lancer,
// puis la piloter pour tout le monde.

interface Place {
  cell: number;
  width: number;
  style: VideoStyle;
}
/** Même mémoire que la page Watch-party : les réglages suivent. */
const CLE = "kos.watch.layout";
function lirePlace(): Place {
  try {
    return { cell: 4, width: DEFAULT_WIDTH, style: "kos", ...JSON.parse(localStorage.getItem(CLE) || "{}") };
  } catch {
    return { cell: 4, width: DEFAULT_WIDTH, style: "kos" };
  }
}
function garderPlace(p: Place) {
  try {
    localStorage.setItem(CLE, JSON.stringify(p));
  } catch {
    /* stockage indisponible */
  }
}

const temps = (sec: number) => {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};

export interface Choisie {
  source: NonNullable<RoomVideo["source"]>;
  videoId: string;
  position: number;
}

/** Champ du lien, avec ce qui a été reconnu écrit dessous. */
function champLien(change: (v: Choisie | null) => void) {
  const i = el("input");
  i.placeholder = "Colle le lien de la vidéo";
  i.autocomplete = "off";
  i.setAttribute("aria-label", "Lien de la vidéo");
  const dit = el("p", "rg-etat");
  dit.setAttribute("role", "status");
  const lire = () => {
    const texte = i.value.trim();
    const r = texte ? parseVideoLink(texte) : null;
    const ok = !!r && !("error" in r);
    dit.dataset.ton = !r ? "" : ok ? "ok" : "bad";
    dit.textContent = !r ? "YouTube, Twitch (rediffusion ou clip), ou fichier vidéo." : "error" in r ? r.error : `${SOURCE_LABELS[r.source]} reconnu${r.start ? `, départ à ${temps(r.start)}` : ""}`;
    change(r && !("error" in r) ? { source: r.source, videoId: r.id, position: r.start } : null);
  };
  i.addEventListener("input", lire);
  return { el: el("div", "lien", "", i, dit), lire, vider: () => ((i.value = ""), lire()) };
}

const CASES = ["en haut à gauche", "en haut", "en haut à droite", "à gauche", "au centre", "à droite", "en bas à gauche", "en bas", "en bas à droite"];

function reglesPlace(change: (patch: Partial<Place>) => void) {
  const choix = <T,>(nom: string, liste: [T, string][], clic: (v: T) => void) => {
    const bs = liste.map(([v, t]) => {
      const b = el("button", "", t);
      b.type = "button";
      b.addEventListener("click", () => clic(v));
      return [v, b] as const;
    });
    const box = el("div", "choix", "", ...bs.map(([, b]) => b));
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", nom);
    return { ligne: el("div", "reglage", "", el("span", "", nom), box), box, poser: (v: T) => bs.forEach(([x, b]) => b.setAttribute("aria-pressed", String(x === v))) };
  };
  const style = choix<VideoStyle>("Cadre", [["kos", "K-OS"], ["plain", "Simple"]], (v) => change({ style: v }));
  const taille = choix<number>("Taille", VIDEO_SIZES.map((s) => [s.width, s.label]), (v) => change({ width: v }));
  const cases = choix<number>("Place", CASES.map((_, i) => [i, ""]), (v) => change({ cell: v }));
  cases.box.classList.add("cases9");
  [...cases.box.children].forEach((b, i) => b.setAttribute("aria-label", CASES[i]));
  return {
    el: el("div", "affichage", "", style.ligne, taille.ligne, cases.ligne),
    poser(p: Place) {
      style.poser(p.style);
      taille.poser(p.width);
      cases.poser(p.cell);
      cases.ligne.hidden = p.width >= 1920;
    },
  };
}

export interface PrepVideo extends Bloc {
  choisie(): (Choisie & Place) | null;
}

export function preparerVideo(change: () => void): PrepVideo {
  let place = lirePlace();
  let video: Choisie | null = null;
  const couche = el("div", "video");
  const layer = createVideoLayer(couche, { muted: true });
  // En pause sur la première image : la vraie vidéo, à sa vraie place.
  const montrer = () => layer.setVideo(video && { source: video.source, videoId: video.videoId, by: "", state: "paused", position: video.position, updatedAt: 0, ...place });
  const regles = reglesPlace((patch) => {
    place = { ...place, ...patch };
    garderPlace(place);
    regles.poser(place);
    montrer();
  });
  regles.poser(place);
  const lien = champLien((v) => {
    const pareil = v?.videoId === video?.videoId && v?.position === video?.position;
    video = v;
    if (!pareil) montrer();
    if (monte) change();
  });
  // Premier passage : seulement la phrase d'aide, la page n'est pas encore en place.
  let monte = false;
  lien.lire();
  monte = true;
  return {
    el: el("div", "", "", lien.el, cadreEcran("Aperçu de la vidéo sur les streams", couche), regles.el),
    choisie: () => video && { ...video, ...place },
    maj() {},
    stop: () => layer.destroy(),
  };
}

export interface CtxVideo {
  moi: string;
  /** Noms et participants, relus à chaque changement. */
  qui(): string[];
  nom(id: string): string;
  peut(id: string): boolean;
  dire(texte: string, ton?: "err"): void;
  ouvrir(href: string): void;
}

export function piloterVideo(party: string, ctx: CtxVideo): Bloc {
  let video: RoomVideo | null = null;
  let choisie: Choisie | null = null;
  let glisse = false;
  const refus = () => ctx.dire("Refusé : rejoins d'abord cette watch-party.", "err");
  const ou = () => (video ? expectedPosition(video, serverNow()) : 0);
  const aller = (state: RoomVideo["state"], s: number) => controlVideo(party, state, s).catch(refus);

  const couche = el("div", "video");
  const layer = createVideoLayer(couche, { muted: true, onError: (m) => ctx.dire(m, "err") });
  const titre = el("p", "titre-video");
  const lecture = bouton("", "primary", () => (video && sourceOf(video) === "twitch-clip" ? aller("playing", 0) : aller(video?.state === "playing" ? "paused" : "playing", ou())));
  const moins = bouton("Reculer de 10 s", "", () => aller(video!.state, ou() - 10));
  const plus = bouton("Avancer de 10 s", "", () => aller(video!.state, ou() + 10));
  const barre = el("input", "avance");
  barre.type = "range";
  barre.min = barre.value = "0";
  barre.setAttribute("aria-label", "Position dans la vidéo");
  const minutage = el("span", "minutage");
  barre.addEventListener("input", () => ((glisse = true), (minutage.textContent = `${temps(Number(barre.value))} sur ${temps(Number(barre.max))}`)));
  barre.addEventListener("change", () => ((glisse = false), video && aller(video.state, Number(barre.value))));
  const enlever = bouton("Enlever la vidéo", "", () => stopVideo(party).catch(refus));
  const avance = el("div", "rang", "", barre, minutage);
  const commandes = el("div", "", "", titre, el("div", "rang", "", lecture, moins, plus, enlever), avance);

  const regles = reglesPlace((patch) => {
    const p = { ...(video ? { cell: video.cell, width: video.width, style: video.style ?? "kos" } : lirePlace()), ...patch };
    garderPlace(p);
    regles.poser(p);
    if (video) setVideoLayout(party, patch).catch(refus);
  });
  const lien = champLien((v) => {
    choisie = v;
    lancer.disabled = !v;
  });
  const lancer = bouton("Lancer cette vidéo", "", async () => {
    if (!choisie) return;
    await startVideo(party, { ...choisie, ...lirePlace(), by: ctx.moi }).then(lien.vider, refus);
    lancer.disabled = !choisie;
  });
  lien.lire();

  // ---------- Son ----------
  const sons = el("div", "affichage");
  const volumes = new Map<string, { l: HTMLElement; stop: () => void }>();
  function majSons() {
    const qui = ctx.qui().filter(ctx.peut);
    for (const [id, v] of volumes) if (!qui.includes(id)) (v.stop(), v.l.remove(), volumes.delete(id));
    for (const id of qui) {
      if (volumes.has(id)) continue;
      const i = el("input");
      i.type = "range";
      i.step = "5";
      const o = el("output");
      i.addEventListener("input", () => (o.textContent = `${i.value} %`));
      i.addEventListener("change", () => setVolume(id, Number(i.value)).catch(refus));
      const l = el("label", "reglage", "", el("span", "", id === ctx.moi ? "Sur ton stream" : `Chez ${ctx.nom(id)}`), i, o);
      volumes.set(id, {
        l,
        stop: watchVolume(id, (v) => {
          if (id === ctx.moi) layer.setVolume(v);
          if (document.activeElement !== i) i.value = String(v);
          o.textContent = `${v} %`;
        }),
      });
      sons.append(l);
    }
  }
  const ecouter = el("input");
  ecouter.type = "checkbox";
  ecouter.addEventListener("change", () => layer.setMuted(!ecouter.checked));

  const copier = bouton("Copier le lien spectateur", "", async () => {
    const url = siteUrl(`voir.html?wp=${encodeURIComponent(party)}`);
    await navigator.clipboard.writeText(url).then(
      () => ctx.dire("Lien copié : ton ami regarde avec vous, sans compte."),
      () => ctx.dire("Copie impossible ici.", "err"),
    );
  });

  function peindre() {
    commandes.hidden = !video;
    const place = video ? { cell: video.cell, width: video.width, style: video.style ?? ("kos" as const) } : lirePlace();
    regles.poser(place);
    changer.querySelector("summary")!.textContent = video ? "Changer de vidéo" : "Choisir une vidéo";
    if (!video) return void ((changer.open = true));
    const clip = sourceOf(video) === "twitch-clip";
    titre.textContent = video.title || SOURCE_LABELS[sourceOf(video)];
    lecture.textContent = clip ? "Rejouer" : video.state === "playing" ? "Pause" : "Lecture";
    moins.hidden = plus.hidden = avance.hidden = clip;
  }
  const changer = el("details", "", "", el("summary"), lien.el, lancer);
  const stopVid = watchVideo(party, (v) => {
    if (v && !video) changer.open = false;
    video = v;
    layer.setVideo(v, v ? { name: ctx.nom(v.by) } : undefined);
    peindre();
  });
  const horloge = setInterval(() => {
    if (!video) return;
    const t = layer.time();
    const p = t.duration ? Math.min(t.current, t.duration) : ou();
    if (!glisse) {
      minutage.textContent = t.duration ? `${temps(p)} sur ${temps(t.duration)}` : temps(p);
      if (t.duration) barre.max = String(Math.floor(t.duration));
      barre.disabled = !t.duration;
      barre.value = String(Math.floor(p));
    }
    if (!video.title && t.title && video.by === ctx.moi) setVideoTitle(party, t.title).catch(() => {});
  }, 500);
  majSons();
  return {
    el: el("div", "", "",
      cadreEcran("La vidéo telle que les viewers la voient", couche),
      commandes,
      el("div", "sous", "", el("h3", "", "Son"), sons, el("label", "coche", "", ecouter, "L'écouter ici, dans le programme")),
      el("div", "sous", "", el("h3", "", "Place sur les streams"), regles.el),
      changer,
      el("div", "rang", "", copier, bouton("Ouvrir en grand", "", () => ctx.ouvrir("watch.html"))),
    ),
    maj: majSons,
    stop() {
      clearInterval(horloge);
      stopVid();
      volumes.forEach((v) => v.stop());
      layer.destroy();
    },
  };
}
