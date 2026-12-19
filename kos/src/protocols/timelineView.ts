import { AVATARS, avatarUrl } from "./model";
import { smokeLayer } from "./smoke";
import { killFx } from "./killFx";
import { crowdHeight, crowdLayout, type CrowdMember } from "./crowd";
import { beatPhase, grooveOffset, layerPose } from "./motions";
import { AVATAR_BODY, DEFAULT_BPM, layerPlan, sample, type Layer, type Pose, type StagePlan, type Timeline, type TlAction } from "./timeline";

// Rendu d'une timeline dans un écran 1920 × 1080 (DOM). Utilisé tel quel par
// l'overlay OBS et par l'aperçu du studio : ce qu'on voit dans l'éditeur est
// ce qui passe en live.

export interface LiveState {
  /** Une voix est en cours : bouches qui bougent, bulle. */
  talking: boolean;
  caption?: { who: string; text: string } | null;
  /** Jouer les fumigènes quand le temps franchit leur action (pas en déplaçant la tête de lecture). */
  fx?: boolean;
  /** Temps réel depuis le début de la scène (mouvements en boucle) ; défaut = t. */
  realMs?: number;
  /** Tempo des mouvements en boucle (musique) ; défaut = BPM de la scène. */
  bpm?: number;
}

const STYLE = `
.tlv { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.tlv > canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 50000; pointer-events: none; }
.tlv .tl-el { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform, opacity; }
.tlv .tl-el .in { position: absolute; inset: 0; transform-origin: 50% 100%; }
.tlv .tl-el img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; -webkit-user-drag: none; user-select: none; }
.tlv .tl-el.flip img { transform: scaleX(-1); }
.tlv .tl-el img.talk { opacity: 0; }
.tlv .tl-el.mouth img.talk { opacity: 1; }
.tlv .tl-el.mouth img.idle { opacity: 0; }
.tlv .tl-el.speaking .in { animation: tlv-bob 0.42s ease-in-out infinite alternate; }
@keyframes tlv-bob { from { transform: translateY(0) rotate(-0.6deg); } to { transform: translateY(-6px) rotate(0.6deg); } }
.tlv .tl-el .txt { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; font: 700 64px/1.15 "Inter", "Segoe UI", sans-serif; color: #fff; text-shadow: 0 3px 0 #000, 0 0 18px rgba(0, 212, 255, 0.6); white-space: pre-wrap; }
.tlv .tl-el .cm { position: absolute; transform-origin: 50% 100%; }
.tlv .tl-el .cm img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.tlv .tl-el .cm.flip img { transform: scaleX(-1); }
.tlv .tl-el.light .in { mix-blend-mode: screen; }
.tlv .tl-el.light.dark .in { mix-blend-mode: normal; background: #000; }
.tlv .tl-el.light.beam .in { clip-path: polygon(50% 0, 100% 100%, 0 100%); }
.tlv .tl-el .frame { position: absolute; inset: 0; border: 4px dashed rgba(255, 255, 255, 0.75); background: rgba(255, 255, 255, 0.06); }
.tlv .tl-el .frame b { position: absolute; left: 8px; top: 6px; font: 700 28px "Inter", "Segoe UI", sans-serif; color: #fff; text-shadow: 0 2px 0 #000; }
.tlv .tl-el.camera .frame { border-color: #00d4ff; background: none; }
.tlv .tl-el.camera .frame b { color: #00d4ff; }
.tlv.editable .tl-el { pointer-events: auto; cursor: grab; }
.tlv.editable .tl-el.camera, .tlv.editable .tl-el.light.wash, .tlv.editable .tl-el.light.dark, .tlv.editable .tl-el.light.flash { pointer-events: none; }
.tlv.editable .tl-el.camera .frame b { pointer-events: auto; cursor: grab; background: rgba(0, 0, 0, 0.6); padding: 2px 8px; }
.tlv.editable .tl-el.sel { outline: 3px dashed #00d4ff; outline-offset: 4px; }
.tlv .cap { position: absolute; z-index: 50001; max-width: 620px; padding: 14px 18px 12px; background: rgba(3, 8, 50, 0.92); color: #eef2ff; font: 600 26px/1.3 "Inter", "Segoe UI", sans-serif; opacity: 0; transform: translateY(10px); transition: opacity 0.25s, transform 0.25s; }
.tlv .cap::after { content: ""; position: absolute; inset: 5px -5px -5px 5px; border: 2px solid rgba(0, 212, 255, 0.75); border-left: 0; border-top: 0; }
.tlv .cap.on { opacity: 1; transform: none; }
.tlv .cap b { position: absolute; left: 0; top: -22px; background: #000; color: #fff; font: 400 13px "MADE Outer Sans Alt", "Michroma", sans-serif; letter-spacing: 3px; padding: 4px 12px; text-transform: uppercase; }
`;

function injectStyleOnce() {
  if (document.getElementById("tlv-style")) return;
  const s = document.createElement("style");
  s.id = "tlv-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

export const fullScreen = (l: Layer) => l.kind === "camera" || (l.kind === "light" && (l.light?.type === "wash" || l.light?.type === "dark" || l.light?.type === "flash"));

/** Largeur de base d'un calque (avant la taille de l'image clé). */
export function layerWidth(l: Layer) {
  if (fullScreen(l)) return 1920;
  if (l.kind === "light" && l.light?.type === "beam") return 2 * l.light.length * Math.tan((l.light.spread * Math.PI) / 360);
  return l.width;
}

/** Hauteur de base d'un calque (avant la taille de l'image clé). */
export function layerHeight(l: Layer) {
  if (fullScreen(l)) return 1080;
  if (l.kind === "avatar") return l.width;
  if (l.kind === "image") return l.width * (l.ratio ?? 1);
  if (l.kind === "obs") return l.width * (l.ratio ?? 9 / 16);
  if (l.kind === "crowd") return crowdHeight(l.width);
  if (l.kind === "light") return l.light?.type === "beam" ? l.light.length : l.width * 0.35;
  return Math.max(80, l.width * 0.3);
}

/** Point d'ancrage vertical de la pose (0 = haut : le faisceau part de son point de départ). */
export const anchorY = (l: Layer) => (l.kind === "light" && l.light?.type === "beam" ? 0 : 0.5);

/** Ordre d'empilement : plan fond, cadres OBS (le vtuber), devant, écran ; les lumières au-dessus. */
function zOf(l: Layer, i: number) {
  if (l.kind === "camera") return 40000;
  if (l.kind === "obs") return 10000 + i;
  const base = { fond: 0, devant: 20000, ecran: 30000 }[layerPlan(l)];
  if (l.kind !== "light") return base + 10 + i;
  return base + (l.light?.type === "dark" ? 3000 : 6000) + i;
}

/** Fond de l'élément lumière selon sa sorte. */
function lightBackground(l: Layer): string {
  const c = l.light?.color ?? "#ffffff";
  switch (l.light?.type) {
    case "beam":
      return `linear-gradient(to bottom, ${c} 0%, ${c}aa 35%, ${c}00 100%)`;
    case "spot":
      return `radial-gradient(ellipse at center, ${c} 0%, ${c}88 40%, ${c}00 70%)`;
    case "wash":
    case "flash":
      return c;
    default:
      return "#000";
  }
}

/** Boîte (écran) de la partie visible d'un calque à une pose donnée. */
export function layerBox(l: Layer, p: Pose) {
  const w = layerWidth(l) * p.scale;
  const h = layerHeight(l) * p.scale;
  const left = p.x - w / 2;
  const top = p.y - h * anchorY(l);
  if (l.kind !== "avatar") return { left, top, right: left + w, bottom: top + h };
  const bl = l.flip ? 1 - AVATAR_BODY.r : AVATAR_BODY.l;
  const br = l.flip ? 1 - AVATAR_BODY.l : AVATAR_BODY.r;
  return { left: left + w * bl, top: top + h * AVATAR_BODY.t, right: left + w * br, bottom: top + h * AVATAR_BODY.b };
}

/** Zone couverte par un fumigène : l'élément visé, ou sa zone libre. */
export function smokeBox(tl: Timeline, a: Extract<TlAction, { type: "smoke" }>) {
  const l = a.layer ? tl.layers.find((q) => q.id === a.layer) : undefined;
  const p = l && (sample(l, a.t + 400) ?? sample(l, a.t));
  if (l && p) return layerBox(l, p);
  return { left: a.x - a.w / 2, top: a.y - a.h / 2, right: a.x + a.w / 2, bottom: a.y + a.h / 2 };
}

export class TimelineView {
  readonly root: HTMLElement;
  private smoke;
  private kill;
  private els = new Map<string, HTMLElement>();
  private cap: HTMLElement;
  private tl: Timeline = { length: 0, layers: [], actions: [] };
  private lastT = -1;
  private talking = false;
  private mouthTimer: ReturnType<typeof setTimeout> | undefined;
  /** Adresse d'une image importée (id du média → image). */
  private mediaUrl?: (id: string) => Promise<string>;
  /** Plan dessiné (overlay) ; "all" = tous empilés (studio). */
  private plan: StagePlan | "all";
  private editable: boolean;
  /** Cookies de chaque foule (id du calque → membres et leurs éléments). */
  private crowds = new Map<string, { members: CrowdMember[]; els: HTMLElement[] }>();
  /** « Voir par la caméra » (studio) : pose du Club appliquée aux plans fond et devant. */
  private club: Pose | null = null;

  constructor(root: HTMLElement, opts: { editable?: boolean; mediaUrl?: (id: string) => Promise<string>; plan?: StagePlan | "all" } = {}) {
    this.mediaUrl = opts.mediaUrl;
    this.plan = opts.plan ?? "all";
    this.editable = !!opts.editable;
    injectStyleOnce();
    this.root = root;
    root.classList.add("tlv");
    root.classList.toggle("editable", !!opts.editable);
    const canvas = document.createElement("canvas");
    root.appendChild(canvas);
    this.smoke = smokeLayer(canvas);
    this.kill = killFx(root);
    this.cap = document.createElement("div");
    this.cap.className = "cap";
    this.cap.innerHTML = `<b></b><span></span>`;
    root.appendChild(this.cap);
  }

  /** (Re)construit les éléments d'une timeline. */
  load(tl: Timeline) {
    clearTimeout(this.mouthTimer);
    this.talking = false;
    this.kill.clear();
    this.tl = tl;
    for (const el of this.els.values()) el.remove();
    this.els.clear();
    this.crowds.clear();
    tl.layers.forEach((l, i) => {
      // Sources OBS et caméra : cadres repères, seulement dans le studio.
      if ((l.kind === "obs" || l.kind === "camera") && !this.editable) return;
      if (this.plan !== "all" && (layerPlan(l) !== this.plan || l.kind === "obs" || l.kind === "camera")) return;
      const el = document.createElement("div");
      el.className = "tl-el";
      el.dataset.id = l.id;
      el.style.zIndex = String(zOf(l, i));
      const inner = document.createElement("div");
      inner.className = "in";
      if (l.kind === "avatar") {
        const av = AVATARS[l.src ?? ""] ?? AVATARS["cookie-sub"];
        for (const [cls, src] of [["idle", av.idle], ["talk", av.talk]] as const) {
          const img = document.createElement("img");
          img.className = cls;
          img.alt = "";
          img.draggable = false;
          img.src = avatarUrl(src);
          inner.appendChild(img);
        }
      } else if (l.kind === "image") {
        const img = document.createElement("img");
        img.alt = "";
        img.draggable = false;
        if (l.src) this.mediaUrl?.(l.src).then((u) => u && (img.src = u));
        inner.appendChild(img);
      } else if (l.kind === "crowd" && l.crowd) {
        const members = crowdLayout(l.crowd, l.width);
        const els = members.map((m) => {
          const av = AVATARS[m.avatar] ?? AVATARS["cookie-sub"];
          const d = document.createElement("div");
          d.className = m.flip ? "cm flip" : "cm";
          const size = m.scale * l.width;
          Object.assign(d.style, { width: `${size}px`, height: `${size}px`, left: `${l.width / 2 + m.x - size / 2}px`, top: `${layerHeight(l) / 2 + m.y - size / 2}px` });
          if (m.shade > 0) d.style.filter = `brightness(${1 - m.shade})`;
          const img = document.createElement("img");
          img.alt = "";
          img.draggable = false;
          img.src = avatarUrl(av.idle);
          d.appendChild(img);
          inner.appendChild(d);
          return d;
        });
        this.crowds.set(l.id, { members, els });
      } else if (l.kind === "light") {
        el.classList.add("light", l.light?.type ?? "beam");
        inner.style.background = lightBackground(l);
      } else if (l.kind === "obs" || l.kind === "camera") {
        el.classList.add(l.kind);
        const f = document.createElement("div");
        f.className = "frame";
        const b = document.createElement("b");
        b.textContent = l.kind === "camera" ? "🎥 Caméra" : `▣ ${l.obs?.source || "Source OBS"}`;
        f.appendChild(b);
        inner.appendChild(f);
      } else {
        const t = document.createElement("div");
        t.className = "txt";
        t.textContent = l.text ?? "";
        if (l.color) t.style.color = l.color;
        inner.appendChild(t);
      }
      el.appendChild(inner);
      el.classList.toggle("flip", !!l.flip);
      this.root.insertBefore(el, this.root.firstChild);
      this.els.set(l.id, el);
    });
    this.lastT = -1;
  }

  setClubPose(p: Pose | null) {
    this.club = p;
  }

  layerEl(id: string) {
    return this.els.get(id);
  }

  render(t: number, live: LiveState) {
    const real = live.realMs ?? t;
    const bpm = live.bpm ?? this.tl.bpm ?? DEFAULT_BPM;
    for (const l of this.tl.layers) {
      const el = this.els.get(l.id);
      if (!el) continue;
      // Foule : le mouvement en boucle s'applique à chaque cookie, pas au bloc.
      // Flash « battre » : stroboscope au lieu d'une pulsation de taille.
      const strobe = l.kind === "light" && l.light?.type === "flash" && l.groove?.kind === "pulse";
      let p = l.kind === "crowd" || strobe || l.kind === "camera" ? sample(l, t) : layerPose(l, t, real, bpm);
      // Voile, noir, flash : tout l'écran, quelle que soit la pose (seule l'opacité compte).
      if (p && fullScreen(l) && l.kind !== "camera") p = { x: 960, y: 540, scale: 1, rot: 0, opacity: p.opacity };
      if (!p || (this.club && l.kind === "camera")) {
        el.style.display = "none";
        continue;
      }
      el.style.display = "";
      const w = layerWidth(l);
      const c = this.club && (l.kind === "obs" || layerPlan(l) !== "ecran") ? this.club : null;
      const clubT = c ? `translate(${c.x}px, ${c.y}px) rotate(${c.rot}deg) scale(${c.scale}) translate(-960px, -540px) ` : "";
      const h = layerHeight(l);
      let opacity = p.opacity;
      if (l.kind === "light") opacity *= l.light?.intensity ?? 1;
      if (strobe && l.groove) {
        const b = beatPhase(real, bpm, l.groove.mult);
        opacity *= b - Math.floor(b) < 0.12 ? 1 : 0;
      }
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.opacity = String(opacity);
      el.style.transform = `${clubT}translate(${p.x}px, ${p.y}px) rotate(${p.rot}deg) scale(${p.scale}) translate(${-w / 2}px, ${-h * anchorY(l)}px)`;
      const crowd = this.crowds.get(l.id);
      if (crowd && l.groove) {
        const beats = beatPhase(real, bpm, l.groove.mult);
        crowd.members.forEach((m, i) => {
          const o = grooveOffset(l.groove!, beats, m);
          crowd.els[i].style.transform = `translate(${o.dx}px, ${o.dy}px) rotate(${o.drot}deg) scale(${1 + o.dscale})`;
        });
      }
    }
    if (live.fx && this.lastT >= 0) {
      // Mode en boucle : le temps repart à 0, les fumigènes du début rejouent.
      const from = t < this.lastT ? -1 : this.lastT;
      for (const a of this.tl.actions) {
        if (a.type === "smoke" && a.t > from && a.t <= t) this.puff(a);
      }
    }
    if (this.plan === "all" || live.fx) this.kill.render(this.tl.actions, t, real, live.talking);
    this.lastT = t;
    this.setTalking(live.talking);
    this.setCaption(t, live.caption ?? null);
  }

  /** Joue un fumigène (aussi utilisé par le bouton « Essayer » du studio). */
  puff(a: Extract<TlAction, { type: "smoke" }>) {
    const b = smokeBox(this.tl, a);
    this.smoke.puff(Math.max(0, b.left), Math.max(0, b.top), Math.min(1920, b.right), Math.min(1080, b.bottom), a);
  }

  clearSmoke() {
    this.smoke.clear();
  }

  private setTalking(on: boolean) {
    if (on === this.talking) return;
    this.talking = on;
    clearTimeout(this.mouthTimer);
    const talkers = this.tl.layers.filter((l) => l.talk).map((l) => this.els.get(l.id)).filter((e): e is HTMLElement => !!e);
    for (const el of talkers) el.classList.toggle("speaking", on);
    if (!on) {
      for (const el of talkers) el.classList.remove("mouth");
      return;
    }
    // Bouche qui s'ouvre et se ferme à un rythme de syllabes, un peu irrégulier.
    const flap = () => {
      for (const el of talkers) el.classList.toggle("mouth");
      this.mouthTimer = setTimeout(flap, 85 + Math.random() * 120);
    };
    flap();
  }

  private setCaption(t: number, c: { who: string; text: string } | null) {
    if (!c || !c.text) {
      this.cap.classList.remove("on");
      return;
    }
    const l = this.tl.layers.find((q) => q.talk) ?? this.tl.layers[0];
    const p = l && sample(l, t);
    if (l && p) {
      const w = layerWidth(l) * p.scale;
      Object.assign(this.cap.style, {
        left: `${Math.max(20, Math.min(1920 - 660, p.x + w * 0.32))}px`,
        top: `${Math.max(40, Math.min(1000, p.y - layerHeight(l) * p.scale * 0.4))}px`,
      });
    } else Object.assign(this.cap.style, { left: "650px", top: "120px" });
    this.cap.querySelector("b")!.textContent = c.who || "Transmission";
    this.cap.querySelector("span")!.textContent = c.text;
    this.cap.classList.add("on");
  }

  clear() {
    this.load({ length: 0, layers: [], actions: [] });
    this.setTalking(false);
    this.cap.classList.remove("on");
  }
}
