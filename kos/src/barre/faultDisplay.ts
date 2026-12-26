import { serverNow } from "../relog/serverTime";
import { POPUP_FACES } from "./bugContent";
import { POPUP_COUNT, POPUP_EVERY_MS, TIMED_MS, diffFaults, isLive, popupLineOf, questionOf, secondsLeft, type Fault } from "./faults";
import { anim, corrupt, esc, html, openWin, portrait, stamp, tile, type Effect, type Fx, type Win } from "./fx/kit";
import type { RunOpts } from "./fx/run";
import { texte } from "./identite";
import type { BugId } from "./model";
import type { SonEngine } from "./son";

// Les pannes en stream : pop-ups et captcha, tels que le chat les voit. Suit
// l'état reçu (sync) et cache de lui-même les pannes trop vieilles. Sans K-OS
// Défense, les versions « local » se referment toutes seules.

const STEP_MS = 220;
const LOCAL_POPUPS_MS = 4000;
const LOCAL_CAPTCHA_MS = 6000;

export const FAULT_STYLE = `
.kb .k-flt { z-index: 3; }
.kb .k-flt .pan { min-height: 96px; }
.kb .k-pop { display: flex; min-height: 96px; padding-right: 62px; }
.kb .k-pop .k-tx { align-self: center; padding: 16px 20px; font-size: 19px; }
.kb .k-pop small { margin-top: 5px; font-size: 15px; }
.kb .k-x { position: absolute; right: 10px; top: 10px; width: 42px; height: 42px; display: grid; place-items: center; background: var(--c); color: #000; font: 900 23px var(--ui); }
.kb .k-life { position: absolute; left: 0; right: 0; bottom: 0; height: 6px; background: var(--c); transform-origin: 0 50%; }
.kb .k-ask { padding: 14px 20px 0; font: 700 20px/1.3 var(--ui); overflow-wrap: anywhere; }
.kb .k-ask small { display: block; margin-top: 3px; font: 500 15px var(--ui); color: var(--dim); }
.kb .k-grid { display: grid; grid-template-columns: repeat(3, 1fr); grid-auto-rows: var(--row, 122px); gap: 7px; padding: 13px 20px; }
.kb .k-grid > div { --pub: 22px; display: grid; place-items: center; padding: 15px; background: #000; outline: 0 solid var(--c); outline-offset: -6px; }
.kb .k-grid svg { height: 100%; min-height: 0; }
.kb .k-grid .good { outline-width: 6px; }
.kb .k-list { display: grid; gap: 7px; padding: 14px 20px; }
.kb .k-list > div { padding: 11px 14px; background: #000; font: 700 19px/1.25 var(--ui); overflow-wrap: anywhere; }
.kb .k-list b { margin-right: 10px; color: var(--c); font-family: var(--mo); }
.kb .k-list .good { background: var(--c); color: #000; }
.kb .k-list .good b { color: #000; }
.kb .k-time { height: 14px; margin: 0 20px 17px; background: #ffffff22; overflow: hidden; }
.kb .k-time i { display: block; height: 100%; background: repeating-linear-gradient(115deg, var(--c) 0 13px, transparent 13px 20px); transform-origin: 0 50%; }
`;

/** Dix endroits qui se chevauchent peu, puis dix autres juste à côté. */
const SPOTS = [[90, 60], [1410, 90], [980, 200], [110, 330], [1440, 380], [990, 480], [130, 610], [1430, 660], [540, 760], [980, 740]];
const popupSpot = (slot: number, hack: boolean) => {
  const [x, y] = SPOTS[slot % 10];
  const more = slot >= 10 ? 1 : 0;
  // Pendant une intrusion, le haut de l'écran est au bandeau.
  return { x: x + more * 50, y: (hack ? 160 + y * 0.78 : y) + more * 40 };
};

/** Ce qu'il faut d'une panne pour la dessiner. */
type Look = Pick<Fault, "user" | "n" | "petit">;

/** L'intérieur d'une pop-up. */
export const corpsPopup = (line: string, small: string, face = "") => `<div class="k-pop">${face}<div class="k-tx">${esc(line)}${small ? `<small>${esc(small)}</small>` : ""}</div></div><div class="k-x">✕</div>`;
/** La question d'un captcha, avec ses cases ou ses réponses. */
export function corpsCaptcha(f: Look): string {
  const c = questionOf(f);
  // Écrit par un viewer : tel quel, sans {moi}.
  const t = (s: string) => esc(c.raw ? s : texte(s));
  return `<div class="k-ask">${c.kind === "question" ? t(c.q.q) : "Prouve que tu n'es pas un robot : clique les 3 vrais power"}<small>${esc(c.raw ? `Question de ${f.petit!.by}` : `Demandé par ${f.user}`)}</small></div>
    ${c.kind === "question" ? `<div class="k-list">${c.q.choices.map((x, i) => `<div><b>${i + 1}</b>${t(x)}</div>`).join("")}</div>` : `<div class="k-grid">${c.tiles.map((x) => `<div>${tile(x)}</div>`).join("")}</div>`}`;
}

interface Shown {
  f: Fault;
  rank: number;
  /** Attaque d'une intrusion : ni notification ni chrono court. */
  hack: boolean;
  win: Win | null;
}

export interface FaultDisplayCtx {
  layer: HTMLElement;
  reduced(): boolean;
  son: SonEngine;
  note: Fx["note"];
  /** Joue une petite scène, arrêtable comme un bug. */
  play(bug: BugId, effect: Effect, user: string, o: RunOpts): void;
}

export function createFaultDisplay(ctx: FaultDisplayCtx) {
  let shown: Shown[] = [];
  let last: Fault[] = [];
  let hacks = new Set<string>();
  /** Créations retirées, dont la panne est encore dans l'état. */
  const forgotten = new Set<string>();
  let timer = 0;
  const kit = (bug: BugId) => ({ layer: ctx.layer, reduced: ctx.reduced(), son: ctx.son.of(bug) });

  const popupWin = (fx: Pick<Fx, "layer" | "reduced" | "son">, slot: number, { user, n, petit }: Look, first: boolean, hack: boolean, until?: number) => {
    const line = popupLineOf(n);
    const face = petit ? undefined : POPUP_FACES[line];
    const w = openWin(fx, {
      ...popupSpot(slot, hack),
      w: 390,
      title: "Erreur",
      icon: "fleches",
      red: true,
      son: "popup",
      body: `${corpsPopup(petit?.text ?? texte(line, user), petit ? `Message de ${petit.by}` : first ? `Lancée par ${user}` : "", face && portrait(face, 96))}${until ? `<div class="k-life"></div>` : ""}`,
    });
    w.el.classList.add("k-flt");
    // La barre se vide : à zéro, la fenêtre en ouvre une autre.
    if (until) countdown(w.el.querySelector(".k-life")!, POPUP_EVERY_MS, until);
    return w;
  };
  const countdown = (el: Element, every: number, until: number) => {
    const a = anim(el, [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], every, { easing: "linear", iterations: TIMED_MS / every });
    a.currentTime = Math.max(0, serverNow() - (until - TIMED_MS));
  };

  const fill = (w: Win, f: Look) => void (w.body.querySelector(".k-cap")!.innerHTML = corpsCaptcha(f));
  const captchaWin = (fx: Pick<Fx, "layer" | "reduced" | "son">, f: Look, hack: boolean, until?: number, side?: number) => {
    // Fusible grillé : deux captchas côte à côte.
    const w = openWin(fx, { x: side !== undefined ? 470 + side * 500 : hack ? 540 : 720, y: hack ? 170 : 150, w: hack ? 420 : 480, title: "Captcha K-OS", body: `<div class="k-cap"></div><div class="k-time"${until ? "" : " hidden"}><i></i></div>` });
    w.el.classList.add("k-flt");
    w.el.style.setProperty("--row", hack ? "106px" : "122px");
    fill(w, f);
    if (until) countdown(w.el.querySelector(".k-time i")!, TIMED_MS, until);
    return w;
  };
  const verdict = (fx: Pick<Fx, "son">, w: Win, text: string, tone: "ok" | "bad") => {
    if (tone === "bad") w.el.classList.add("red");
    return stamp(fx, w.el, text, tone, w.el.offsetWidth / 2 - 150, w.el.offsetHeight / 2 - 30);
  };

  const make = (s: Shown) => {
    const { f, hack } = s;
    s.win = f.kind === "captcha" ? captchaWin(kit("captcha"), f, hack, f.until, last.filter((o) => o.attack === f.attack).length > 1 || s.rank ? s.rank : undefined) : popupWin(kit("popups"), Number(f.id.slice(1)), f, s.rank === 0, hack, f.until);
  };
  const passed = async (s: Shown) => {
    const { win } = s;
    if (!win) return;
    verdict(kit("captcha"), win, "Accès autorisé", "ok");
    if (!s.hack) ctx.note("Vérifié", texte("{moi} n'est pas un robot. Juste un virus."), "ok", "win");
    setTimeout(() => void win.close(), 2000);
  };
  const lost = ({ win, f }: Shown, text: string) => {
    if (!win) return;
    ctx.play(
      "captcha",
      async (fx) => {
        fx.onEnd(() => void win.close());
        verdict(fx, win, text, "bad");
        fx.note("Le virus se répand", texte("{moi} a raté le captcha"), "bad", "lose");
        await corrupt(fx, 0.55, 1400, () => void win.close());
      },
      f.user,
      { now: true },
    );
  };
  const again = (s: Shown, f: Fault) => {
    const { win } = s;
    if (!win) return;
    const t = verdict(kit("captcha"), win, "Échec", "bad");
    fill(win, f);
    setTimeout(() => (t.remove(), win.el.classList.remove("red")), 1000);
  };

  const tick = () => {
    clearTimeout(timer);
    const now = serverNow();
    const d = diffFaults(shown.map((s) => s.f), last, now);
    const find = (f: Fault) => shown.find((s) => s.f.id === f.id && s.f.attack === f.attack)!;
    const gone = new Set<Shown>();
    const out = (list: Fault[], then: (s: Shown) => void) => {
      for (const f of list) {
        const s = find(f);
        gone.add(s);
        then(s);
      }
    };
    out(d.expired, (s) => (s.f.kind === "captcha" && !s.hack ? lost(s, "Trop lent") : void s.win?.close()));
    out(d.repaired, (s) => void (s.f.kind === "captcha" ? passed(s) : s.win?.close()));
    out(d.failed, (s) => lost(s, "Accès refusé"));
    for (const f of d.changed) again(find(f), f);
    shown = shown.filter((s) => !gone.has(s));

    // Résultat de la pluie de pop-ups, hors intrusion.
    const popups = (list: Fault[]) => list.filter((f) => f.kind === "popup" && f.until);
    const late = popups(d.expired);
    if (late.length) ctx.note("Débordement", late.length > 1 ? `${late.length} fenêtres de ${late[0].user} restent 30 s` : `1 fenêtre de ${late[0].user} reste 30 s`, "bad", "lose");
    else if (popups(d.repaired).length && !popups(shown.map((s) => s.f)).length) ctx.note("Bureau propre", texte("{moi} a tout fermé à temps"), "ok", "win");

    for (const s of shown) s.f = last.find((f) => f.id === s.f.id && f.attack === s.f.attack) ?? s.f;
    for (const f of d.added) if (!f.c || !forgotten.has(f.c)) shown.push({ f, rank: last.filter((o) => o.attack === f.attack && o.id < f.id).length, hack: hacks.has(f.attack), win: null });
    let next = 1000;
    for (const s of shown) {
      next = Math.min(next, Math.max(20, (s.f.until ?? Infinity) - now));
      if (s.win) {
        // Les 5 dernières secondes s'entendent.
        if (s.f.kind === "captcha" && s.f.until && secondsLeft(s.f, now) <= 5) ctx.son.of("captcha")("count");
        continue;
      }
      // Les premières fenêtres attendent la notification ; les suivantes arrivent en direct.
      const from = s.hack || !s.f.until ? s.f.at : Math.max(s.f.at, s.f.until - TIMED_MS);
      const left = from + (s.rank % POPUP_COUNT) * STEP_MS - now;
      if (left <= 0) make(s);
      else next = Math.min(next, left);
    }
    if (shown.length) timer = window.setTimeout(tick, next);
  };

  const localPopups: Effect = async (fx) => {
    const start = Math.floor(Math.random() * 100);
    const wins: Win[] = [];
    const says = fx.petit ? [fx.petit.text, ...(fx.petit.more ?? [])] : [];
    for (let i = 0; i < POPUP_COUNT * (fx.double ? 2 : 1); i++) {
      wins.push(popupWin(fx, i, { user: fx.user, n: start + i, petit: fx.petit && says[i - 1] ? { type: "popup", text: says[i - 1], by: fx.petit.by } : undefined }, i === 0, fx.quiet));
      await fx.wait(STEP_MS);
    }
    await fx.wait(LOCAL_POPUPS_MS);
    for (const w of wins) {
      void w.close();
      await fx.wait(180);
    }
    fx.note("K-OS", "Les fenêtres se sont lassées");
    await fx.wait(400);
  };
  const localCaptcha: Effect = async (fx) => void (await Promise.all(fx.double ? [oneCaptcha(fx, 0), oneCaptcha(fx, 1)] : [oneCaptcha(fx)]));
  const oneCaptcha = async (fx: Fx, side?: number) => {
    const f: Look = { user: fx.user, n: Math.floor(Math.random() * 100), petit: side ? undefined : fx.petit };
    const win = captchaWin(fx, f, fx.quiet, undefined, side);
    await fx.wait(LOCAL_CAPTCHA_MS);
    const c = questionOf(f);
    const cells = [...win.body.querySelectorAll(c.kind === "question" ? ".k-list > div" : ".k-grid > div")];
    for (const [i, cell] of cells.entries()) {
      if (c.kind === "question" ? i !== c.q.good : c.tiles[i] !== "vrai") continue;
      cell.classList.add("good");
      fx.son("tick");
      await fx.wait(600);
    }
    verdict(fx, win, "Accès autorisé", "ok");
    if (!side) fx.note("Vérifié", texte("{moi} n'est pas un robot. Juste un virus."), "ok", "win");
    await fx.wait(2000);
    await win.close();
  };

  return {
    /** Nouvel état reçu : affiche, répare ou retire ce qui a changé. `inHack` : attaques de l'intrusion. */
    sync(faults: Fault[], inHack: Set<string>) {
      last = faults;
      hacks = inHack;
      for (const c of forgotten) if (!faults.some((f) => f.c === c)) forgotten.delete(c);
      if (shown.length || faults.some((f) => isLive(f, serverNow()))) tick();
    },
    /** Création retirée par {moi} : sa fenêtre part tout de suite, sans résultat. */
    forget(cid: string) {
      if (last.some((f) => f.c === cid)) forgotten.add(cid);
      for (const s of shown) if (s.f.c === cid) void s.win?.close();
      shown = shown.filter((s) => s.f.c !== cid);
    },
    /** « Tout arrêter » : tout part d'un coup, sans résultat. */
    clear() {
      clearTimeout(timer);
      shown = [];
      last = [];
      ctx.layer.replaceChildren();
    },
    localPopups,
    localCaptcha,
  };
}

/** Pop-ups oubliées : elles restent rangées dans la barre. */
export function drawRestes(layer: HTMLElement, n: number, reduced: boolean, son: (i: number) => void) {
  layer.replaceChildren();
  for (let i = 0; i < n; i++) {
    const e = html(`<div class="k-reste"><span>Erreur</span><b>✕</b></div>`, layer);
    anim(e, reduced ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: "translateY(-240px)", opacity: 0 }, { transform: "none", opacity: 1 }], 300, { delay: i * 70 });
    son(i);
  }
}
