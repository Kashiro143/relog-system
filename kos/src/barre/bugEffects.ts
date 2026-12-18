import { appUrl } from "../appUrl";
import { ADS, BLUE, Deck, SCAN_LINES, SCAN_RESULT, trajectory } from "./bugContent";

// Rendu des bugs payés « du stream » : projectile raté, écran bleu, scan
// antivirus, fausses pubs. Chaque effet crée ses éléments et les retire lui-même :
// deux achats rapprochés ne se gênent pas et rien ne reste à l'écran.

const W = 1920;
const H = 1080;
/** Image fournie par Kashiro, pointe vers la droite. Absente : roquette en CSS. */
const PROJECTILE_URL = "barre/projectile.png";
const FLIGHT_MS = 1500;
const BLUE_MS = 3000;
const SCAN_MS = 6000;

export const BUG_STYLE = `
/* Projectile raté */
.kb .proj { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 6; will-change: transform; }
.kb .proj img { position: absolute; max-width: 640px; max-height: 400px; transform: translate(-50%, -50%); }
.kb .rocket { position: absolute; left: -230px; top: -60px; width: 460px; height: 120px; }
.kb .rocket i { position: absolute; display: block; }
.kb .rocket .body { left: 120px; top: 30px; width: 230px; height: 60px; border: 3px solid #000; border-right: 0; background: repeating-linear-gradient(90deg, transparent 0 52px, rgba(0,212,255,.55) 52px 55px), linear-gradient(#4a5078, #16171d 55%, #05060a); }
.kb .rocket .nose { left: 350px; top: 30px; width: 96px; height: 66px; background: linear-gradient(#ff8a94, #ff4757 45%, #8f1522); clip-path: polygon(0 0, 45% 12%, 100% 50%, 45% 88%, 0 100%); }
.kb .rocket .fin { left: 96px; width: 92px; height: 46px; background: #00d4ff; }
.kb .rocket .fin.a { top: -8px; clip-path: polygon(0 0, 42% 0, 100% 100%, 22% 100%); }
.kb .rocket .fin.b { bottom: -14px; clip-path: polygon(22% 0, 100% 0, 42% 100%, 0 100%); }
.kb .rocket .tag { left: 186px; top: 47px; color: #fff; font: 400 20px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 3px; font-style: normal; }
.kb .rocket .fire { left: -60px; top: 28px; width: 184px; height: 70px; transform-origin: 100% 50%; background: linear-gradient(270deg, #fff, #ffcc33 22%, #ff6a2c 55%, rgba(255,71,87,0)); clip-path: polygon(100% 12%, 62% 0, 70% 24%, 12% 20%, 48% 42%, 0 52%, 46% 62%, 16% 82%, 70% 76%, 60% 100%, 100% 88%); animation: kb-fire .12s linear infinite alternate; }
@keyframes kb-fire { from { transform: scaleX(1); } to { transform: scaleX(.72); } }
.kb .crack { position: absolute; inset: 0; z-index: 5; opacity: 0; transition: opacity .5s; }
.kb .crack.on { opacity: .9; }
.kb .crack.cut { transition: none; }
.kb.reduced .crack.on { opacity: .45; }
.kb .crack path { fill: none; stroke: #fff; stroke-linejoin: bevel; filter: drop-shadow(2px 3px 0 rgba(0,0,0,.6)); }
.kb.quake { animation: kb-quake .45s linear; }
@keyframes kb-quake { 0%,100% { translate: 0 0; } 20% { translate: -7px 4px; } 40% { translate: 6px -4px; } 60% { translate: -4px 2px; } 80% { translate: 2px -1px; } }
/* Écran bleu */
.kb .blue { position: absolute; inset: 0; z-index: 20; box-sizing: border-box; padding: 150px 200px; background: #0b25c9; opacity: 0; transition: opacity .4s; font-family: "Inter", "Segoe UI", sans-serif; color: #fff; }
.kb .blue.cut { transition: none; }
.kb .blue.on { opacity: 1; }
.kb .blue .face { font: 600 120px/1 "JetBrains Mono", Consolas, monospace; }
.kb .blue h2 { margin: 44px 0 18px; font: 700 54px/1.15 "Inter", "Segoe UI", sans-serif; }
.kb .blue p { margin: 0; max-width: 1250px; font: 500 30px/1.4 "Inter", "Segoe UI", sans-serif; }
.kb .blue .pct { margin: 40px 0; font: 700 40px "Inter", "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
.kb .blue .why { max-width: 1400px; font: 600 22px/1.6 "JetBrains Mono", Consolas, monospace; color: #c4cdf3; overflow-wrap: anywhere; }
/* Scan antivirus */
.kb .scan { --sc: #00d4ff; position: absolute; left: 50%; top: 45%; width: 900px; margin-left: -450px; box-sizing: border-box; z-index: 4; border: 2px solid var(--sc); background: rgba(3, 8, 50, .97); box-shadow: 0 0 0 1px #000, 0 24px 50px rgba(0,0,10,.55); opacity: 0; transform: translateY(-46%); transition: opacity .4s, transform .4s; }
.kb .scan.on { opacity: 1; transform: translateY(-50%); }
.kb .scan.bad { --sc: #ff4757; }
.kb .scan .tt { display: flex; align-items: center; height: 36px; padding: 0 14px; background: var(--sc); color: #000; font: 400 13px "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; letter-spacing: 3px; text-transform: uppercase; }
.kb .scan .bd { padding: 24px 28px 28px; }
.kb .scan .hd { display: flex; justify-content: space-between; gap: 24px; font: 700 28px/1.2 "Inter", "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
.kb .scan .by { margin: 6px 0 18px; font: 500 17px/1.35 "Inter", "Segoe UI", sans-serif; color: #c4cdf3; overflow-wrap: anywhere; }
.kb .scan .track { height: 16px; background: #000; }
.kb .scan .track div { width: 100%; height: 100%; background: var(--sc); transform: scaleX(0); transform-origin: 0 50%; }
.kb .scan .lines { display: flex; flex-direction: column; justify-content: flex-end; height: 168px; margin-top: 18px; overflow: hidden; font: 600 17px/28px "JetBrains Mono", Consolas, monospace; color: #8f9ad6; white-space: nowrap; }
.kb .scan .lines div { flex: none; overflow: hidden; text-overflow: ellipsis; }
.kb .scan .lines div:last-child { color: #fff; }
.kb .scan .res { display: none; place-items: center; height: 168px; margin-top: 18px; text-align: center; font: 900 44px/1.15 "Inter", "Segoe UI", sans-serif; color: var(--sc); }
.kb .scan.bad .lines { display: none; }
.kb .scan.bad .res { display: grid; }
/* Fausses pubs */
.kb .ad { --c1: #2b0a4a; --c2: #0b25c9; --hi: #ffcc33; --btn: #3dffb0; --btx: #002a17; position: absolute; left: 50%; top: 46%; width: 980px; margin-left: -490px; transform: translateY(-50%) scale(.9); opacity: 0; transition: opacity .4s, transform .4s cubic-bezier(.2,.9,.3,1.2); box-sizing: border-box; border: 3px solid var(--hi); background: linear-gradient(135deg, var(--c1), var(--c2)); box-shadow: 0 30px 80px rgba(0,0,0,.6); text-align: center; padding: 60px 60px 40px; }
.kb .ad.on { opacity: 1; transform: translateY(-50%); }
.kb .ad.love { --c1: #4a0a2e; --c2: #b3124f; --hi: #ffb3d1; --btn: #fff; --btx: #b3124f; }
.kb .ad.clean { --c1: #04343a; --c2: #0a7f8c; --hi: #9ff5ff; --btn: #ffcc33; --btx: #2b1d00; }
.kb .ad.coin { --c1: #1c1400; --c2: #6b4a00; --hi: #ffb81c; --btn: #ffb81c; --btx: #1c1400; }
.kb .ad.vpn { --c1: #05060a; --c2: #16305c; --hi: #00d4ff; --btn: #00d4ff; --btx: #00131a; }
.kb .ad.meme { --c1: #fff7d6; --c2: #ffe08a; --hi: #e0392b; --btn: #e0392b; --btx: #fff; color: #231a00; }
.kb .ad h2 { margin: 0 0 14px; font: 900 64px/1.05 "Inter", "Segoe UI", sans-serif; color: var(--hi); text-transform: uppercase; }
.kb .ad p { margin: 0 0 26px; font: 600 26px/1.3 "Inter", "Segoe UI", sans-serif; }
.kb .ad .cta { display: inline-block; padding: 16px 44px; background: var(--btn); color: var(--btx); font: 900 28px "Inter", "Segoe UI", sans-serif; text-transform: uppercase; }
.kb .ad .x { position: absolute; left: 0; top: 0; padding: 6px 12px; background: #000; color: #fff; font: 600 15px "JetBrains Mono", Consolas, monospace; transition: left .25s, top .25s; }
.kb .ad small { display: block; margin-top: 18px; font: 500 14px "JetBrains Mono", Consolas, monospace; color: #c4cdf3; }
.kb .ad.meme small { color: #6b5200; }
`;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** Élément avec classe et, au besoin, texte brut (jamais de HTML venant d'un pseudo). */
function el(cls: string, text?: string, tag = "div"): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Une image chargée ; une erreur (fichier absent) donne null. */
function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = url;
  });
}

function cssRocket(): HTMLElement {
  const r = el("rocket");
  for (const part of ["fire", "fin a", "fin b", "body", "nose"]) r.append(el(part, undefined, "i"));
  r.append(el("tag", "K-OS", "i"));
  return r;
}

/** Fissure : des éclats qui partent du centre de l'écran, dessin différent à chaque fois. */
function crackSvg(): string {
  const rays = 11;
  let d = "";
  for (let i = 0; i < rays; i++) {
    let a = ((i + Math.random() * 0.7) / rays) * Math.PI * 2;
    let x = W / 2;
    let y = H / 2;
    d += `M${x} ${y}`;
    const steps = 3 + Math.floor(Math.random() * 3);
    for (let s = 0; s < steps; s++) {
      a += (Math.random() - 0.5) * 0.7;
      const len = 45 + Math.random() * 75;
      x += Math.cos(a) * len;
      y += Math.sin(a) * len;
      d += `L${x.toFixed(0)} ${y.toFixed(0)}`;
    }
  }
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><path d="${d}" stroke-width="3"/></svg>`;
}

export interface BugFxCtx {
  root: HTMLElement;
  /** La barre : les effets se placent dessous, sauf l'écran bleu. */
  bar: HTMLElement;
  reduced(): boolean;
  /** true si un changement plein écran sec est permis maintenant (et le compte) ; sinon, fondu. */
  hardCut(): boolean;
}

export function createBugEffects({ root, bar, reduced, hardCut }: BugFxCtx) {
  const ads = new Deck(ADS);
  let image: Promise<HTMLImageElement | null> | null = null;

  /** À appeler dès la notification : l'image a le temps d'arriver. Un échec sera réessayé. */
  const preload = () => {
    image ??= loadImage(appUrl(PROJECTILE_URL)).then((img) => {
      if (!img) image = null;
      return img;
    });
  };

  const projectile = async () => {
    preload();
    const img = await Promise.race([image!, wait(1000).then(() => null)]);
    const t = trajectory(W, H);
    const proj = el("proj");
    proj.append(img ? (img.cloneNode() as HTMLImageElement) : cssRocket());
    const at = (x: number, y: number) => `translate(${x}px, ${y}px) rotate(${t.angle}deg) scaleY(${t.flip ? -1 : 1})`;
    root.insertBefore(proj, bar);
    const flight = proj.animate([{ transform: at(t.x0, t.y0) }, { transform: at(t.x1, t.y1) }], { duration: FLIGHT_MS, fill: "both" });
    await wait(FLIGHT_MS / 2);
    const crack = el("crack");
    crack.innerHTML = crackSvg();
    root.insertBefore(crack, bar);
    if (!reduced()) {
      crack.classList.add("cut");
      root.classList.remove("quake");
      void root.offsetWidth;
      root.classList.add("quake");
    }
    void crack.offsetWidth;
    crack.classList.add("on");
    await wait(FLIGHT_MS / 2);
    flight.cancel();
    proj.remove();
    root.classList.remove("quake");
    crack.classList.remove("cut");
    void crack.offsetWidth;
    crack.classList.remove("on");
    await wait(550);
    crack.remove();
  };

  const blueScreen = async (user: string) => {
    const b = el("blue");
    const pct = el("pct", "0 % des preuves recueillies");
    const why = el("why");
    why.append(el("", `Programme en cause : ${user}.exe`), el("", `Code d'arrêt : ${pick(BLUE.hints)}`));
    b.append(el("face", ":("), el("", `${BLUE.title}…`, "h2"), el("", BLUE.text, "p"), pct, why);
    b.classList.toggle("cut", hardCut());
    root.append(b);
    void b.offsetWidth;
    b.classList.add("on");
    // Montée irrégulière, comme une vraie : elle finit toujours à 100 %.
    const steps = [3, 11, 12, 34, 58, 61, 86, 99, 100];
    for (const p of steps) {
      await wait(BLUE_MS / (steps.length + 1));
      pct.textContent = `${p} % des preuves recueillies`;
    }
    await wait(BLUE_MS / (steps.length + 1));
    const cut = hardCut();
    b.classList.toggle("cut", cut);
    void b.offsetWidth;
    b.classList.remove("on");
    if (!cut) await wait(450);
    b.remove();
  };

  const scan = async (user: string) => {
    const s = el("scan");
    const bd = el("bd");
    const hd = el("hd");
    const label = el("", "Analyse en cours…", "span");
    const num = el("", "0 %", "span");
    hd.append(label, num);
    const track = el("track");
    const fill = el("");
    track.append(fill);
    const lines = el("lines");
    bd.append(hd, el("by", `Analyse demandée par ${user}`), track, lines, el("res", SCAN_RESULT));
    s.append(el("tt", "Antivirus K-OS"), bd);
    root.insertBefore(s, bar);
    void s.offsetWidth;
    s.classList.add("on");
    const deck = new Deck(SCAN_LINES);
    const steps = 24;
    for (let i = 1; i <= steps; i++) {
      await wait(SCAN_MS / steps);
      const p = Math.round((97 * i) / steps);
      num.textContent = `${p} %`;
      fill.style.transform = `scaleX(${p / 100})`;
      if (i % 2) lines.append(el("", deck.next()));
    }
    label.textContent = "Analyse terminée";
    s.classList.add("bad");
    await wait(2500);
    s.classList.remove("on");
    await wait(450);
    s.remove();
  };

  const fakeAd = async () => {
    const a = ads.next();
    const ad = el(`ad ${a.look}`);
    const x = el("x", "✕ fermer");
    ad.append(el("", a.title, "h2"), el("", a.text, "p"), el("cta", a.cta), el("", a.small, "small"), x);
    root.insertBefore(ad, bar);
    // La croix fuit : positions calculées sur la taille réelle, les textes n'ont pas tous la même hauteur.
    const w = ad.clientWidth - x.offsetWidth;
    const h = ad.clientHeight - x.offsetHeight;
    const spots = [
      [w - 12, 12],
      [12, 12],
      [w - 12, h - 12],
      [12, h - 12],
      [w / 2, -46],
      [w + 50, h / 2],
    ];
    const move = (i: number) => {
      const [sx, sy] = spots[i % spots.length];
      x.style.left = `${sx}px`;
      x.style.top = `${sy}px`;
    };
    move(0);
    void ad.offsetWidth;
    ad.classList.add("on");
    for (let i = 1; i <= 12; i++) {
      await wait(650);
      move(i);
    }
    ad.classList.remove("on");
    await wait(450);
    ad.remove();
  };

  return { preload, projectile, blueScreen, scan, fakeAd };
}
