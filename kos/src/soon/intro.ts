import type { IntroSon } from "./introSon";

// Intro « le courant » (piste D de la maquette) : on appuie sur le bouton
// d'alimentation, le courant court dans les pistes du circuit, allume BARRE,
// DÉFENSE, CHAT et ATELIER, puis tout converge dans un flash et le logo K-OS.
// Fond noir plein : il cache la vidéo du Starting soon, qui est en dessous dans OBS.

export function endLine(jeu: string): string {
  const j = jeu.trim();
  return j ? `MODULE ${j.toUpperCase()} CHARGÉ` : "SYSTÈME EN LIGNE";
}

export const INTRO_STYLE = `
.st-intro { position: absolute; inset: 0; background: #000; overflow: hidden; z-index: 20; --cy: #00e5ff; --bl: #0a5cff; transition: opacity .8s; }
.st-intro .L { position: absolute; inset: 0; }
.st-intro .dis { font-family: "MADE Outer Sans Alt", "MADE Outer Sans", "Michroma", sans-serif; text-transform: uppercase; }
.st-intro .btn { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 260px; height: 260px; border-radius: 50%; background: radial-gradient(circle at 40% 35%, #2a2e3a, #0b0c10 70%); box-shadow: 0 30px 80px #000, inset 0 4px 10px #ffffff18; display: flex; align-items: center; justify-content: center; transition: transform .12s; }
.st-intro .mod { position: absolute; background: #000; color: #3a3f4e; padding: 14px 40px 14px 20px; font-size: 24px; letter-spacing: 4px; clip-path: polygon(0 0, 100% 0, calc(100% - 20px) 100%, 0 100%); transition: color .2s, background .2s; }
.st-intro .mod.on { color: #000; background: var(--cy); }
.st-intro .logo { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); text-align: center; }
.st-intro .logo .k { font-size: 110px; color: #fff; letter-spacing: 26px; margin-top: 20px; }
.st-intro .logo .end { font-family: "Courier New", monospace; font-weight: bold; font-size: 30px; color: var(--cy); letter-spacing: 8px; margin-top: 28px; opacity: 0; transition: opacity .5s; }
.st-intro .logo .end.on { opacity: 1; }
.st-intro .pulse { animation: st-pulse .5s infinite; }
.st-intro .pulse-slow { animation: st-pulse 1.4s infinite; display: inline-block; }
@keyframes st-pulse { 0%, 100% { filter: drop-shadow(0 0 10px var(--cy)); } 50% { filter: drop-shadow(0 0 40px var(--cy)) drop-shadow(0 0 80px var(--bl)); } }
`;

const POWER = (s: number, c = "var(--cy)") => `<svg width="${s}" height="${s}" viewBox="0 0 100 100" fill="none" stroke="${c}" stroke-width="9" stroke-linecap="square"><path d="M30 26 A34 34 0 1 0 70 26"/><path d="M50 10 V48"/></svg>`;

const MODULES: [string, number, number][] = [["BARRE", 170, 150], ["DÉFENSE", 1500, 150], ["CHAT", 170, 860], ["ATELIER", 1500, 860]];

/** Joue l'intro (environ 14 s) ; se résout quand elle est finie et retirée. */
export function startIntro(root: HTMLElement, jeu: string, son: IntroSon): Promise<void> {
  const el = document.createElement("div");
  el.className = "st-intro";
  root.append(el);
  const add = (html: string) => {
    const d = document.createElement("div");
    d.innerHTML = html.trim();
    const e = d.firstElementChild as HTMLElement;
    el.append(e);
    return e;
  };
  const timers: ReturnType<typeof setTimeout>[] = [];
  const at = (s: number, fn: () => void) => timers.push(setTimeout(fn, s * 1000));

  // le bouton physique
  const btn = add(`<div class="btn">${POWER(130, "#3a3f4e")}</div>`);
  at(1.2, () => {
    son.click();
    btn.style.transform = "translate(-50%,-50%) scale(.93)";
  });
  at(1.35, () => {
    btn.style.transform = "translate(-50%,-50%)";
    btn.innerHTML = POWER(130);
    btn.style.boxShadow = "0 0 60px var(--cy), 0 30px 80px #000";
    son.hum(3000);
  });

  // pistes de circuit qui partent du bouton vers les bords
  const paths: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const x1 = 960 + Math.cos(a) * 140, y1 = 540 + Math.sin(a) * 140;
    const r = 360 + (i % 3) * 120;
    const mx = 960 + Math.cos(a) * r, my = 540 + Math.sin(a) * r;
    const ex = mx + (Math.cos(a) > 0 ? 1 : -1) * 900;
    paths.push(`<path d="M${x1} ${y1} L${mx} ${my} L${ex} ${my}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" style="transition:stroke-dashoffset 1.6s ${(i % 4) * 0.12}s cubic-bezier(.5,0,.2,1)"/>`);
  }
  const svg = add(`<svg class="L" viewBox="0 0 1920 1080" fill="none" stroke="var(--cy)" stroke-width="4" style="filter:drop-shadow(0 0 8px var(--cy))">${paths.join("")}</svg>`);
  el.append(btn);
  at(1.6, () => {
    svg.querySelectorAll<SVGPathElement>("path").forEach((p) => {
      p.getBoundingClientRect();
      p.style.strokeDashoffset = "0";
    });
    son.hum(2000);
  });

  // les modules s'allument au bout des pistes
  MODULES.forEach(([n, x, y], i) => {
    const m = add(`<div class="mod dis" style="left:${x}px;top:${y}px">${n}</div>`);
    at(3.4 + i * 0.35, () => {
      m.classList.add("on");
      son.ok();
    });
  });

  // tout converge : flash, puis le logo et le module du jeu
  at(5.8, () => {
    son.hum(1400);
    svg.style.transition = "opacity 1s";
    svg.style.opacity = ".25";
    btn.style.transition = "transform 1.4s cubic-bezier(.6,0,.2,1)";
    btn.style.transform = "translate(-50%,-50%) scale(1.25)";
    btn.classList.add("pulse");
  });
  at(7.3, () => {
    son.impact();
    el.innerHTML = "";
    const f = add(`<div class="L" style="background:#fff;z-index:40;transition:opacity .8s"></div>`);
    setTimeout(() => (f.style.opacity = "0"), 60);
    add(`<div class="L" style="background:radial-gradient(ellipse at 50% 50%,#0a2236,#000 60%)"></div>`);
    const logo = add(`<div class="logo"><div class="pulse-slow">${POWER(170)}</div><div class="k dis">K-OS</div><div class="end"></div></div>`);
    const end = logo.querySelector<HTMLElement>(".end")!;
    end.textContent = endLine(jeu);
    setTimeout(() => end.classList.add("on"), 1400);
  });

  return new Promise((resolve) => {
    at(12.6, () => (el.style.opacity = "0"));
    at(13.4, () => {
      el.remove();
      resolve();
    });
  });
}

/** Demande à OBS de passer à la scène de jeu. Faux si la page n'a pas l'accès avancé (niveau 4). */
export function switchScene(name: string): Promise<boolean> {
  const obs = (window as any).obsstudio;
  if (!obs?.getControlLevel || !obs.setCurrentScene) return Promise.resolve(false);
  return new Promise((resolve) => {
    obs.getControlLevel((level: number) => {
      if (level < 4) return resolve(false);
      obs.setCurrentScene(name);
      resolve(true);
    });
  });
}
