import type { Voix } from "./voix";
import Sortable from "sortablejs";
import { actionFields, isExtraAction, speakFields, type FieldContext } from "./actionFields";
import type { LivingElement } from "./elements";
import { BLOCK_LABELS, MAX_DEPTH, blockSummary, newBlock, type Block, type Cond, type CondOp, type Scene } from "./recipe";

// Éditeur de recette : une liste de cartes (une par bloc), avec des sous-listes
// pour « si / sinon », « au hasard » et « répéter ». Modifie le tableau sur place.

export interface RecipeContext extends FieldContext {
  voices: () => Voix[];
  scenes: () => Record<string, Scene>;
  elements: () => Record<string, LivingElement>;
  varNames: () => string[];
  /** Ouvre le studio sur cette scène. */
  openScene: (id: string) => void;
  /** Crée une scène vide, renvoie son id. */
  createScene: (name: string) => Promise<string>;
}

const STYLE = `
.recipe { display: grid; gap: 8px; }
.recipe .rlist { display: grid; gap: 8px; min-height: 6px; }
.recipe .rblock { grid-template-columns: 22px minmax(0, 1fr); }
.recipe .rhead { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: flex-start; }
.recipe .rhead b { flex: 1 1 160px; min-width: 0; overflow-wrap: anywhere; padding-top: 4px; }
.recipe .rblock .fields select, .recipe .rblock .fields input:not([type="checkbox"]) { max-width: 100%; }
.recipe .rblock .fields label { flex-wrap: wrap; max-width: 100%; }
.recipe .rblock::before { content: none; }
.recipe .grip { cursor: grab; color: var(--text-faint); font-size: 16px; padding-top: 4px; user-select: none; text-align: center; }
.recipe .rblock.logic { border-left: 3px solid var(--accent-neon); }
.recipe .rblock.scene-b { border-left: 3px solid var(--warn); }
.recipe .rsub { display: grid; gap: 6px; padding: 8px 0 4px 12px; border-left: 1px dashed var(--border-strong); }
.recipe .rsub > .rsub-h { display: flex; gap: 8px; align-items: center; font-size: 12px; color: var(--text-dim); text-transform: uppercase; letter-spacing: 1px; }
.recipe .radd { display: flex; gap: 6px; align-items: center; }
.recipe .radd select { max-width: 240px; }
.recipe .rwarn { color: var(--danger, #ff5470); font-size: 12px; }
.recipe .rcond { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.recipe .rcond input { width: 140px; }
.recipe .fold { min-width: 28px; }
`;

function injectStyleOnce() {
  if (document.getElementById("recipe-style")) return;
  const s = document.createElement("style");
  s.id = "recipe-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

const OPS: [CondOp, string][] = [
  ["eq", "="],
  ["ne", "≠"],
  ["lt", "<"],
  ["gt", ">"],
  ["le", "≤"],
  ["ge", "≥"],
  ["has", "contient"],
];
const LOGIC = new Set(["if", "random", "repeat", "stop", "var"]);
const CONTAINERS = new Set(["if", "random", "repeat", "timeout"]);
let dlSeq = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function labelled(text: string, input: HTMLElement) {
  const l = el("label");
  l.append(text, input);
  return l;
}
function btn(text: string, title: string, fn: () => void, cls = "btn-sm") {
  const b = el("button", cls, text);
  b.type = "button";
  b.title = title;
  b.addEventListener("click", fn);
  return b;
}

export function mountRecipe(box: HTMLElement, blocks: Block[], ctx: RecipeContext): { refresh(): void } {
  injectStyleOnce();
  const folded = new WeakSet<object>();
  let sortables: Sortable[] = [];

  const sceneName = (id: string) => ctx.scenes()[id]?.name ?? null;
  const elementName = (id: string, state?: string) => {
    const e = ctx.elements()[id];
    return (state === undefined ? e?.name : e?.states.find((s) => s.id === state && s.kind === "reaction")?.name) ?? null;
  };

  function datalist(values: string[]) {
    const dl = el("datalist");
    dl.id = `rcp-dl-${++dlSeq}`;
    dl.replaceChildren(...values.map((v) => new Option(v, v)));
    return dl;
  }

  function textInput(value: string, placeholder: string, onInput: (v: string) => void, suggestions?: string[]) {
    const i = el("input");
    i.value = value;
    i.placeholder = placeholder;
    i.addEventListener("input", () => onInput(i.value));
    if (suggestions) {
      const dl = datalist(suggestions);
      i.setAttribute("list", dl.id);
      return [i, dl] as const;
    }
    return [i] as const;
  }

  function adder(list: Block[], depth: number) {
    const row = el("div", "radd");
    const sel = el("select");
    sel.setAttribute("aria-label", "Bloc à ajouter");
    for (const [type, label] of Object.entries(BLOCK_LABELS)) {
      if (depth >= MAX_DEPTH && CONTAINERS.has(type)) continue;
      sel.appendChild(new Option(label, type));
    }
    row.append(
      sel,
      btn("+ Ajouter", "Ajouter ce bloc à la fin de la liste", () => {
        list.push(newBlock(sel.value as Block["type"]));
        refresh();
      }),
    );
    return row;
  }

  function renderList(list: Block[], depth: number): HTMLElement {
    const wrap = el("div");
    wrap.style.display = "grid";
    wrap.style.gap = "8px";
    const listEl = el("div", "rlist");
    list.forEach((b, i) => listEl.appendChild(card(b, i, list, depth)));
    if (!list.length && depth === 1) listEl.appendChild(el("p", "empty", "Aucun bloc : ajoute « Jouer une scène » pour lancer une mise en scène."));
    sortables.push(
      Sortable.create(listEl, {
        handle: ".grip",
        animation: 120,
        draggable: ".rblock",
        onEnd: (e) => {
          if (e.oldIndex === undefined || e.newIndex === undefined || e.oldIndex === e.newIndex) return;
          const [moved] = list.splice(e.oldIndex, 1);
          list.splice(e.newIndex, 0, moved);
          refresh();
        },
      }),
    );
    wrap.append(listEl, adder(list, depth));
    return wrap;
  }

  function sub(title: string, list: Block[], depth: number, extra: HTMLElement[] = []) {
    const s = el("div", "rsub");
    const h = el("div", "rsub-h", title);
    h.append(...extra);
    s.append(h, renderList(list, depth));
    return s;
  }

  function card(b: Block, i: number, list: Block[], depth: number): HTMLElement {
    const row = el("div", `step rblock${LOGIC.has(b.type) ? " logic" : ""}${b.type === "scene" ? " scene-b" : ""}`);
    const grip = el("span", "grip", "⠿");
    grip.title = "Glisser pour déplacer";
    const body = el("div", "body");
    const title = el("b");
    const fields = el("div", "fields");
    const titleText = el("span");
    title.appendChild(titleText);
    const upd = () => (titleText.textContent = blockSummary(b, sceneName, elementName));
    upd();
    const head = el("div", "rhead");
    head.appendChild(title);
    body.append(head, fields);
    const fctx: FieldContext = { ...ctx, onChange: () => (ctx.onChange(), upd()) };

    switch (b.type) {
      case "scene": {
        const sel = el("select");
        const scenes = Object.values(ctx.scenes()).sort((x, y) => x.name.localeCompare(y.name));
        sel.append(new Option("— choisir une scène —", ""), ...scenes.map((s) => new Option(s.name, s.id)));
        if (b.scene && !ctx.scenes()[b.scene]) sel.appendChild(new Option("⚠ scène introuvable", b.scene));
        sel.value = b.scene;
        sel.addEventListener("change", () => {
          b.scene = sel.value;
          refresh();
        });
        const wait = el("input");
        wait.type = "checkbox";
        wait.checked = b.wait;
        wait.addEventListener("change", () => ((b.wait = wait.checked), upd()));
        const waitL = el("label", "row");
        waitL.append(wait, "attendre la fin");
        const open = btn("✎ Ouvrir dans le studio", "Modifier cette scène", () => b.scene && ctx.openScene(b.scene));
        open.disabled = !b.scene || !ctx.scenes()[b.scene];
        const nameIn = el("input");
        nameIn.placeholder = "Nom de la nouvelle scène";
        nameIn.maxLength = 60;
        nameIn.hidden = true;
        const ok = btn("Créer", "Créer la scène", async () => {
          const n = nameIn.value.trim();
          if (!n) return nameIn.focus();
          b.scene = await ctx.createScene(n);
          refresh();
        });
        ok.hidden = true;
        const create = btn("+ Nouvelle scène", "Créer une scène vide pour ce bloc", () => {
          nameIn.hidden = ok.hidden = false;
          create.hidden = true;
          nameIn.focus();
        });
        nameIn.addEventListener("keydown", (e) => e.key === "Enter" && (e.preventDefault(), ok.click()));
        fields.append(labelled("Scène", sel), waitL, open, create, nameIn, ok);
        if (b.scene && !ctx.scenes()[b.scene]) fields.appendChild(el("span", "rwarn", "Cette scène n'existe plus : choisis-en une autre."));
        break;
      }
      case "wait": {
        const n = el("input");
        n.type = "number";
        n.min = "0";
        n.max = "600";
        n.step = "0.1";
        n.value = String(b.ms / 1000);
        n.addEventListener("input", () => ((b.ms = Math.max(0, Math.round((Number(n.value) || 0) * 1000))), upd()));
        fields.append(labelled("secondes", n));
        break;
      }
      case "speak":
        fields.append(...speakFields(b, ctx.voices, fctx.onChange));
        break;
      case "var": {
        const [name, dl] = textInput(b.name, "nom", (v) => ((b.name = v), upd()), ctx.varNames());
        const op = el("select");
        op.append(new Option("mettre à", "set"), new Option("ajouter", "add"), new Option("retirer", "sub"));
        op.value = b.op;
        op.addEventListener("change", () => ((b.op = op.value as typeof b.op), upd()));
        const [val] = textInput(b.value, "1 ou {message}", (v) => ((b.value = v), upd()));
        fields.append(labelled("Variable", name), dl!, op, val);
        break;
      }
      case "if": {
        const match = el("select");
        match.append(new Option("toutes les conditions", "all"), new Option("au moins une condition", "any"));
        match.value = b.match;
        match.addEventListener("change", () => ((b.match = match.value as "all" | "any"), upd()));
        fields.append(labelled("Il faut", match));
        const sugg = ["{message}", "{pseudo}", ...ctx.varNames().map((n) => `{var:${n}}`)];
        b.conds.forEach((c: Cond, ci) => {
          const r = el("div", "rcond");
          const [l, dl] = textInput(c.left, "{var:morts}", (v) => ((c.left = v), upd()), sugg);
          const o = el("select");
          for (const [v, t] of OPS) o.appendChild(new Option(t, v));
          o.value = c.op;
          o.addEventListener("change", () => ((c.op = o.value as CondOp), upd()));
          const [rt] = textInput(c.right, "10", (v) => ((c.right = v), upd()));
          r.append(l, dl!, o, rt, btn("✕", "Retirer la condition", () => (b.conds.splice(ci, 1), refresh())));
          fields.appendChild(r);
        });
        fields.appendChild(btn("+ condition", "Ajouter une condition", () => (b.conds.push({ left: "", op: "eq", right: "" }), refresh())));
        break;
      }
      case "random":
        fields.appendChild(btn("+ branche", "Ajouter une branche possible", () => (b.branches.push({ weight: 1, blocks: [] }), refresh())));
        break;
      case "repeat": {
        const [n] = textInput(b.times, "3 ou {var:n}", (v) => ((b.times = v), upd()));
        n.style.width = "110px";
        fields.append(labelled("Nombre de fois (100 max)", n));
        break;
      }
      case "timeout": {
        const secs = (value: number, min: number, onSet: (v: number) => void) => {
          const n = el("input");
          n.type = "number";
          n.min = String(min);
          n.max = "1209600";
          n.step = "1";
          n.value = String(value);
          n.style.width = "90px";
          n.addEventListener("input", () => (onSet(Math.min(1209600, Math.max(min, Math.round(Number(n.value) || min)))), upd()));
          return n;
        };
        const [reason] = textInput(b.reason, "Tir K-OS de {tireur}", (v) => ((b.reason = v.slice(0, 500)), upd()));
        fields.append(
          labelled("Durée (s)", secs(b.duration, 1, (v) => (b.duration = v))),
          labelled("À l'impact (s, 0 = aucun)", secs(b.impact, 0, (v) => (b.impact = v))),
          labelled("Motif", reason),
          el("span", "hint", "La cible est le 1er mot du message. Ensuite : {cible}, {tireur}, {cri}. Le bouton Essayer ne fait jamais de vrai timeout."),
        );
        break;
      }
      case "mode": {
        const op = el("select");
        op.append(new Option("allumer", "on"), new Option("éteindre le mode en cours", "off"));
        op.value = b.op;
        op.addEventListener("change", () => ((b.op = op.value === "off" ? "off" : "on"), refresh()));
        fields.append(labelled("Mode", op));
        if (b.op === "on") {
          const sel = el("select");
          const loops = Object.values(ctx.scenes()).filter((s) => s.loop).sort((x, y) => x.name.localeCompare(y.name));
          sel.append(new Option("— choisir une scène en boucle —", ""), ...loops.map((s) => new Option(s.name, s.id)));
          if (b.scene && !loops.some((s) => s.id === b.scene)) sel.appendChild(new Option(ctx.scenes()[b.scene] ? "⚠ pas en boucle" : "⚠ scène introuvable", b.scene));
          sel.value = b.scene;
          sel.addEventListener("change", () => ((b.scene = sel.value), upd()));
          fields.append(labelled("Scène", sel));
          fields.appendChild(el("span", "hint", loops.length ? "Le mode tourne à côté de la file : la recette continue tout de suite." : "Aucune scène en boucle : coche « Boucle (mode) » dans le studio d'une scène."));
        }
        break;
      }
      case "element":
      case "element-react": {
        const all = Object.values(ctx.elements()).sort((x, y) => x.name.localeCompare(y.name));
        const pick = (label: string, empty: string, items: { id: string; name: string }[], value: string, onPick: (v: string) => void) => {
          const s = el("select");
          s.append(new Option(empty, ""), ...items.map((x) => new Option(x.name, x.id)));
          if (value && !items.some((x) => x.id === value)) s.appendChild(new Option("⚠ introuvable", value));
          s.value = value;
          s.addEventListener("change", () => onPick(s.value));
          fields.append(labelled(label, s));
        };
        if (b.type === "element") {
          const op = el("select");
          op.append(new Option("mettre à l'écran", "show"), new Option("retirer", "hide"));
          op.value = b.op;
          op.addEventListener("change", () => ((b.op = op.value === "hide" ? "hide" : "show"), upd()));
          fields.append(labelled("Action", op));
        }
        pick("Élément", "— choisir un élément —", all, b.element, (v) => {
          b.element = v;
          if (b.type === "element-react") b.state = "";
          refresh();
        });
        if (b.type === "element-react" && b.element) {
          const reactions = ctx.elements()[b.element]?.states.filter((s) => s.kind === "reaction") ?? [];
          pick("Mouvement", "— choisir un mouvement —", reactions, b.state, (v) => ((b.state = v), upd()));
          const wait = el("input");
          wait.type = "checkbox";
          wait.checked = b.wait;
          wait.addEventListener("change", () => ((b.wait = wait.checked), upd()));
          fields.append(labelled("Attendre la fin", wait));
        }
        if (!all.length) fields.appendChild(el("span", "hint", "Aucun élément : crée-en un dans l'onglet « À l'écran »."));
        break;
      }
      case "emote-rain": {
        const nums = (value: number, min: number, max: number, step: string, onSet: (v: number) => void) => {
          const n = el("input");
          n.type = "number";
          n.min = String(min);
          n.max = String(max);
          n.step = step;
          n.value = String(value);
          n.style.width = "80px";
          n.addEventListener("input", () => {
            const v = Number(n.value);
            if (n.value !== "" && Number.isFinite(v)) onSet(Math.min(max, Math.max(min, v)));
            upd();
          });
          return n;
        };
        const [emote] = textInput(b.emote, "vide = l'emote spammée", (v) => ((b.emote = v.trim().slice(0, 64)), upd()));
        fields.append(
          labelled("Emote", emote),
          labelled("Quantité", nums(b.count, 1, 150, "1", (v) => (b.count = Math.round(v)))),
          labelled("Durée (s)", nums(b.durationMs / 1000, 1, 15, "0.5", (v) => (b.durationMs = Math.round(v * 1000)))),
          labelled("Taille", nums(b.size, 0.5, 3, "0.1", (v) => (b.size = v))),
          el("span", "hint", "Tombe sur l'overlay écran. Vide : l'emote qui a déclenché la réaction (déclencheur « Emote spammée »)."),
        );
        break;
      }
      case "stop":
        fields.appendChild(el("span", "hint", "La recette s'arrête ici."));
        break;
      default:
        if (isExtraAction(b)) fields.append(...actionFields(b, fctx));
    }

    if (CONTAINERS.has(b.type)) {
      const isFolded = folded.has(b);
      const fold = btn(isFolded ? "▸" : "▾", isFolded ? "Déplier" : "Replier", () => {
        if (folded.has(b)) folded.delete(b);
        else folded.add(b);
        refresh();
      }, "btn-sm fold");
      title.prepend(fold, " ");
      if (!isFolded) {
        if (b.type === "if") body.append(sub("Alors", b.then, depth + 1), sub("Sinon", b.else, depth + 1));
        else if (b.type === "repeat") body.append(sub("À répéter", b.blocks, depth + 1));
        else if (b.type === "timeout") body.append(sub("Si refusé (la suite ne joue pas)", b.onFail, depth + 1));
        else if (b.type === "random")
          b.branches.forEach((br, bi) => {
            const w = el("input");
            w.type = "number";
            w.min = "0";
            w.max = "100";
            w.value = String(br.weight);
            w.style.width = "64px";
            w.title = "Poids : plus il est grand, plus cette branche sort souvent";
            w.addEventListener("input", () => ((br.weight = Math.max(0, Number(w.value) || 0)), upd()));
            const extra: HTMLElement[] = [labelled("poids", w)];
            if (b.branches.length > 1) extra.push(btn("✕", "Retirer cette branche", () => (b.branches.splice(bi, 1), refresh())));
            body.append(sub(`Branche ${bi + 1}`, br.blocks, depth + 1, extra));
          });
      }
    }

    const ctl = el("div", "ctl");
    ctl.append(
      btn("↑", "Monter", () => ([list[i - 1], list[i]] = [list[i], list[i - 1]]) && refresh()),
      btn("↓", "Descendre", () => ([list[i + 1], list[i]] = [list[i], list[i + 1]]) && refresh()),
      btn("⧉", "Dupliquer", () => (list.splice(i + 1, 0, structuredClone(b)), refresh())),
      btn("✕", "Retirer", () => (list.splice(i, 1), refresh())),
    );
    (ctl.children[0] as HTMLButtonElement).disabled = i === 0;
    (ctl.children[1] as HTMLButtonElement).disabled = i === list.length - 1;
    head.appendChild(ctl);
    row.append(grip, body);
    return row;
  }

  function refresh() {
    for (const s of sortables) s.destroy();
    sortables = [];
    const root = el("div", "recipe");
    root.appendChild(renderList(blocks, 1));
    box.replaceChildren(root);
  }

  refresh();

  // Mise à jour venue de dehors (scène enregistrée, voix chargées) : si tu es
  // en train d'écrire dans un champ, on attend que tu en sortes.
  let deferred = false;
  function refreshFromOutside() {
    const f = document.activeElement;
    const typing = f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement || f instanceof HTMLSelectElement;
    if (!typing || !box.contains(f)) return refresh();
    if (deferred) return;
    deferred = true;
    box.addEventListener(
      "focusout",
      () => {
        deferred = false;
        // Laisse le champ enregistrer sa valeur (« change ») avant de redessiner.
        setTimeout(refreshFromOutside, 0);
      },
      { once: true },
    );
  }
  return { refresh: refreshFromOutside };
}
