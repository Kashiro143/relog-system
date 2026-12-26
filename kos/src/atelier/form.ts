import { PATCHES } from "../barre/bugContent";
import { FACES, LOOKS, MAX, cleanText, type BugType, type Contenu, type ViewerAd } from "./model";
import { CHOICE_MAX, LOADS, MORE, PETIT_MAX, type Petit, type PetitType } from "./petit";

// Les champs d'une création, pour le viewer (atelier.html) et pour « Corriger » dans le
// dock. La frappe n'est jamais réécrite : le nettoyage ne touche que l'aperçu et l'envoi.

const COLORS: Record<ViewerAd["look"], [string, string, string]> = {
  gold: ["#5a2400", "#a86400", "#ffe14a"],
  love: ["#4a0a2e", "#b3124f", "#fff"],
  clean: ["#04343a", "#086570", "#9ff5ff"],
  coin: ["#1c1400", "#6b4a00", "#ffb81c"],
  vpn: ["#05060a", "#16305c", "#00d4ff"],
  meme: ["#ffe08a", "#fff7d6", "#231a00"],
};

export type Problem = { field: string; text: string; bit?: string };
export interface BugForm {
  /** Ce qui est écrit, tel quel. */
  value(): Contenu;
  /** Une création du même type. */
  set(c: Contenu): void;
  /** Montre le problème sous son champ et y va ; null l'efface. */
  problem(p: Problem | null): void;
}

let count = 0;
type Field = HTMLInputElement | HTMLTextAreaElement;

const line = (id: string, label: string, max: number, hint: string, big = false) =>
  `<div class="bf-line"><label for="${id}">${label}</label><output for="${id}"></output>
    ${big ? `<textarea id="${id}" rows="2" maxlength="${max}" placeholder="${hint}"></textarea>` : `<input id="${id}" maxlength="${max}" autocomplete="off" placeholder="${hint}" />`}
    <p class="err" id="${id}-err"></p></div>`;

const pick = (id: string, label: string, options: [value: string, label: string][]) =>
  `<div class="bf-line"><label for="${id}">${label}</label><select id="${id}"><option value="">Au choix du K-OS</option>${options.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>`;
/** Le volet de ce qui est facultatif. */
const plus = (inside: string) => `<details><summary>Aller plus loin (facultatif)</summary><div class="bf-plus">${inside}</div></details>`;
const lines = (id: string, n: number, label: (i: number) => string, max: number) => `<div class="bf-bits">${Array.from({ length: n }, (_, i) => line(`${id}${i}`, label(i), max, "Choisi par le K-OS")).join("")}</div>`;
/** Le champ où se trouve ce texte nettoyé. */
const holding = (list: Field[], text = "") => list.find((f) => cleanText(f.value, f.maxLength) === text) ?? list[0];

/** Ce que tous les champs font : compter près de la limite, montrer ou effacer une erreur. */
function wire(root: HTMLElement, texts: Field[], onInput: () => void) {
  const counts = () => texts.forEach((f) => (f.parentElement!.querySelector("output")!.textContent = f.value.length > f.maxLength * 0.8 ? `${f.value.length}/${f.maxLength}` : ""));
  const clear = () => {
    root.querySelectorAll("[aria-invalid]").forEach((f) => (f.removeAttribute("aria-invalid"), f.removeAttribute("aria-describedby")));
    root.querySelectorAll(".err").forEach((e) => (e.textContent = ""));
  };
  root.oninput = () => {
    counts();
    clear();
    onInput();
  };
  return {
    clear,
    refresh: () => (clear(), counts()),
    fail(f: Field, err: HTMLElement, text: string) {
      f.setAttribute("aria-invalid", "true");
      f.setAttribute("aria-describedby", err.id);
      err.textContent = text;
      f.focus();
    },
  };
}
const errOf = (f: Field) => f.parentElement!.querySelector<HTMLElement>(".err")!;

/** Les champs suivent le type de `c`. */
export const mountBugForm = (root: HTMLElement, c: Contenu, onInput: () => void): BugForm => (c.petit ? mountPetitForm(root, c.petit, onInput) : mountAdForm(root, c.ad, onInput));

function mountAdForm(root: HTMLElement, ad: ViewerAd, onInput: () => void): BugForm {
  const id = `bf${count++}`;
  root.innerHTML = `<div class="bf-form">
    <fieldset class="bf-looks"><legend>Style</legend>${LOOKS.map((l) => `<label title="${l.label}" style="--a:${COLORS[l.id][0]};--b:${COLORS[l.id][1]};--t:${COLORS[l.id][2]}"><input type="radio" name="${id}-look" value="${l.id}" aria-label="${l.label}" /></label>`).join("")}</fieldset>
    ${line(`${id}-title`, "Titre", MAX.title, "Ex. : Ton clavier t'aime")}${line(`${id}-text`, "Texte", MAX.text, "Ex. : 104 touches veulent te parler ce soir.", true)}${line(`${id}-cta`, "Bouton", MAX.cta, "Ex. : Je craque")}
    ${plus(`${line(`${id}-star`, "Étoile", MAX.star, "100 % GRATUIT")}${pick(`${id}-face`, "Réaction à côté", FACES.map((f) => [f.id, f.label]))}${lines(`${id}-bit`, MAX.bits, (i) => `Autocollant ${i + 1}`, MAX.bit)}`)}</div>`;
  const texts = ["title", "text", "cta", "star", ...Array.from({ length: MAX.bits }, (_, i) => `bit${i}`)].map((n) => root.querySelector<Field>(`#${id}-${n}`)!);
  const [title, text, cta, star, ...bits] = texts;
  const details = root.querySelector("details")!;
  const face = root.querySelector<HTMLSelectElement>(`#${id}-face`)!;
  const looks = [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")];
  const w = wire(root, texts, onInput);
  const form: BugForm = {
    value: () => ({ ad: { look: (looks.find((l) => l.checked)?.value ?? "gold") as ViewerAd["look"], title: title.value, text: text.value, cta: cta.value, bits: bits.map((b) => b.value), star: star.value, ...(face.value && { face: face.value as ViewerAd["face"] }) } }),
    set({ ad: a }) {
      if (!a) return;
      looks.forEach((l) => (l.checked = l.value === a.look));
      [title.value, text.value, cta.value] = [a.title, a.text, a.cta];
      bits.forEach((b, i) => (b.value = a.bits[i] ?? ""));
      star.value = a.star ?? "";
      face.value = a.face ?? "";
      details.open = a.bits.some(Boolean) || !!a.star || !!a.face;
      w.refresh();
    },
    problem(p) {
      w.clear();
      if (!p) return;
      if (p.field === "bits" || p.field === "star") details.open = true;
      const f = p.field === "bits" ? holding(bits, p.bit) : ({ text, cta, star }[p.field] ?? title);
      w.fail(f, errOf(f), p.text);
    },
  };
  form.set({ ad });
  return form;
}

const PETIT_LABEL: Record<PetitType, [label: string, hint: string]> = {
  popup: ["Message", "Ex. : Cette fenêtre a faim"],
  maj: ["Note", "Ex. : Le bouton Démarrer démarre enfin"],
  bleu: ["Cause", "Ex. : le hamster est parti en pause"],
  captcha: ["Question", "Ex. : Que mange un virus ?"],
  scan: ["Fichier 1", "Ex. : sieste.exe … toujours active"],
};
const MORE_LABEL: Record<PetitType, (i: number) => string> = { popup: (i) => `Message ${i + 2}`, maj: (i) => `Note ${i + 2}`, bleu: (i) => `Module ${i + 1}`, captcha: () => "", scan: (i) => `Fichier ${i + 2}` };
const CHOICE_HINTS = ["Ex. : Des cookies", "Ex. : Tes fichiers", "Ex. : Rien, il est au régime"];

function mountPetitForm(root: HTMLElement, petit: Petit, onInput: () => void): BugForm {
  const { type } = petit;
  const id = `bf${count++}`;
  const asks = type === "captcha";
  const [label, hint] = PETIT_LABEL[type];
  root.innerHTML = `<div class="bf-form">${line(`${id}-text`, label, PETIT_MAX[type], hint, true)}
    ${asks ? `<fieldset class="bf-reps"><legend>Coche la bonne réponse.</legend>${CHOICE_HINTS.map((h, i) => `<div><input type="radio" name="${id}-good" value="${i}" aria-label="La réponse ${i + 1} est la bonne" />${line(`${id}-c${i}`, `Réponse ${i + 1}`, CHOICE_MAX, h)}</div>`).join("")}<p class="err" id="${id}-good-err"></p></fieldset>` : plus(`${lines(`${id}-more`, MORE[type].n, MORE_LABEL[type], MORE[type].max)}${type === "maj" ? `${lines(`${id}-load`, LOADS.n, (i) => `Chargement ${i + 1}`, LOADS.max)}${pick(`${id}-patch`, "Effet sur la barre", PATCHES.map((p, i) => [String(i), p.name]))}` : ""}`)}</div>`;
  const all = (name: string) => [...root.querySelectorAll<HTMLInputElement>(`input[id^="${id}-${name}"]`)];
  const [more, loads] = [all("more"), all("load")];
  const patch = root.querySelector<HTMLSelectElement>(`#${id}-patch`);
  const details = root.querySelector("details");
  const text = root.querySelector<Field>(`#${id}-text`)!;
  const choices = [...root.querySelectorAll<HTMLInputElement>(".bf-reps .bf-line input")];
  const goods = [...root.querySelectorAll<HTMLInputElement>("input[type=radio]")];
  // Un message tient sur une ligne : Entrée n'en ajoute pas, comme dans les autres champs elle envoie.
  text.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key !== "Enter" || (e as KeyboardEvent).isComposing) return;
    e.preventDefault();
    text.form?.requestSubmit();
  });
  const w = wire(root, [text, ...choices, ...more, ...loads], onInput);
  const form: BugForm = {
    value() {
      if (!asks) return { petit: { type, text: text.value, more: more.map((m) => m.value), ...(patch && { loads: loads.map((l) => l.value), ...(patch.value && { patch: Number(patch.value) }) }) } };
      const good = goods.findIndex((g) => g.checked);
      return { petit: { type, text: text.value, choices: choices.map((c) => c.value) as Petit["choices"], ...(good >= 0 && { good: good as Petit["good"] }) } };
    },
    set({ petit: p }) {
      if (!p) return;
      text.value = p.text;
      choices.forEach((c, i) => (c.value = p.choices?.[i] ?? ""));
      goods.forEach((g, i) => (g.checked = p.good === i));
      more.forEach((m, i) => (m.value = p.more?.[i] ?? ""));
      loads.forEach((l, i) => (l.value = p.loads?.[i] ?? ""));
      if (patch) patch.value = String(p.patch ?? "");
      if (details) details.open = [...(p.more ?? []), ...(p.loads ?? [])].some(Boolean) || p.patch !== undefined;
      w.refresh();
    },
    problem(p) {
      w.clear();
      if (!p) return;
      if (p.field === "good") return w.fail(goods[0], root.querySelector(`#${id}-good-err`)!, p.text);
      if (details && (p.field === "more" || p.field === "loads")) {
        details.open = true;
        const f = holding(p.field === "more" ? more : loads, p.bit);
        return w.fail(f, errOf(f), p.text);
      }
      const f = p.field.startsWith("choice") ? choices[Number(p.field.slice(6))] : text;
      w.fail(f, errOf(f), p.text);
    },
  };
  form.set({ petit });
  return form;
}

/** Une création vide de ce type. */
export const emptyOf = (type: BugType): Contenu => (type === "pub" ? { ad: { look: "gold", title: "", text: "", cta: "", bits: [] } } : { petit: { type, text: "", ...(type === "captcha" && { choices: ["", "", ""] as Petit["choices"] }) } });
