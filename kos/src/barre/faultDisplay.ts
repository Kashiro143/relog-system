import { serverNow } from "../relog/serverTime";
import { POPUP_COUNT, diffFaults, isLive, popupLineOf, questionOf, type Fault } from "./faults";
import { QUESTIONS } from "./bugContent";

// Les pannes en stream : pop-ups et captcha, tels que le chat les voit. Suit
// l'état reçu (sync) et cache de lui-même les pannes trop vieilles. Sans K-OS
// Défense, les versions « local » se referment toutes seules.

/** La notification passe d'abord, puis les fenêtres s'ouvrent l'une après l'autre. */
const LEAD_MS = 1100;
const STEP_MS = 220;
const CAPTCHA_AUTO_MS = 15_000;

export const FAULT_STYLE = `
.kb .flt { z-index: 3; transition: opacity .35s, transform .45s cubic-bezier(.2,.9,.3,1.15); }
.kb .flt .stamp { position: absolute; inset: 32px 0 0; display: none; place-items: center; text-align: center; background: rgba(0, 20, 12, .94); color: #3dffb0; font: 900 36px/1.1 "Inter", "Segoe UI", sans-serif; letter-spacing: 2px; }
.kb .flt.ok { --nc: #3dffb0 !important; }
.kb .flt.ok .stamp, .kb .flt.ko .stamp { display: grid; }
.kb .flt.ko .stamp { background: rgba(40, 0, 6, .95); color: #ff4757; }
.kb .cap { width: 760px; z-index: 4; }
.kb .cap .bd .l { font-size: 30px; }
.kb .cap .by { margin: 0 0 10px; font: 500 17px/1.35 "Inter", "Segoe UI", sans-serif; color: #c4cdf3; overflow-wrap: anywhere; }
.kb .cap ol { display: grid; gap: 8px; margin: 18px 0 0; padding: 0; list-style: none; }
.kb .cap li { padding: 11px 16px; border: 1px solid rgba(140, 165, 255, .35); font: 600 21px/1.25 "Inter", "Segoe UI", sans-serif; }
.kb .cap li.good { border-color: #3dffb0; background: #3dffb0; color: #002a17; }
.kb.reduced .flt { transform: none; transition: opacity .4s; }
`;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function el(cls: string, text?: string, tag = "div"): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Une position par place : 20 places, 20 endroits, toujours au-dessus de la barre. */
const popupSpot = (slot: number) => {
  // Grille de 4 × 5 parcourue en désordre, avec un léger décalage pour que ça ait l'air d'une pluie.
  const cell = (slot * 7) % 20;
  return { x: 40 + (cell % 4) * 430 + ((slot * 37) % 70), y: 40 + Math.floor(cell / 4) * 175 + ((slot * 23) % 50) };
};
/** Pendant une intrusion, la grille laisse le haut de l'écran au bandeau. */
const hackSpot = (slot: number) => {
  const cell = (slot * 7) % 20;
  return { x: popupSpot(slot).x, y: 150 + Math.floor(cell / 4) * 150 + ((slot * 23) % 50) };
};
const captchaSpot = (slot: number) => ({ x: 560 + (slot % 5) * 36, y: 220 + (slot % 5) * 36 });

interface Shown {
  f: Fault;
  rank: number;
  /** Attaque d'une intrusion : pas de notification à attendre. */
  quiet: boolean;
  win: HTMLElement | null;
}

export function createFaultDisplay({ root, bar, reduced }: { root: HTMLElement; bar: HTMLElement; reduced(): boolean }) {
  let shown: Shown[] = [];
  let last: Fault[] = [];
  let quiet = new Set<string>();
  let timer = 0;

  const open = (win: HTMLElement, { x, y }: { x: number; y: number }) => {
    win.style.left = `${x}px`;
    win.style.top = `${y}px`;
    root.insertBefore(win, bar);
    void win.offsetWidth;
    win.classList.add("on");
    if (!reduced()) win.classList.add("shake");
  };
  const close = async (win: HTMLElement) => {
    win.classList.remove("on", "shake");
    await wait(500);
    win.remove();
  };
  const stamp = (win: HTMLElement, cls: "ok" | "ko", text: string) => {
    win.querySelector(".stamp")!.textContent = text;
    win.classList.remove("ok", "ko");
    win.classList.add(cls);
  };
  const frame = (cls: string, title: string) => {
    const win = el(`pop flt ${cls}`);
    win.style.setProperty("--nc", "#ff4757");
    const body = el("bd");
    win.append(el("tt", title), body, el("stamp"));
    return { win, body };
  };

  const popupWin = (who: string, n: number) => {
    const { win, body } = frame("", "Erreur système");
    const line = el("l");
    line.append(el("", who, "b"), ` ${popupLineOf(n)}`);
    body.append(line);
    return win;
  };
  const fillQuestion = (win: HTMLElement, n: number) => {
    const q = questionOf(n);
    win.querySelector(".l")!.textContent = q.q;
    win.querySelector("ol")!.replaceChildren(...q.choices.map((c) => el("", c, "li")));
  };
  const captchaWin = (user: string, n: number) => {
    const { win, body } = frame("cap", "Prouvez que vous n'êtes pas un virus");
    body.append(el("by", `Vérification demandée par ${user}`), el("l"), el("", undefined, "ol"));
    fillQuestion(win, n);
    return win;
  };

  const make = (s: Shown) => {
    const slot = Number(s.f.id.slice(1));
    if (s.f.kind === "captcha") open((s.win = captchaWin(s.f.user, s.f.n)), captchaSpot(slot));
    else open((s.win = popupWin(s.rank === 0 ? s.f.user : "K-OS", s.f.n)), (s.quiet ? hackSpot : popupSpot)(slot));
  };
  const repaired = async (s: Shown) => {
    if (!s.win) return;
    const captcha = s.f.kind === "captcha";
    stamp(s.win, "ok", captcha ? "ACCÈS AUTORISÉ" : "RÉPARÉ");
    await wait(captcha ? 1200 : 600);
    await close(s.win);
  };
  const failed = async (win: HTMLElement, f: Fault) => {
    stamp(win, "ko", "ÉCHEC");
    fillQuestion(win, f.n);
    await wait(1000);
    // Une réparation a pu arriver entre-temps : elle garde son propre message.
    win.classList.remove("ko");
  };

  const tick = () => {
    clearTimeout(timer);
    const now = serverNow();
    const d = diffFaults(shown.map((s) => s.f), last, now);
    const find = (f: Fault) => shown.find((s) => s.f.id === f.id && s.f.attack === f.attack)!;
    const gone = new Set<Shown>();
    for (const f of d.expired) {
      const s = find(f);
      gone.add(s);
      if (s.win) void close(s.win);
    }
    for (const f of d.repaired) {
      const s = find(f);
      gone.add(s);
      void repaired(s);
    }
    for (const f of d.changed) {
      const s = find(f);
      if (s.win) void failed(s.win, f);
    }
    shown = shown.filter((s) => !gone.has(s));
    for (const s of shown) s.f = last.find((f) => f.id === s.f.id && f.attack === s.f.attack) ?? s.f;
    for (const f of d.added) shown.push({ f, rank: last.filter((o) => o.attack === f.attack && o.id < f.id).length, quiet: quiet.has(f.attack), win: null });
    let next = 1000;
    for (const s of shown) {
      if (s.win) continue;
      const left = s.f.at + (s.quiet ? 0 : LEAD_MS) + s.rank * STEP_MS - now;
      if (left <= 0) make(s);
      else next = Math.min(next, left);
    }
    if (shown.length) timer = window.setTimeout(tick, next);
  };

  return {
    /** Nouvel état reçu : affiche, répare ou retire ce qui a changé. `hacks` : attaques de l'intrusion. */
    sync(faults: Fault[], hacks: Set<string>) {
      last = faults;
      quiet = hacks;
      if (shown.length || faults.some((f) => isLive(f, serverNow()))) tick();
    },
    /** Pluie de pop-ups sans K-OS Défense : se referme seule. */
    async localPopups(user: string) {
      const start = Math.floor(Math.random() * 100);
      const wins: HTMLElement[] = [];
      for (let i = 0; i < POPUP_COUNT; i++) {
        const win = popupWin(i === 0 ? user : "K-OS", start + i);
        open(win, popupSpot(i));
        wins.push(win);
        await wait(reduced() ? 320 : STEP_MS);
      }
      await wait(2500);
      for (const win of wins.reverse()) {
        void close(win);
        await wait(70);
      }
    },
    /** Captcha sans K-OS Défense : la bonne réponse s'affiche seule. */
    async localCaptcha(user: string) {
      const n = Math.floor(Math.random() * QUESTIONS.length);
      const win = captchaWin(user, n);
      open(win, captchaSpot(0));
      await wait(CAPTCHA_AUTO_MS);
      win.querySelectorAll("li")[questionOf(n).good].classList.add("good");
      await wait(1800);
      stamp(win, "ok", "ACCÈS AUTORISÉ");
      await wait(1200);
      await close(win);
    },
  };
}
