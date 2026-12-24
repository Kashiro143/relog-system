import { LOOKS, MAX, cleanText, type AdField, type ViewerAd } from "./model";

// Les champs d'une pub, pour le viewer (atelier.html) et pour « Corriger » dans le
// dock. La frappe n'est jamais réécrite : le nettoyage ne touche que l'aperçu et l'envoi.

const COLORS: Record<ViewerAd["look"], [string, string, string]> = {
  gold: ["#5a2400", "#a86400", "#ffe14a"],
  love: ["#4a0a2e", "#b3124f", "#fff"],
  clean: ["#04343a", "#086570", "#9ff5ff"],
  coin: ["#1c1400", "#6b4a00", "#ffb81c"],
  vpn: ["#05060a", "#16305c", "#00d4ff"],
  meme: ["#ffe08a", "#fff7d6", "#231a00"],
};

export interface AdForm {
  /** Ce qui est écrit, tel quel. */
  value(): ViewerAd;
  set(ad: ViewerAd): void;
  /** Montre le problème sous son champ et y va ; null l'efface. */
  problem(p: { field: AdField; text: string; bit?: string } | null): void;
}

let count = 0;

export function mountAdForm(root: HTMLElement, ad: ViewerAd, onInput: () => void): AdForm {
  const id = `ad${count++}`;
  const line = (name: string, label: string, max: number, hint: string, big = false) =>
    `<div class="ad-line"><label for="${id}-${name}">${label}</label><output for="${id}-${name}"></output>
    ${big ? `<textarea id="${id}-${name}" rows="2" maxlength="${max}" placeholder="${hint}"></textarea>` : `<input id="${id}-${name}" maxlength="${max}" autocomplete="off" placeholder="${hint}" />`}
    <p class="err" id="${id}-${name}-err"></p></div>`;
  root.innerHTML = `<div class="ad-form">
    <fieldset class="ad-looks"><legend>Style</legend>${LOOKS.map((l) => `<label title="${l.label}" style="--a:${COLORS[l.id][0]};--b:${COLORS[l.id][1]};--t:${COLORS[l.id][2]}"><input type="radio" name="${id}-look" value="${l.id}" aria-label="${l.label}" /></label>`).join("")}</fieldset>
    ${line("title", "Titre", MAX.title, "Ex. : Ton clavier t'aime")}${line("text", "Texte", MAX.text, "Ex. : 104 touches veulent te parler ce soir.", true)}${line("cta", "Bouton", MAX.cta, "Ex. : Je craque")}
    <details><summary>Autocollants (facultatif)</summary><div class="ad-bits">${Array.from({ length: MAX.bits }, (_, i) => line(`bit${i}`, `Autocollant ${i + 1}`, MAX.bit, "Choisi par le K-OS")).join("")}</div></details></div>`;
  const field = (name: string) => root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}-${name}`)!;
  const texts = ["title", "text", "cta", ...Array.from({ length: MAX.bits }, (_, i) => `bit${i}`)].map(field);
  const [title, text, cta, ...bits] = texts;
  const details = root.querySelector("details")!;
  const looks = [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")];
  /** Le compte n'apparaît que près de la limite. */
  const counts = () => texts.forEach((f) => (f.parentElement!.querySelector("output")!.textContent = f.value.length > f.maxLength * 0.8 ? `${f.value.length}/${f.maxLength}` : ""));
  const clear = () =>
    texts.forEach((f) => {
      f.removeAttribute("aria-invalid");
      f.removeAttribute("aria-describedby");
      f.parentElement!.querySelector(".err")!.textContent = "";
    });
  const form: AdForm = {
    value: () => ({ look: (looks.find((l) => l.checked)?.value ?? "gold") as ViewerAd["look"], title: title.value, text: text.value, cta: cta.value, bits: bits.map((b) => b.value) }),
    set(a) {
      looks.forEach((l) => (l.checked = l.value === a.look));
      [title.value, text.value, cta.value] = [a.title, a.text, a.cta];
      bits.forEach((b, i) => (b.value = a.bits[i] ?? ""));
      details.open = a.bits.some(Boolean);
      clear();
      counts();
    },
    problem(p) {
      clear();
      if (!p) return;
      const f = { title, text, cta, bits: bits.find((b) => cleanText(b.value, MAX.bit) === p.bit) ?? bits[0] }[p.field];
      if (p.field === "bits") details.open = true;
      f.setAttribute("aria-invalid", "true");
      f.setAttribute("aria-describedby", `${f.id}-err`);
      f.parentElement!.querySelector(".err")!.textContent = p.text;
      f.focus();
    },
  };
  root.oninput = () => {
    counts();
    clear();
    onInput();
  };
  form.set(ad);
  return form;
}
