import { EMPTY_FORM, LIMITS, fromApi, toBody, validate, type ApiReward, type RewardForm } from "../twitch/rewardsModel";
import type { Row } from "./model";

// Réglages d'une récompense, ouverts sous sa ligne. Le prix d'une récompense
// existante se change dans la liste, pas ici.

let serial = 0;
const box = (id: string, text: string, on: boolean) => `<label class="check"><input type="checkbox" id="${id}" ${on ? "checked" : ""} /> ${text}</label>`;

export interface FormHandlers {
  /** Rejette avec un message lisible si Twitch refuse. */
  save(body: Record<string, unknown>, title: string): Promise<void>;
  close(): void;
  remove?(): Promise<void>;
}

export function rewardForm(row: Row | null, on: FormHandlers): HTMLElement {
  const old: ApiReward | undefined = row?.reward;
  const f: RewardForm = old ? fromApi(old) : EMPTY_FORM;
  // Bug ou Atelier : K-OS a besoin de la file (pour rembourser) et, pour l'Atelier, du texte (le code).
  const linked = !!(row?.bug || row?.kind);
  const n = `rf${serial++}-`;
  const el = document.createElement("form");
  el.className = "form full";
  el.noValidate = true;
  const limit = (id: string, text: string, checked: boolean, value: number) => `<div class="limit">${box(`${n}${id}-on`, text, checked)}<input id="${n}${id}" type="number" min="1" step="1" value="${value}" aria-label="${text}" /></div>`;
  el.innerHTML = `
    <div class="field"><label for="${n}title">Titre</label><input id="${n}title" maxlength="${LIMITS.title}" autocomplete="off" /></div>
    ${old ? "" : `<div class="field"><label for="${n}cost">Prix en points</label><input id="${n}cost" type="number" min="1" step="1" value="${f.cost}" /></div>`}
    <div class="field"><label for="${n}color">Couleur</label><input id="${n}color" type="color" value="${f.color}" /></div>
    <div class="field full"><label for="${n}prompt">Texte affiché au viewer</label><textarea id="${n}prompt" maxlength="${LIMITS.prompt}"></textarea></div>
    ${limit("cd", "Délai entre deux achats (secondes)", f.cooldownOn, f.cooldown)}
    ${limit("ms", "Maximum par live", f.maxStreamOn, f.maxStream)}
    ${limit("mu", "Maximum par viewer et par live", f.maxUserOn, f.maxUser)}
    ${box(`${n}enabled`, "Visible par les viewers", f.enabled)}
    ${linked ? "" : box(`${n}input`, "Le viewer écrit un texte", f.input) + box(`${n}skip`, "Validée tout de suite (pas de remboursement possible)", f.skipQueue)}
    <p class="hint full" style="margin: 0">L'image se change sur Twitch.</p>
    <div class="btn-row full"><button class="btn-sm primary" type="submit">${old ? "Enregistrer" : "Créer"}</button><button class="btn-sm" type="button" data-close>Fermer</button>${on.remove ? `<button class="btn-sm danger end" type="button" data-remove>Supprimer</button>` : ""}</div>
    <div class="feedback full" role="status"></div>`;
  const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => el.querySelector<T>(`#${n}${id}`)!;
  $("title").value = f.title;
  $<HTMLTextAreaElement>("prompt").value = f.prompt;
  const sync = () => {
    for (const id of ["cd", "ms", "mu"]) $(id).disabled = !$(`${id}-on`).checked;
  };
  el.addEventListener("change", sync);
  sync();

  const fb = el.querySelector<HTMLElement>(".feedback")!;
  const fail = (text: string) => {
    fb.className = "feedback full err";
    fb.textContent = text;
  };
  const buttons = [...el.querySelectorAll("button")];
  const run = async (p: Promise<void>) => {
    fb.textContent = "";
    for (const b of buttons) b.disabled = true;
    await p.catch((e) => fail((e as Error).message));
    for (const b of buttons) b.disabled = false;
  };
  const num = (id: string) => ($(id).value.trim() === "" ? NaN : Number($(id).value));

  el.addEventListener("submit", (e) => {
    e.preventDefault();
    const next: RewardForm = {
      ...f,
      title: $("title").value,
      cost: old ? f.cost : num("cost"),
      color: $("color").value,
      prompt: $<HTMLTextAreaElement>("prompt").value,
      cooldownOn: $("cd-on").checked,
      cooldown: num("cd"),
      maxStreamOn: $("ms-on").checked,
      maxStream: num("ms"),
      maxUserOn: $("mu-on").checked,
      maxUser: num("mu"),
      enabled: $("enabled").checked,
      input: linked ? f.input : $("input").checked,
      skipQueue: linked ? f.skipQueue : $("skip").checked,
    };
    const problem = validate(next);
    if (problem) return fail(problem);
    const body = toBody(next, old ? "update" : "create");
    if (old) {
      // Le prix et la vente ont leur propre bouton : on n'écrase pas un changement fait entre-temps.
      delete body.cost;
      delete body.is_paused;
      if (f.prompt && !next.prompt.trim()) body.prompt = "";
    }
    void run(on.save(body, next.title.trim()));
  });
  el.querySelector("[data-close]")!.addEventListener("click", on.close);
  const del = el.querySelector<HTMLButtonElement>("[data-remove]");
  del?.addEventListener("click", () => {
    if (del.dataset.sure) return void run(on.remove!());
    del.dataset.sure = "1";
    del.textContent = "Sûr ? Les achats en attente ne seront pas remboursés";
    setTimeout(() => {
      delete del.dataset.sure;
      del.textContent = "Supprimer";
    }, 5000);
  });
  return el;
}
