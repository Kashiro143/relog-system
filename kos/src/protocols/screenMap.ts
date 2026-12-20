import { movedTo, placeOf, type LivingElement, type PublicElement } from "./elements";

// Écran miniature : placer les éléments vivants à la souris, au doigt ou au
// clavier. Ce n'est qu'un plan ; les vrais effets se voient dans OBS.

export interface ScreenMapContext {
  elements(): Record<string, LivingElement>;
  live(): Record<string, PublicElement>;
  /** Adresse de l'image de l'élément, "" s'il n'en a pas. */
  image(e: LivingElement): Promise<string>;
  save(e: LivingElement): Promise<void>;
}

const STYLE = `
.smap { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: rgba(0, 0, 0, 0.45); border: 1px solid var(--border-strong); touch-action: none; }
.smap .smap-e { position: absolute; transform: translate(-50%, -50%); display: grid; place-items: center; min-width: 22px; min-height: 22px; padding: 0; background: none; border: 1px dashed var(--border-strong); box-shadow: none; cursor: grab; opacity: 0.4; touch-action: none; transition: none; }
.smap .smap-e.on { opacity: 1; }
.smap .smap-e.sel { border: 1px solid var(--accent-neon); }
.smap .smap-e:active { cursor: grabbing; transform: translate(-50%, -50%); }
.smap .smap-e img { width: 100%; display: block; pointer-events: none; }
.smap .smap-e span { font-size: 11px; padding: 2px 4px; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.smap-tools { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 8px 0 14px; font-size: 13px; }
.smap-tools input { flex: 1 1 160px; max-width: 320px; }
`;
function injectStyleOnce() {
  if (document.getElementById("smap-style")) return;
  const s = document.createElement("style");
  s.id = "smap-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

/** Curseur de taille : échelle logarithmique, de 0,1 à 4. */
const toSlider = (scale: number) => Math.log(scale / 0.1) / Math.log(40);
const fromSlider = (v: number) => Math.round(0.1 * 40 ** v * 100) / 100;

export function mountScreenMap(box: HTMLElement, ctx: ScreenMapContext): { refresh(): void } {
  injectStyleOnce();
  const map = document.createElement("div");
  map.className = "smap";
  map.setAttribute("role", "group");
  map.setAttribute("aria-label", "Place des éléments à l'écran");
  const tools = document.createElement("div");
  tools.className = "smap-tools";
  const label = document.createElement("span");
  const size = document.createElement("input");
  Object.assign(size, { type: "range", min: "0", max: "1", step: "0.01" });
  tools.append(label, size);
  const note = document.createElement("span");
  note.className = "feedback err";
  note.setAttribute("aria-live", "polite");
  box.replaceChildren(map, tools, note);

  /** Versions pas encore enregistrées (glissé, flèches, curseur). */
  const draft = new Map<string, LivingElement>();
  const nodes = new Map<string, HTMLButtonElement>();
  let chosen = "";
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const cur = (id: string) => draft.get(id) ?? ctx.elements()[id];

  function commit(id: string) {
    clearTimeout(timers.get(id));
    const e = draft.get(id);
    const saved = ctx.elements()[id];
    if (!e || !saved) return void draft.delete(id);
    // Seulement la place et la taille : le reste a pu changer entre-temps.
    ctx
      .save({ ...saved, x: e.x, y: e.y, scale: e.scale })
      .then(() => (note.textContent = ""))
      .catch(() => (note.textContent = "Transmission refusée : la place n'est pas enregistrée."))
      .finally(() => {
        if (draft.get(id) === e) draft.delete(id);
        refresh();
      });
  }
  function commitSoon(id: string) {
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => commit(id), 400));
  }

  function draw(id: string) {
    const e = cur(id);
    const n = nodes.get(id);
    if (!e || !n) return;
    const p = placeOf(e);
    n.style.left = `${(p.x / 1920) * 100}%`;
    n.style.top = `${(p.y / 1080) * 100}%`;
    n.style.width = `${(p.w / 1920) * 100}%`;
    n.classList.toggle("on", !!ctx.live()[id]);
    n.classList.toggle("sel", id === chosen);
    n.title = `${e.name}${ctx.live()[id] ? "" : " (pas à l'écran)"}`;
    n.setAttribute("aria-label", `${n.title} : glisse, ou utilise les flèches`);
  }
  function drawTools() {
    const e = cur(chosen);
    tools.hidden = !Object.keys(ctx.elements()).length;
    size.hidden = !e;
    label.textContent = e ? `Taille de « ${e.name} »` : "Clique sur un élément pour changer sa taille.";
    size.setAttribute("aria-label", label.textContent);
    if (e && document.activeElement !== size) size.value = String(toSlider(e.scale));
  }
  function choose(id: string) {
    chosen = id;
    for (const k of nodes.keys()) draw(k);
    if (cur(id)) size.value = String(toSlider(cur(id)!.scale));
    drawTools();
  }

  function make(id: string) {
    const n = document.createElement("button");
    n.type = "button";
    n.className = "smap-e";
    let drag: { px: number; py: number; x: number; y: number; moved: boolean; before?: LivingElement } | null = null;
    n.addEventListener("pointerdown", (ev) => {
      if (ev.button) return;
      choose(id);
      const p = placeOf(cur(id)!);
      drag = { px: ev.clientX, py: ev.clientY, x: p.x, y: p.y, moved: false, before: draft.get(id) };
      n.setPointerCapture(ev.pointerId);
    });
    n.addEventListener("pointermove", (ev) => {
      const e = cur(id);
      if (!drag || !e) return;
      const k = 1920 / map.getBoundingClientRect().width;
      const dx = (ev.clientX - drag.px) * k;
      const dy = (ev.clientY - drag.py) * k;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      draft.set(id, movedTo(e, Math.round(drag.x + dx), Math.round(drag.y + dy)));
      draw(id);
    });
    n.addEventListener("pointerup", () => {
      if (drag?.moved) commit(id);
      drag = null;
    });
    n.addEventListener("pointercancel", () => {
      if (drag?.before) draft.set(id, drag.before);
      else if (drag) draft.delete(id);
      drag = null;
      draw(id);
    });
    n.addEventListener("focus", () => id !== chosen && choose(id));
    n.addEventListener("keydown", (ev) => {
      const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[ev.key];
      const e = cur(id);
      if (!d || !e) return;
      ev.preventDefault();
      const step = ev.shiftKey ? 50 : 10;
      const p = placeOf(e);
      draft.set(id, movedTo(e, p.x + d[0] * step, p.y + d[1] * step));
      draw(id);
      commitSoon(id);
    });
    return n;
  }

  size.addEventListener("input", () => {
    const e = cur(chosen);
    if (!e) return;
    draft.set(chosen, { ...e, scale: fromSlider(Number(size.value)) });
    draw(chosen);
    commitSoon(chosen);
  });

  const shown = new Map<string, string>();
  function picture(id: string, n: HTMLElement, e: LivingElement) {
    ctx
      .image(e)
      .catch(() => "")
      .then((src) => {
        if (shown.get(id) === `${src}|${e.name}`) return;
        shown.set(id, `${src}|${e.name}`);
        const text = Object.assign(document.createElement("span"), { textContent: e.name });
        if (!src) return n.replaceChildren(text);
        const img = document.createElement("img");
        img.alt = "";
        img.draggable = false;
        img.addEventListener("error", () => n.replaceChildren(text));
        img.src = src;
        n.replaceChildren(img);
      });
  }

  /** Garde les boutons existants : un glissé ou le clavier ne sont pas coupés. */
  function refresh() {
    const all = ctx.elements();
    for (const [id, n] of nodes)
      if (!all[id]) {
        n.remove();
        nodes.delete(id);
        shown.delete(id);
        draft.delete(id);
        if (chosen === id) chosen = "";
      }
    for (const [id, e] of Object.entries(all)) {
      let n = nodes.get(id);
      if (!n) {
        n = make(id);
        nodes.set(id, n);
        map.append(n);
      }
      picture(id, n, e);
      draw(id);
    }
    drawTools();
  }
  refresh();
  return { refresh };
}
