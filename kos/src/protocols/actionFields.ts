import type { Voix } from "./voix";
import type { ObsClient } from "../obs/obsClient";
import { obsAllSources, obsFilters, obsSceneSources, obsScenes } from "./obsActions";
import { addSound, playSound, type SoundMeta } from "./sounds";
import type { ObsFilterFields, ObsSceneFields, ObsSourceFields, SoundFields, TerminalFields } from "./timeline";
import { clampNum, type SpeakFields } from "./recipe";

// Champs des actions « son », « Terminal » et « OBS », partagés par le mode
// simple (liste d'étapes) et le studio : les deux modifient le même objet.

export type ExtraAction =
  | ({ type: "sound" } & SoundFields)
  | ({ type: "terminal" } & TerminalFields)
  | ({ type: "obs-scene" } & ObsSceneFields)
  | ({ type: "obs-source" } & ObsSourceFields)
  | ({ type: "obs-filter" } & ObsFilterFields);

export interface FieldContext {
  sounds: () => SoundMeta[];
  /** Un son vient d'être importé (pour rafraîchir les listes). */
  onSoundAdded: (s: SoundMeta) => void;
  obs: () => ObsClient | null;
  /** Une valeur a changé (le studio redessine, le mode simple ne fait rien). */
  onChange: () => void;
  feedback: (text: string) => void;
}

export const isExtraAction = (a: { type: string }): a is ExtraAction => ["sound", "terminal", "obs-scene", "obs-source", "obs-filter"].includes(a.type);

let listSeq = 0;

function label(text: string, input: HTMLElement) {
  const l = document.createElement("label");
  l.append(text, input);
  return l;
}

/** Champ texte avec suggestions (listes lues dans OBS quand il est connecté). */
export function suggest(text: string, value: string, onInput: (v: string) => void, load: (() => Promise<string[]>) | null, ctx: FieldContext) {
  const inp = document.createElement("input");
  inp.value = value;
  inp.placeholder = ctx.obs()?.connected ? "choisis ou tape le nom" : "nom exact (OBS non connecté)";
  const dl = document.createElement("datalist");
  dl.id = `kos-dl-${++listSeq}`;
  inp.setAttribute("list", dl.id);
  inp.addEventListener("input", () => {
    onInput(inp.value);
    ctx.onChange();
  });
  const refill = () => {
    const obs = ctx.obs();
    if (!load || !obs?.connected) return;
    load()
      .then((names) => dl.replaceChildren(...names.map((n) => new Option(n, n))))
      .catch(() => {});
  };
  inp.addEventListener("focus", refill);
  refill();
  const l = label(text, inp);
  l.appendChild(dl);
  return l;
}

function check(text: string, value: boolean, onChange: (v: boolean) => void, ctx: FieldContext) {
  const l = document.createElement("label");
  l.className = "row";
  const inp = document.createElement("input");
  inp.type = "checkbox";
  inp.checked = value;
  inp.addEventListener("change", () => {
    onChange(inp.checked);
    ctx.onChange();
  });
  l.append(inp, text);
  return l;
}

function choice<T extends string>(text: string, options: [T, string][], value: T, onChange: (v: T) => void, ctx: FieldContext) {
  const s = document.createElement("select");
  for (const [v, t] of options) s.appendChild(new Option(t, v));
  s.value = value;
  s.addEventListener("change", () => {
    onChange(s.value as T);
    ctx.onChange();
  });
  return label(text, s);
}

export function actionFields(a: ExtraAction, ctx: FieldContext): HTMLElement[] {
  if (a.type === "sound") {
    const sel = document.createElement("select");
    const fill = () => {
      const list = ctx.sounds();
      sel.replaceChildren(new Option(list.length ? "— choisir un son —" : "— importe un son —", ""), ...list.map((s) => new Option(s.name, s.id)));
      if (a.sound && !list.some((s) => s.id === a.sound)) sel.appendChild(new Option(`${a.name || "son"} (absent de ce navigateur)`, a.sound));
      sel.value = a.sound;
    };
    fill();
    sel.addEventListener("change", () => {
      a.sound = sel.value;
      a.name = ctx.sounds().find((s) => s.id === sel.value)?.name ?? a.name;
      ctx.onChange();
    });
    const file = document.createElement("input");
    file.type = "file";
    file.accept = "audio/*,.ogg,.mp3,.wav";
    file.hidden = true;
    const imp = document.createElement("button");
    imp.type = "button";
    imp.className = "btn-sm";
    imp.textContent = "Importer…";
    imp.addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      const f = file.files?.[0];
      file.value = "";
      if (!f) return;
      try {
        const s = await addSound(f);
        ctx.onSoundAdded(s);
        a.sound = s.id;
        a.name = s.name;
        fill();
        ctx.onChange();
        ctx.feedback(`Son « ${s.name} » importé ✓`);
      } catch (e) {
        ctx.feedback((e as Error).message);
      }
    });
    const play = document.createElement("button");
    play.type = "button";
    play.className = "btn-sm";
    play.textContent = "▶";
    play.title = "Écouter";
    play.addEventListener("click", () => a.sound && playSound(a.sound, a.volume));
    const vol = document.createElement("input");
    vol.type = "range";
    vol.min = "0";
    vol.max = "1";
    vol.step = "0.05";
    vol.value = String(a.volume);
    vol.addEventListener("input", () => {
      a.volume = Number(vol.value);
      ctx.onChange();
    });
    return [label("Son", sel), imp, play, file, label("volume", vol), check("attendre la fin du son", a.wait, (v) => (a.wait = v), ctx)];
  }
  if (a.type === "terminal") {
    const t = document.createElement("input");
    t.value = a.text;
    t.placeholder = "{pseudo} a infecté le flux";
    t.addEventListener("input", () => {
      a.text = t.value.slice(0, 500);
      ctx.onChange();
    });
    const d = document.createElement("input");
    d.type = "number";
    d.min = "0";
    d.max = "120";
    d.step = "0.5";
    d.value = String(a.dur / 1000);
    d.addEventListener("input", () => {
      a.dur = Math.max(0, Math.min(120000, Math.round((Number(d.value) || 0) * 1000)));
      ctx.onChange();
    });
    return [label("Texte ({message}, {pseudo})", t), check("alerte rouge (raid)", a.raid, (v) => (a.raid = v), ctx), label("effacé après (s, 0 = reste)", d)];
  }
  const obs = () => ctx.obs()!;
  if (a.type === "obs-scene") return [suggest("Scène", a.scene, (v) => (a.scene = v), () => obsScenes(obs()), ctx)];
  if (a.type === "obs-source")
    return [
      suggest("Scène", a.scene, (v) => (a.scene = v), () => obsScenes(obs()), ctx),
      suggest("Source", a.source, (v) => (a.source = v), () => obsSceneSources(obs(), a.scene), ctx),
      choice("Action", [["toggle", "Inverser"], ["show", "Afficher"], ["hide", "Masquer"]], a.mode, (v) => (a.mode = v), ctx),
    ];
  return [
    suggest("Source", a.source, (v) => (a.source = v), () => obsAllSources(obs()), ctx),
    suggest("Filtre", a.filter, (v) => (a.filter = v), () => obsFilters(obs(), a.source), ctx),
    choice("Action", [["toggle", "Inverser"], ["on", "Activer"], ["off", "Couper"]], a.mode, (v) => (a.mode = v), ctx),
  ];
}

export const ACTION_ICONS: Record<string, string> = {
  speak: "🗣 Parler",
  smoke: "💨 Fumigène",
  kill: "🎯 Kill",
  "emote-rain": "🌧 Pluie",
  sound: "🔊 Son",
  terminal: "⌨ Terminal",
  "obs-scene": "🎬 Scène OBS",
  "obs-source": "👁 Source OBS",
  "obs-filter": "✨ Filtre OBS",
};

/** Champs de « Parler » : texte, voix du navigateur courant, vitesse, hauteur, bulle. */
export function speakFields(s: SpeakFields, voices: () => Voix[], onChange: () => void): HTMLElement[] {
  const t = document.createElement("input");
  t.className = "wide";
  t.value = s.text;
  t.placeholder = "{pseudo} dit : {message}";
  t.setAttribute("aria-label", "Texte à lire");
  t.addEventListener("input", () => {
    s.text = t.value;
    onChange();
  });
  const sel = document.createElement("select");
  const list = voices().length ? voices() : [{ name: s.voice } as Voix];
  for (const v of list) sel.appendChild(new Option(v.name.replace(/^Microsoft /, ""), v.name));
  if (![...sel.options].some((o) => o.value === s.voice)) sel.appendChild(new Option(`${s.voice.replace(/^Microsoft /, "")} (absente ici)`, s.voice));
  sel.value = s.voice;
  sel.addEventListener("change", () => {
    s.voice = sel.value;
    onChange();
  });
  const num = (text: string, key: "rate" | "pitch", min: number, max: number) => {
    const inp = document.createElement("input");
    inp.type = "number";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = "0.1";
    inp.value = String(s[key]);
    inp.addEventListener("input", () => {
      s[key] = clampNum(inp.value, min, max, 1);
      onChange();
    });
    return label(text, inp);
  };
  const cap = document.createElement("label");
  cap.className = "row";
  const c = document.createElement("input");
  c.type = "checkbox";
  c.checked = s.caption;
  c.addEventListener("change", () => {
    s.caption = c.checked;
    onChange();
  });
  cap.append(c, "bulle de texte");
  return [t, label("Voix", sel), num("vitesse", "rate", 0.5, 2), num("hauteur", "pitch", 0, 2), cap];
}
