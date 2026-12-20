import "./fault.css";
import { popupLineOf, questionOf, type Fault } from "./faults";

// Le dessin d'une panne : fenêtre d'erreur à fermer ou captcha à résoudre.
// Partagé par la page K-OS Défense et par les vraies fenêtres de la coque.

export interface FaultView {
  el: HTMLElement;
  /** L'élément est gardé d'un état à l'autre : un clic ou le focus ne se perd pas. */
  update(f: Fault, left: number, busy: boolean, error: string): void;
}

function el(cls: string, text = "", tag = "div"): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

export function createFaultView(f: Fault, on: { close(): void; answer(choice: number): void }): FaultView {
  const captcha = f.kind === "captcha";
  const box = el(`win ${f.kind}`, "", "section");
  const time = el("", "", "time");
  const head = el("", "", "header");
  head.append(el("", captcha ? "Prouve que tu n'es pas un virus" : "Erreur système", "span"), time);
  const txt = el("txt", captcha ? "" : popupLineOf(f.n), "p");
  const fail = el("fail", "", "p");
  fail.setAttribute("role", "alert");
  const buttons: HTMLElement[] = [];
  const body = el("bd");
  body.append(el("who", `Attaque de ${f.user}`, "p"), txt, fail);
  if (captcha) {
    const choices = el("choices");
    for (let i = 0; i < 3; i++) {
      const b = el("btn", "", "button");
      b.addEventListener("click", () => on.answer(i));
      buttons.push(b);
    }
    choices.append(...buttons);
    body.append(choices);
  } else {
    const x = el("", "✕", "button");
    x.setAttribute("aria-label", "Fermer la fenêtre");
    x.addEventListener("click", () => on.close());
    head.append(x);
  }
  box.append(head, body);

  const ask = (n: number) => {
    const q = questionOf(n);
    txt.textContent = q.q;
    buttons.forEach((b, i) => b.replaceChildren(el("", String(i + 1), "kbd"), q.choices[i]));
  };
  if (captcha) ask(f.n);

  let n = f.n;
  let wrong = "";
  return {
    el: box,
    update(next, left, busy, error) {
      if (captcha && next.n !== n) {
        ask((n = next.n));
        wrong = "ÉCHEC. Nouvelle question.";
      }
      const msg = error || wrong;
      if (fail.textContent !== msg) fail.textContent = msg;
      time.textContent = `${left} s`;
      box.classList.toggle("busy", busy);
    },
  };
}
