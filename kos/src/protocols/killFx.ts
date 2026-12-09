import { KILL_IMPACT_MS, KILL_MS, type TlAction } from "./timeline";

// Kill effect (redeem « Tir ») : bandeau façon FPS, ou tir surchargé
// (charge, silence, impact, annihilation). Le dessin ne dépend que du temps
// local lt = t - a.t : un overlay qui se reconnecte reprend au bon endroit.

type Kill = Extract<TlAction, { type: "kill" }>;

const CSS = `
.kfx { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; pointer-events: none; overflow: hidden; z-index: 50002; font-family: Oxanium, "Segoe UI", sans-serif; color: #eef2ff; }
.editable .kfx { z-index: 44000; }
.kfx > div, .kfx > svg { position: absolute; will-change: transform, opacity; }
.kfx .feed { right: 58px; top: 64px; display: flex; align-items: center; gap: 14px; padding: 10px 20px; background: rgba(3, 8, 50, 0.9); border-left: 5px solid #00d4ff; box-shadow: 0 0 20px rgba(0, 212, 255, 0.45); font-size: 26px; font-weight: 600; letter-spacing: 0.04em; white-space: nowrap; }
.kfx .feed .s { color: #00d4ff; }
.kfx .feed .t { color: #ff5470; text-decoration: line-through; }
.kfx .feed .d, .kfx .feed .z { font: 18px "Share Tech Mono", monospace; color: #c4cdf3; }
.kfx .feed .z { color: #ffcc33; letter-spacing: 0.1em; }
.kfx .feed svg { width: 50px; height: 25px; }
.kfx .feed.gold { border-left-color: #ffcc33; box-shadow: 0 0 26px rgba(255, 204, 51, 0.5); }
.kfx .hit, .kfx .white, .kfx .dim { inset: 0; }
.kfx .hit { background: #fff; }
.kfx .white { background: #f3eeff; }
.kfx .dim { background: radial-gradient(circle at 50% 50%, rgba(60, 20, 120, 0.2) 0 8%, rgba(2, 2, 20, 0.94) 55%); }
.kfx .p { left: 958px; top: 538px; width: 8px; height: 8px; border-radius: 50%; background: #c9b6ff; box-shadow: 0 0 14px #7a5aff; }
.kfx .ret { left: 850px; top: 430px; width: 220px; height: 220px; }
.kfx .ret .ring { position: absolute; inset: 0; border: 3px solid #b89cff; border-radius: 50%; box-shadow: 0 0 20px #7a5aff, inset 0 0 20px #7a5aff; }
.kfx .ret .ring2 { position: absolute; inset: -46px; border: 3px dashed rgba(184, 156, 255, 0.6); border-radius: 50%; }
.kfx .tag { left: 1120px; top: 330px; font-size: 34px; font-weight: 700; white-space: nowrap; }
.kfx .tag b { color: #ff5470; }
.kfx .tag small { display: block; font: 20px "Share Tech Mono", monospace; color: #b89cff; letter-spacing: 0.2em; }
.kfx .line { left: 120px; right: 120px; top: 190px; text-align: center; font-family: Michroma, sans-serif; font-size: 40px; letter-spacing: 0.35em; color: #d9ccff; text-shadow: 0 0 20px #7a5aff; text-transform: uppercase; overflow-wrap: anywhere; }
.kfx .core { left: 944px; top: 524px; width: 32px; height: 32px; border-radius: 50%; background: #fff; box-shadow: 0 0 50px 20px #b89cff, 0 0 160px 90px rgba(122, 90, 255, 0.6); }
.kfx .dome { left: 900px; top: 480px; width: 120px; height: 120px; border-radius: 50%; background: radial-gradient(circle, #fff 0 20%, #c9b6ff 35%, #7a5aff 55%, rgba(60, 20, 160, 0) 70%); }
.kfx .wave { left: 920px; top: 500px; width: 80px; height: 80px; border-radius: 50%; border: 5px solid #e6dcff; box-sizing: border-box; }
.kfx .cracks { left: 0; top: 0; width: 1920px; height: 1080px; }
.kfx .stamp { left: 0; right: 0; top: 740px; text-align: center; }
.kfx .stamp .big { font-family: Michroma, sans-serif; font-size: 80px; letter-spacing: 0.25em; color: #fff; text-shadow: 0 0 20px #b89cff, 0 0 50px #7a5aff; }
.kfx .stamp .sub { font: 26px "Share Tech Mono", monospace; letter-spacing: 0.2em; color: #c4cdf3; }
`;

const GUN = `<svg viewBox="0 0 28 14"><path d="M1 5h18l3-3h4v4h-4l-2 2h-6l-2 5H8l1-5H1z" fill="#eef2ff"/></svg>`;
const CRACKS = `<svg class="cracks" viewBox="0 0 160 90" preserveAspectRatio="none" fill="none" stroke="#efe8ff" stroke-width=".35"><path d="M80 45 L96 30 L104 32 L122 12 L131 0"/><path d="M80 45 L66 31 L58 33 L40 10"/><path d="M80 45 L101 52 L118 50 L160 64"/><path d="M80 45 L72 60 L76 72 L64 90"/><path d="M80 45 L55 49 L38 46 L0 56"/><path d="M96 30 L101 22"/><path d="M58 33 L50 38"/><path d="M118 50 L124 58"/><path d="M72 60 L62 64"/></svg>`;

const PARTS = 40;
const CHARGE_MS = 3000;
const OUT_MS = 1200;

const clamp01 = (k: number) => Math.max(0, Math.min(1, k));
const easeOut = (k: number) => 1 - Math.pow(1 - clamp01(k), 3);
const easeIn = (k: number) => Math.pow(clamp01(k), 2);
/** Hasard fixe par particule (même dessin à chaque image). */
const rnd = (i: number, s: number) => {
  const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

function injectCss() {
  if (document.getElementById("kfx-style")) return;
  const s = document.createElement("style");
  s.id = "kfx-style";
  s.textContent = CSS;
  document.head.appendChild(s);
}

function div(cls: string, html = "") {
  const d = document.createElement("div");
  d.className = cls;
  d.innerHTML = html;
  return d;
}

function span(cls: string, text: string) {
  const s = document.createElement("span");
  s.className = cls;
  s.textContent = text;
  return s;
}

/** Bandeau : tireur, arme, cible barrée, puis un texte à droite. */
function feedEl(a: Kill, gold: boolean) {
  const f = div(gold ? "feed gold" : "feed");
  f.append(span("s", a.shooter));
  if (gold) f.append(span("z", "⚡ SURCHARGÉ"));
  else f.insertAdjacentHTML("beforeend", GUN);
  f.append(span("t", a.target));
  if (!gold) f.append(span("d", `${a.duration} s`));
  return f;
}

interface Built {
  box: HTMLElement;
  key: string;
  parts: HTMLElement[];
  q: (cls: string) => HTMLElement;
}

function build(a: Kill): Built {
  const box = div("kfx");
  const parts: HTMLElement[] = [];
  if (a.variant === "feed") {
    box.append(div("hit"), feedEl(a, false));
  } else {
    box.append(div("dim"));
    for (let i = 0; i < PARTS; i++) {
      const p = div("p");
      parts.push(p);
      box.append(p);
    }
    const line = div("line");
    line.textContent = a.cry;
    const tag = div("tag");
    tag.innerHTML = `<small>⌁ SURCHARGE ⌁</small>⌖ <b></b>`;
    tag.querySelector("b")!.textContent = a.target;
    const stamp = div("stamp", `<div class="big">ANNIHILÉ·E</div><div class="sub"></div>`);
    stamp.querySelector(".sub")!.textContent = `par ${a.shooter}`;
    box.append(line, div("ret", `<div class="ring2"></div><div class="ring"></div>`), tag, div("core"), div("dome"), div("white"), div("wave"));
    box.insertAdjacentHTML("beforeend", CRACKS);
    box.append(stamp, feedEl(a, true));
  }
  const q = (cls: string) => box.querySelector(`.${cls}`) as HTMLElement;
  return { box, key: `${a.variant}|${a.shooter}|${a.target}|${a.cry}|${a.duration}`, parts, q };
}

const set = (el: HTMLElement | null, opacity: number, transform = "") => {
  if (!el) return;
  el.style.opacity = String(Math.max(0, Math.min(1, opacity)));
  el.style.transform = transform;
};

function drawFeed(b: Built, lt: number) {
  const end = KILL_MS.feed;
  const k = lt < 300 ? easeOut(lt / 300) : lt > end - 400 ? 1 - easeIn((lt - (end - 400)) / 400) : 1;
  set(b.q("feed"), k, `translateX(${(1 - k) * 130}%)`);
  set(b.q("hit"), lt < 150 ? 0.25 * (1 - lt / 150) : 0);
}

function drawSurcharge(b: Built, lt: number, realMs: number, held: boolean) {
  const I = KILL_IMPACT_MS;
  const end = KILL_MS.surcharge;
  const out = lt > end - OUT_MS ? 1 - (lt - (end - OUT_MS)) / OUT_MS : 1;
  const charging = lt < CHARGE_MS;
  const after = lt - I;

  set(b.q("dim"), Math.min(1, lt / 400) * out);

  // Particules qui convergent (en boucle tant que la voix parle).
  b.parts.forEach((p, i) => {
    const ang = rnd(i, 1) * Math.PI * 2;
    const r = 500 + rnd(i, 2) * 700;
    let k: number;
    if (held && charging) k = ((realMs + rnd(i, 3) * 2200) % 2200) / 2200;
    else k = clamp01((lt - rnd(i, 3) * 600) / (1800 + rnd(i, 4) * 1200));
    const e = easeIn(k);
    const d = r * (1 - e);
    set(p, charging ? Math.min(1, k * 4) : 0, `translate(${Math.cos(ang) * d}px, ${Math.sin(ang) * d}px) scale(${1 - 0.7 * e})`);
  });

  // Viseur, étiquette, cri.
  const rk = easeOut(lt / 2400);
  const spin = (realMs / 3000) * 360;
  const ret = b.q("ret");
  set(ret, charging ? Math.min(1, lt / 600) : 0, `scale(${2.5 - 1.5 * rk}) rotate(${-90 + 90 * rk}deg)`);
  const ring2 = ret?.querySelector(".ring2") as HTMLElement | null;
  if (ring2) ring2.style.transform = `rotate(${spin}deg)`;
  set(b.q("tag"), charging ? Math.min(1, lt / 400) : 0);
  // Le cri est affiché pendant la voix (qui fige la timeline à 0,8 s) : il apparaît juste avant.
  set(b.q("line"), charging && (held || lt >= 400) ? (held ? 1 : Math.min(1, (lt - 400) / 400)) : 0);

  // Noyau : grossit pendant la charge, se contracte dans le silence.
  const core = charging ? 0.2 + 1.6 * easeIn(lt / 2600) : 1.8 - 1.65 * easeIn((lt - CHARGE_MS) / 500);
  set(b.q("core"), after < 0 ? Math.min(1, lt / 500) : 0, `scale(${Math.max(0.15, core)})`);

  // Impact.
  set(b.q("white"), after >= 0 ? 1 - easeOut(after / 2500) : 0);
  set(b.q("dome"), after >= 0 ? (1 - after / 3500) * out : 0, `scale(${1 + 29 * easeOut(after / 3000)})`);
  set(b.q("wave"), after >= 0 && after < 1600 ? 1 - after / 1600 : 0, `scale(${1 + 44 * easeOut(after / 1600)})`);
  const cracks = b.box.querySelector(".cracks") as SVGElement | null;
  if (cracks) cracks.style.opacity = String(after >= 150 ? Math.min(1, (after - 150) / 300) * out : 0);

  // Secousse de 1,6 s.
  if (after >= 0 && after < 1600) {
    const s = 1 - after / 1600;
    b.box.style.transform = `translate(${Math.sin(after / 23) * 20 * s}px, ${Math.cos(after / 31) * 14 * s}px)`;
  } else b.box.style.transform = "";

  // « ANNIHILÉ·E » et kill feed doré.
  const sk = after >= 600 ? easeOut((after - 600) / 500) : 0;
  set(b.q("stamp"), sk * out, `scale(${2.2 - 1.2 * sk})`);
  set(b.q("feed"), sk * out, `translateX(${(1 - sk) * 120}%)`);
}

export function killFx(root: HTMLElement) {
  injectCss();
  const live = new Map<string, Built>();

  function drop(id: string) {
    live.get(id)?.box.remove();
    live.delete(id);
  }

  return {
    render(actions: TlAction[], t: number, realMs: number, held: boolean) {
      const seen = new Set<string>();
      for (const a of actions) {
        if (a.type !== "kill") continue;
        const lt = t - a.t;
        if (lt < 0 || lt >= KILL_MS[a.variant]) continue;
        seen.add(a.id);
        let b = live.get(a.id);
        const key = `${a.variant}|${a.shooter}|${a.target}|${a.cry}|${a.duration}`;
        if (b && b.key !== key) (drop(a.id), (b = undefined));
        if (!b) {
          b = build(a);
          live.set(a.id, b);
          root.appendChild(b.box);
        }
        if (a.variant === "feed") drawFeed(b, lt);
        else drawSurcharge(b, lt, realMs, held);
      }
      for (const id of [...live.keys()]) if (!seen.has(id)) drop(id);
    },
    clear() {
      for (const id of [...live.keys()]) drop(id);
    },
  };
}
