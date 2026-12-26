import "./fault.css";
import { CANCEL_LINES } from "./bugContent";
import { BUTTONS, CANCEL_BUTTON, POPUP_EVERY_MS, spanOf, popupLineOf, questionOf, type Fault } from "./faults";
import { CRANS } from "./epreuve";
import { BUGS } from "./model";
import { THEME_VARS, TILE_LABEL, TILE_STYLE, icon, tile } from "./fx/theme";
import { texte } from "./identite";

// Le dessin d'une panne : fenêtre d'erreur à fermer ou captcha à résoudre.
// Partagé par la page K-OS Défense et par les vraies fenêtres de la coque.

export interface FaultView {
  el: HTMLElement;
  /** L'élément est gardé d'un état à l'autre : un clic ou le focus ne se perd pas. */
  update(f: Fault, left: number, busy: boolean, error: string): void;
  /** Touche du clavier (page seulement). true si elle a servi. */
  key(k: string): boolean;
}

function el(cls: string, text = "", tag = "div"): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

/** Couleurs et polices communes, posées une fois. */
export function injectTheme() {
  if (document.getElementById("k-theme")) return;
  const s = document.createElement("style");
  s.id = "k-theme";
  s.textContent = `:root { ${THEME_VARS} }\n${TILE_STYLE}`;
  document.head.append(s);
}

const PICKS = 3;

export function createFaultView(f: Fault, on: { close(): void; answer(picks: number[]): void }): FaultView {
  injectTheme();
  const captcha = f.kind === "captcha";
  const button = f.kind === "bouton" ? (BUTTONS[f.n] ?? BUTTONS[0]) : null;
  const trial = f.kind === "delester" || f.kind === "recharger" ? f.kind : null;
  const name = trial ? (trial === "delester" ? "Surcharge" : "Corruption") : button ? (BUGS.find((b) => b.id === button.bug)?.title ?? "") : "";
  const box = el(`win ${f.kind}`, "", "section");
  const time = el("", "", "time");
  const head = el("", "", "header");
  const title = el("tb");
  title.innerHTML = icon(captcha || button || trial ? "power" : "fleches");
  title.append(el("", captcha ? "Captcha K-OS" : name || "Erreur", "span"));
  head.append(title, el("hz"), time);
  const txt = el("txt", captcha || button || trial ? "" : (f.petit?.text ?? texte(popupLineOf(f.n), f.user)), "p");
  if (txt.textContent!.length > 40) txt.classList.add("long");
  const fail = el("fail", "", "p");
  fail.setAttribute("role", "alert");
  const body = el("bd");
  body.append(el("who", `Attaque de ${f.user}`, "p"), txt, fail);
  const bar = el("life");
  bar.append(el("", "", "i"));
  const fill = bar.firstElementChild as HTMLElement;

  let picks: number[] = [];
  let cells: HTMLButtonElement[] = [];
  const area = el("");
  const ok = el("ok", "", "button") as HTMLButtonElement;
  const asked = () => questionOf({ n, petit: f.petit });
  const question = () => asked().kind === "question";
  const show = () => {
    cells.forEach((c, i) => c.setAttribute("aria-pressed", String(picks.includes(i))));
    ok.textContent = picks.length === PICKS ? "Valider" : `${picks.length} / ${PICKS}`;
    ok.disabled = picks.length !== PICKS;
  };
  const pick = (i: number) => {
    if (question()) return on.answer([i]);
    // Une 4e case remplace la plus ancienne : pas besoin de décocher d'abord.
    picks = picks.includes(i) ? picks.filter((p) => p !== i) : [...picks, i].slice(-PICKS);
    show();
  };
  const ask = () => {
    const c = asked();
    // Écrit par un viewer : tel quel, sans {moi}.
    const t = (s: string) => (c.raw ? s : texte(s));
    picks = [];
    txt.textContent = c.kind === "question" ? t(c.q.q) : "Prouve que tu n'es pas un robot : clique les 3 vrais power";
    area.className = c.kind === "question" ? "choices" : "grid";
    cells = (c.kind === "question" ? c.q.choices : c.tiles).map((x, i) => {
      const b = el("", "", "button") as HTMLButtonElement;
      if (c.kind === "question") b.append(el("", String(i + 1), "kbd"), t(x));
      else {
        b.innerHTML = tile(c.tiles[i]);
        b.setAttribute("aria-label", `Case ${i + 1}, ${TILE_LABEL[c.tiles[i]]}`);
      }
      b.addEventListener("click", () => pick(i));
      return b;
    });
    area.replaceChildren(...cells);
    ok.hidden = c.kind === "question";
    if (c.kind !== "question") show();
  };
  let n = f.n;
  const big = el("big", button?.label ?? "", "button");
  let refused = 0;
  const crans = el("crans");
  crans.setAttribute("role", "img");
  if (trial) {
    big.textContent = trial === "delester" ? "Délester" : "Recharger";
    big.addEventListener("click", () => on.close());
    txt.remove();
    if (trial === "recharger") {
      crans.append(...Array.from({ length: CRANS }, () => el("", "", "i")));
      body.append(crans);
    }
    body.append(big, bar);
  } else if (button) {
    // « Annuler » ne répare rien : il répond.
    big.addEventListener("click", () => (f.n === CANCEL_BUTTON ? (big.textContent = CANCEL_LINES[refused++ % CANCEL_LINES.length]) : on.close()));
    txt.remove();
    body.append(big, bar);
  } else if (captcha) {
    ok.addEventListener("click", () => on.answer(picks));
    const foot = el("foot");
    foot.append(bar, ok);
    body.append(area, foot);
    ask();
  } else {
    const x = el("x", "✕", "button");
    x.setAttribute("aria-label", "Fermer la fenêtre");
    x.addEventListener("click", () => on.close());
    head.append(x);
    // Pendant une intrusion, elle ne se multiplie pas : rien à montrer.
    bar.hidden = !f.until;
    body.append(bar);
  }
  box.append(head, body);

  let wrong = "";
  return {
    el: box,
    update(next, left, busy, error) {
      if (captcha && next.n !== n) {
        n = next.n;
        ask();
        wrong = "ÉCHEC. Nouveau captcha.";
      }
      const msg = error || wrong;
      if (fail.textContent !== msg) fail.textContent = msg;
      time.textContent = `${left} s`;
      // Une épreuve se clique plusieurs fois de suite : elle ne pâlit pas entre deux.
      box.classList.toggle("busy", busy && !trial);
      if (trial === "recharger") {
        [...crans.children].forEach((c, i) => c.classList.toggle("on", i < next.n));
        crans.setAttribute("aria-label", `${next.n} crans sur ${CRANS}`);
        box.classList.toggle("rouge", !!next.rouge);
        const label = next.rouge ? "Attends !" : "Recharger";
        if (big.textContent !== label) big.textContent = label;
      }
      // Captcha : temps restant. Pop-up : temps avant qu'elle en ouvre une autre.
      const every = POPUP_EVERY_MS / 1000;
      const total = spanOf(next) / 1000;
      const part = captcha || button || trial ? left / total : next.until ? (left % every || every) / every : 0;
      fill.style.transform = `scaleX(${part})`;
    },
    key(k) {
      if ((button || trial) && k === "Enter") return big.click(), true;
      if (!captcha) return false;
      const i = Number(k) - 1;
      if (cells[i]) pick(i);
      else if (k === "Enter" && !ok.hidden && !ok.disabled) on.answer(picks);
      else return false;
      return true;
    },
  };
}
