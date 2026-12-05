import { AVATARS, avatarUrl } from "./model";
import { smokeLayer } from "./smoke";
import { AVATAR_BODY, layerPlan, sample, type Layer, type Pose, type StagePlan, type Timeline, type TlAction } from "./timeline";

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
}

const STYLE = `
.tlv { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.tlv > canvas { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 500; pointer-events: none; }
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
.tlv.editable .tl-el { pointer-events: auto; cursor: grab; }
.tlv.editable .tl-el.sel { outline: 3px dashed #00d4ff; outline-offset: 4px; }
.tlv .cap { position: absolute; z-index: 600; max-width: 620px; padding: 14px 18px 12px; background: rgba(3, 8, 50, 0.92); color: #eef2ff; font: 600 26px/1.3 "Inter", "Segoe UI", sans-serif; opacity: 0; transform: translateY(10px); transition: opacity 0.25s, transform 0.25s; }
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

/** Hauteur de base d'un calque (avant la taille de l'image clé). */
export function layerHeight(l: Layer) {
  if (l.kind === "avatar") return l.width;
  if (l.kind === "image") return l.width * (l.ratio ?? 1);
  return Math.max(80, l.width * 0.3);
}

/** Boîte (écran) de la partie visible d'un calque à une pose donnée. */
export function layerBox(l: Layer, p: Pose) {
  const w = l.width * p.scale;
  const h = layerHeight(l) * p.scale;
  const left = p.x - w / 2;
  const top = p.y - h / 2;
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

  constructor(root: HTMLElement, opts: { editable?: boolean; mediaUrl?: (id: string) => Promise<string>; plan?: StagePlan | "all" } = {}) {
    this.mediaUrl = opts.mediaUrl;
    this.plan = opts.plan ?? "all";
    injectStyleOnce();
    this.root = root;
    root.classList.add("tlv");
    root.classList.toggle("editable", !!opts.editable);
    const canvas = document.createElement("canvas");
    root.appendChild(canvas);
    this.smoke = smokeLayer(canvas);
    this.cap = document.createElement("div");
    this.cap.className = "cap";
    this.cap.innerHTML = `<b></b><span></span>`;
    root.appendChild(this.cap);
  }

  /** (Re)construit les éléments d'une timeline. */
  load(tl: Timeline) {
    clearTimeout(this.mouthTimer);
    this.talking = false;
    this.tl = tl;
    for (const el of this.els.values()) el.remove();
    this.els.clear();
    tl.layers.forEach((l, i) => {
      if (this.plan !== "all" && layerPlan(l) !== this.plan) return;
      const el = document.createElement("div");
      el.className = "tl-el";
      el.dataset.id = l.id;
      el.style.zIndex = String(10 + i);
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

  layerEl(id: string) {
    return this.els.get(id);
  }

  render(t: number, live: LiveState) {
    for (const l of this.tl.layers) {
      const el = this.els.get(l.id);
      if (!el) continue;
      const p = sample(l, t);
      if (!p) {
        el.style.display = "none";
        continue;
      }
      el.style.display = "";
      const w = l.width;
      const h = layerHeight(l);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.opacity = String(p.opacity);
      el.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.rot}deg) scale(${p.scale}) translate(${-w / 2}px, ${-h / 2}px)`;
    }
    if (live.fx && this.lastT >= 0) {
      for (const a of this.tl.actions) {
        if (a.type === "smoke" && a.t > this.lastT && a.t <= t) this.puff(a);
      }
    }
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
      const w = l.width * p.scale;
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
