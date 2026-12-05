import type { ObsClient } from "../obs/obsClient";
import { suggest, type FieldContext } from "./actionFields";
import { poseOfObs, studioHeightOf, studioWidthOf, type ObsXform } from "./camera";
import { AVATARS } from "./model";
import { GROOVE_LABELS, MOTION_LABELS, insertKeys, motionKeys, type MotionKind } from "./motions";
import { obsSceneSources, obsScenes } from "./obsActions";
import { CLUB_SCENE, STAGE_PLANS, sample, upsertKey, type GrooveKind, type Layer, type LightType, type Pose, type StagePlan, type Timeline } from "./timeline";
import { layerHeight, layerWidth } from "./timelineView";

// Panneaux du studio pour le Club : plan, mouvement en boucle, foule,
// lumières, source OBS, caméra, menus « + Mouvement » et « + Angle ».

export interface ClubCtx {
  /** Tête de lecture (lue au moment du clic). */
  t: () => number;
  tl: Timeline;
  obs: () => ObsClient | null;
  /** Une valeur a changé. */
  changed: () => void;
  /** Redessine tout (après un changement de structure). */
  rebuild: () => void;
  feedback: (s: string) => void;
  field: FieldContext;
}

export const LIGHT_LABELS: Record<LightType, string> = {
  beam: "Faisceau",
  spot: "Spot au sol",
  wash: "Voile de couleur",
  dark: "Noir (ambiance)",
  flash: "Flash",
};

// ---------- Petits champs ----------
function label(text: string, input: HTMLElement) {
  const l = document.createElement("label");
  l.append(text, input);
  return l;
}
function h3(text: string) {
  const h = document.createElement("h3");
  h.textContent = text;
  return h;
}
function hint(text: string) {
  const p = document.createElement("p");
  p.className = "hint";
  p.textContent = text;
  return p;
}
function two(...els: HTMLElement[]) {
  const d = document.createElement("div");
  d.className = "two";
  d.append(...els);
  return d;
}
function button(text: string, fn: () => void, title = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn-sm";
  b.textContent = text;
  b.title = title;
  b.addEventListener("click", fn);
  return b;
}
function choice(text: string, options: [string, string][], value: string, onChange: (v: string) => void) {
  const s = document.createElement("select");
  for (const [v, t] of options) s.appendChild(new Option(t, v));
  s.value = value;
  s.addEventListener("change", () => onChange(s.value));
  return label(text, s);
}
/** Nombre ; appliqué à la validation (Entrée ou sortie du champ). */
function number(text: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void, type = "number") {
  const i = document.createElement("input");
  i.type = type;
  Object.assign(i, { min: String(min), max: String(max), step: String(step), value: String(value) });
  i.addEventListener("change", () => {
    const v = Number(i.value);
    onChange(Math.max(min, Math.min(max, Number.isFinite(v) && i.value !== "" ? v : value)));
  });
  return label(text, i);
}
function check(text: string, value: boolean, onChange: (v: boolean) => void) {
  const l = document.createElement("label");
  l.className = "row";
  const i = document.createElement("input");
  i.type = "checkbox";
  i.checked = value;
  i.addEventListener("change", () => onChange(i.checked));
  l.append(i, text);
  return l;
}

/** Panneau des propriétés Club d'un calque (plan, boucle, réglages selon la sorte). */
export function clubProps(l: Layer, ctx: ClubCtx): HTMLElement[] {
  const out: HTMLElement[] = [];
  const done = () => {
    ctx.changed();
    ctx.rebuild();
  };
  if (l.kind !== "obs" && l.kind !== "camera")
    out.push(
      choice("Plan", Object.entries(STAGE_PLANS) as [string, string][], l.plan ?? "ecran", (v) => {
        l.plan = v === "ecran" ? undefined : (v as StagePlan);
        done();
      }),
    );

  if (l.kind === "crowd" && l.crowd) out.push(...crowdFields(l, done));
  if (l.kind === "light" && l.light) out.push(...lightFields(l, done));
  if (l.kind === "obs") out.push(...obsFields(l, ctx, done));
  if (l.kind === "camera") out.push(...cameraFields(l, ctx, done));

  if (l.kind !== "camera") {
    out.push(h3("Mouvement en boucle"));
    out.push(
      choice("Au tempo", [["", "Aucun"], ...(Object.entries(GROOVE_LABELS) as [string, string][])], l.groove?.kind ?? "", (v) => {
        l.groove = v ? { kind: v as GrooveKind, amount: l.groove?.amount ?? 1, mult: l.groove?.mult ?? 1 } : undefined;
        done();
      }),
    );
    if (l.groove) {
      const g = l.groove;
      out.push(
        two(
          number("force", g.amount, 0, 2, 0.1, (v) => ((g.amount = v), done()), "range"),
          choice("vitesse", [["0.5", "½ tempo"], ["1", "tempo"], ["2", "× 2"]], String(g.mult), (v) => ((g.mult = Number(v) as 0.5 | 1 | 2), done())),
        ),
      );
      if (l.kind === "light" && l.light?.type === "flash" && g.kind === "pulse") out.push(hint("Flash + Battre = stroboscope au tempo."));
    }
    out.push(motionMenu(l, ctx));
  }
  return out;
}

function crowdFields(l: Layer, done: () => void): HTMLElement[] {
  const c = l.crowd!;
  const box = document.createElement("div");
  box.className = "st-avs";
  for (const [id, av] of Object.entries(AVATARS))
    box.appendChild(
      check(av.label, c.avatars.includes(id), (on) => {
        c.avatars = on ? [...c.avatars, id] : c.avatars.filter((a) => a !== id);
        done();
      }),
    );
  return [
    h3("Foule"),
    label("Cookies (aucun coché = cookie de base)", box),
    two(
      number("nombre", c.count, 1, 40, 1, (v) => ((c.count = Math.round(v)), done())),
      choice("rangées", [["1", "1"], ["2", "2"], ["3", "3"]], String(c.rows), (v) => ((c.rows = Number(v) as 1 | 2 | 3), done())),
    ),
    number("écart", c.spread, 0, 1, 0.05, (v) => ((c.spread = v), done()), "range"),
    check("miroir au hasard", c.mirror, (v) => ((c.mirror = v), done())),
    button("🎲 Autre tirage", () => ((c.seed = Math.floor(Math.random() * 1e6)), done()), "Place les cookies autrement"),
    hint("Pour une rangée derrière ton vtuber et une devant : deux foules, une sur chaque plan."),
  ];
}

function lightFields(l: Layer, done: () => void): HTMLElement[] {
  const g = l.light!;
  const out: HTMLElement[] = [
    h3("Lumière"),
    choice("Sorte", Object.entries(LIGHT_LABELS) as [string, string][], g.type, (v) => {
      g.type = v as LightType;
      // Voile et noir couvrent tout l'écran : plus doux par défaut.
      if (v === "wash" || v === "dark") g.intensity = Math.min(g.intensity, 0.4);
      done();
    }),
    two(
      label(
        "couleur",
        (() => {
          const i = document.createElement("input");
          i.type = "color";
          i.value = g.color;
          i.addEventListener("change", () => ((g.color = i.value), done()));
          return i;
        })(),
      ),
      number("intensité", g.intensity, 0, 1, 0.05, (v) => ((g.intensity = v), done()), "range"),
    ),
  ];
  if (g.type === "beam")
    out.push(
      two(
        number("ouverture °", g.spread, 5, 90, 1, (v) => ((g.spread = v), done())),
        number("longueur", g.length, 100, 2500, 10, (v) => ((g.length = v), done())),
      ),
      hint("Le point du faisceau est son départ ; la rotation donne sa direction."),
    );
  if (g.type === "dark") out.push(hint("Assombrit son plan ; les autres lumières restent visibles par-dessus."));
  return out;
}

async function programScene(obs: ObsClient): Promise<string> {
  const r = await obs.request<{ currentProgramSceneName?: string; sceneName?: string }>("GetCurrentProgramScene");
  return r.currentProgramSceneName ?? r.sceneName ?? "";
}

function obsFields(l: Layer, ctx: ClubCtx, done: () => void): HTMLElement[] {
  const o = l.obs!;
  const f: FieldContext = { ...ctx.field, onChange: () => ctx.changed() };
  /** Lit la taille (et la pose) actuelle de la source dans OBS ; null si introuvable. */
  const read = async () => {
    const obs = ctx.obs();
    if (!obs?.connected || !o.source) return null;
    try {
      const sceneName = o.scene || (await programScene(obs));
      const { sceneItemId } = await obs.request<{ sceneItemId: number }>("GetSceneItemId", { sceneName, sourceName: o.source });
      const { sceneItemTransform: x } = await obs.request<{ sceneItemTransform: ObsXform }>("GetSceneItemTransform", { sceneName, sceneItemId });
      const v = await obs.request<{ baseWidth: number; baseHeight: number }>("GetVideoSettings");
      const c = { cw: v.baseWidth, ch: v.baseHeight };
      const w = studioWidthOf(x, c);
      if (w > 0) {
        l.width = Math.round(w);
        l.ratio = studioHeightOf(x, c) / w || l.ratio;
      }
      return poseOfObs(x, c);
    } catch {
      return null;
    }
  };
  const take = async () => {
    if (!ctx.obs()?.connected) return ctx.feedback("Connecte OBS sur la page Protocoles.");
    const pose = await read();
    if (!pose) return ctx.feedback(`Source « ${o.source} » introuvable dans OBS.`);
    upsertKey(l, ctx.t(), { ...pose, opacity: 1 });
    ctx.feedback("Place actuelle reprise ✓");
    done();
  };
  // Source choisie : sa vraie taille est lue tout de suite (sinon OBS la redimensionnerait).
  let sizeTimer: ReturnType<typeof setTimeout> | undefined;
  const readSizeSoon = () => {
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(async () => {
      if (await read()) {
        ctx.feedback(`Taille de « ${o.source} » lue dans OBS ✓`);
        done();
      }
    }, 700);
  };
  return [
    h3("Source OBS"),
    suggest("Scène (vide = scène en direct)", o.scene, (v) => ((o.scene = v.slice(0, 200)), readSizeSoon()), () => obsScenes(ctx.obs()!), f),
    suggest("Source", o.source, (v) => ((o.source = v.slice(0, 200)), readSizeSoon()), async () => obsSceneSources(ctx.obs()!, o.scene || (await programScene(ctx.obs()!))), f),
    button("📍 Prendre la place actuelle dans OBS", () => void take(), "Lit la taille et la position de la source dans OBS"),
    check("garder la nouvelle place à la fin", o.keep, (v) => ((o.keep = v), done())),
    hint("Le cadre pointillé montre la source. L'opacité n'est pas envoyée à OBS. À la fin de la scène, la source revient à sa place."),
  ];
}

function cameraFields(l: Layer, ctx: ClubCtx, done: () => void): HTMLElement[] {
  const c = l.camera!;
  const f: FieldContext = { ...ctx.field, onChange: () => ctx.changed() };
  return [
    h3("Caméra"),
    suggest("Source filmée", c.source, (v) => (c.source = v.slice(0, 200) || CLUB_SCENE), async () => obsSceneSources(ctx.obs()!, await programScene(ctx.obs()!)), f),
    hint("Le cadre cyan est ce que voit le live. Taille 1 = plan large ; plus petit = gros plan. Glisse l'étiquette « 🎥 Caméra » ; molette = zoom."),
    angleMenu(ctx.tl, l, { ...ctx, rebuild: () => done() }),
  ];
}

/** « + Mouvement » : ajoute les images clés d'un mouvement tout prêt à la tête de lecture. */
export function motionMenu(l: Layer, ctx: ClubCtx): HTMLElement {
  const box = document.createElement("div");
  box.style.display = "grid";
  box.style.gap = "6px";
  const st = { kind: "jump" as MotionKind, dur: 600, amount: 1, repeat: 1 };
  box.append(
    h3("+ Mouvement"),
    choice("Mouvement", Object.entries(MOTION_LABELS) as [string, string][], st.kind, (v) => (st.kind = v as MotionKind)),
    two(number("durée (ms)", st.dur, 100, 10000, 50, (v) => (st.dur = v)), number("répétitions", st.repeat, 1, 20, 1, (v) => (st.repeat = Math.round(v)))),
    number("force", st.amount, 0, 2, 0.1, (v) => (st.amount = v), "range"),
    button("Ajouter ici", () => {
      const t = ctx.t();
      const base: Pose = sample(l, t) ?? l.keys[0] ?? { x: 960, y: 540, scale: 1, rot: 0, opacity: 1 };
      insertKeys(l, motionKeys(st.kind, base, t, st, { w: layerWidth(l), h: layerHeight(l) }));
      ctx.changed();
      ctx.rebuild();
      ctx.feedback(`${MOTION_LABELS[st.kind]} ajouté ✓`);
    }),
  );
  return box;
}

const GLIDE_MS = 800;

/** « + Angle » : une clé de caméra tout prête à la tête de lecture, en coupe ou en glissé. */
export function angleMenu(tl: Timeline, cam: Layer, ctx: ClubCtx): HTMLElement {
  const box = document.createElement("div");
  box.style.display = "grid";
  box.style.gap = "6px";
  let glide = false;
  const angles: [string, () => Partial<Pose>][] = [
    ["Plan large", () => ({ x: 960, y: 540, scale: 1, rot: 0 })],
    [
      "Gros plan vtuber",
      () => {
        const v = tl.layers.find((l) => l.kind === "obs");
        const p = v && (sample(v, ctx.t()) ?? v.keys[0]);
        if (!v || !p) return { x: 960, y: 480, scale: 0.5, rot: 0 };
        const s = Math.max(0.15, Math.min(1, (layerHeight(v) * p.scale * 1.5) / 1080));
        return { x: p.x, y: p.y, scale: s, rot: 0 };
      },
    ],
    ["Gros plan gauche", () => ({ x: 560, y: 520, scale: 0.55, rot: 0 })],
    ["Gros plan droite", () => ({ x: 1360, y: 520, scale: 0.55, rot: 0 })],
    ["Vue basse (foule)", () => ({ x: 960, y: 780, scale: 0.6, rot: 0 })],
  ];
  box.append(h3("+ Angle"), check("glissé (sinon coupe nette)", glide, (v) => (glide = v)));
  for (const [name, pose] of angles)
    box.appendChild(
      button(name, () => {
        const t = Math.round(ctx.t());
        const prev = [...cam.keys].reverse().find((k) => k.t < t - 20);
        if (glide && prev && prev.t < t - GLIDE_MS) {
          const hold = upsertKey(cam, t - GLIDE_MS, {});
          hold.ease = "ease";
        } else if (prev) prev.ease = glide ? "ease" : "step";
        const k = upsertKey(cam, t, { ...pose(), opacity: 1 });
        k.ease = "step";
        ctx.changed();
        ctx.rebuild();
        ctx.feedback(`Angle « ${name} » ✓`);
      }),
    );
  return box;
}
