import { MAX_STATES, stateWarnings, withMove, type ElementState, type LivingElement, type PublicElement } from "./elements";
import { MOVES, moveStateId, type MoveId } from "./moves";
import { mountNewElement, type NewElementContext } from "./newElementForm";

// Carte « Éléments » de la page Protocoles : créer un élément, le mettre à
// l'écran, essayer ses mouvements. Le reste (repos, studio) est sous « Détails ».

export interface ElementsContext {
  elements(): Record<string, LivingElement>;
  live(): Record<string, PublicElement>;
  save(e: LivingElement): Promise<void>;
  remove(id: string): Promise<void>;
  newElement: NewElementContext;
  show(id: string): void;
  hide(id: string): void;
  rest(id: string): void;
  play(id: string, state: string): void;
  openState(id: string, state: string): void;
  /** Réactions enregistrées qui jouent ce mouvement. */
  usage(id: string, state: string): number;
}

const STYLE = `
.elv { display: grid; gap: 12px; }
.elv .elv-card { display: grid; gap: 10px; padding: 14px 16px; background: var(--panel-bg); border: 1px solid var(--border); border-left: 3px solid var(--text-faint); }
.elv .elv-card.on { border-left-color: var(--accent-neon); }
.elv .elv-row { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; font-size: 13px; }
.elv .elv-row > .name { flex: 1 1 130px; min-width: 0; }
.elv input.nm { width: 100%; box-sizing: border-box; min-width: 0; }
.elv .elv-row label { display: inline-flex; align-items: center; gap: 6px; color: var(--text-dim); font: 400 14px var(--font-ui); letter-spacing: 0; text-transform: none; }
.elv h5 { margin: 4px 0 0; display: flex; gap: 10px; align-items: center; font: 600 14px var(--font-ui); color: var(--text-dim); }
.elv .elv-state { display: grid; gap: 4px; padding-left: 10px; border-left: 1px dashed var(--border-strong); }
.elv .elv-warn { font-size: 14px; color: var(--warn); }
.elv summary { width: fit-content; cursor: pointer; font-size: 14px; font-weight: 600; color: var(--text-dim); }
.elv .elv-more { display: grid; gap: 10px; margin-top: 10px; }
.elv .elv-live { color: var(--status-online); font: 400 14px var(--font-ui); }
`;

function injectStyleOnce() {
  if (document.getElementById("elements-style")) return;
  const s = document.createElement("style");
  s.id = "elements-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

function button(text: string, title: string, fn: () => void, cls = "") {
  const b = h("button", `btn-sm ${cls}`.trim(), text);
  b.type = "button";
  b.title = title;
  b.addEventListener("click", fn);
  return b;
}

/** Bouton de suppression : deux clics. */
function removeButton(what: string, fn: () => void, ask = "Sûr ?") {
  let armed = false;
  const b = button("✕", `Supprimer ${what} (cliquer deux fois)`, () => {
    if (armed) return fn();
    armed = true;
    b.textContent = ask;
    setTimeout(() => ((armed = false), (b.textContent = "✕")), 2500);
  }, "danger");
  return b;
}

const freeId = (e: LivingElement) => {
  let id = "";
  do id = `s${Math.random().toString(36).slice(2, 8)}`;
  while (e.states.some((s) => s.id === id));
  return id;
};

export function mountElements(box: HTMLElement, ctx: ElementsContext): { refresh(): void } {
  injectStyleOnce();
  const list = h("div", "elv");
  const feedback = h("span", "feedback");
  feedback.setAttribute("aria-live", "polite");
  const say = (ok: boolean, text: string) => {
    feedback.className = `feedback ${ok ? "ok" : "err"}`;
    feedback.textContent = text;
    setTimeout(() => feedback.textContent === text && (feedback.textContent = ""), 3500);
  };
  const run = (p: Promise<void>, ok = "") => p.then(() => ok && say(true, ok)).catch(() => say(false, "Transmission refusée : rien n'est enregistré."));

  const adder = h("div");
  adder.style.marginTop = "12px";
  const form = h("div");
  const add = button("Ajouter un élément", "Créer un élément avec un nom et une image", () => {
    add.hidden = true;
    mountNewElement(form, ctx.newElement, (id) => {
      form.replaceChildren();
      add.hidden = false;
      add.focus();
      if (id) say(true, "Élément créé et mis à l'écran ✓");
    });
  }, "primary");
  adder.append(add, form, feedback);
  box.replaceChildren(list, adder);

  /** Change la version la plus récente de l'élément, puis l'enregistre. */
  const edit = (id: string, change: (e: LivingElement) => void) => {
    const cur = ctx.elements()[id];
    if (!cur) return;
    const e = structuredClone(cur);
    change(e);
    void run(ctx.save(e));
  };
  const editState = (id: string, state: string, change: (s: ElementState) => void) =>
    edit(id, (e) => {
      const s = e.states.find((x) => x.id === state);
      if (s) change(s);
    });

  function nameInput(value: string, label: string, onName: (v: string) => void) {
    const i = h("input", "nm");
    i.value = value;
    i.maxLength = 60;
    i.setAttribute("aria-label", label);
    i.addEventListener("change", () => {
      const v = i.value.trim();
      if (v) onName(v);
      else i.value = value;
    });
    i.addEventListener("keydown", (e) => e.key === "Enter" && i.blur());
    const w = h("span", "name");
    w.appendChild(i);
    return w;
  }

  function addState(e: LivingElement, kind: "idle" | "reaction") {
    edit(e.id, (c) => {
      if (c.states.length >= MAX_STATES) return;
      const base = c.states.find((s) => s.kind === "idle")!;
      const n = c.states.filter((s) => s.kind === kind).length + 1;
      c.states.push({ id: freeId(c), name: `${kind === "idle" ? "Au repos" : "Mouvement"} ${n}`, kind, stay: false, timeline: structuredClone(base.timeline) });
    });
  }
  /** Mouvements tout prêts pas encore ajoutés, ou un mouvement à faire soi-même. */
  function addMove(e: LivingElement) {
    const s = h("select");
    s.setAttribute("aria-label", `Ajouter un mouvement à ${e.name}`);
    const left = (Object.keys(MOVES) as MoveId[]).filter((m) => !e.states.some((x) => x.id === moveStateId(m)));
    s.append(...left.map((m) => new Option(MOVES[m], m)), new Option("À faire dans le studio", "own"));
    const add = button("Ajouter ce mouvement", "Ajouter le mouvement choisi", () => {
      if (s.value === "own") addState(e, "reaction");
      else edit(e.id, (c) => Object.assign(c, withMove(c, s.value as MoveId) ?? {}));
    });
    return [s, add];
  }

  function stateRow(e: LivingElement, s: ElementState, on: boolean) {
    const wrap = h("div", "elv-state");
    const row = h("div", "elv-row");
    row.append(nameInput(s.name, "Nom de l'état", (v) => editState(e.id, s.id, (x) => (x.name = v))));
    if (s.kind === "reaction") {
      const l = h("label", "", "Ensuite");
      const sel = h("select");
      sel.append(new Option("revient au repos", ""), new Option("reste sur la dernière image", "stay"));
      sel.value = s.stay ? "stay" : "";
      sel.addEventListener("change", () => editState(e.id, s.id, (x) => (x.stay = sel.value === "stay")));
      l.appendChild(sel);
      const play = button("▶", on ? "Jouer ce mouvement" : "Mets l'élément à l'écran d'abord", () => ctx.play(e.id, s.id));
      play.disabled = !on;
      row.append(l, play);
    }
    row.append(button("✎ Studio", "Modifier dans le studio", () => ctx.openState(e.id, s.id)));
    const dup = button("⧉", "Dupliquer", () => edit(e.id, (c) => c.states.length < MAX_STATES && c.states.push({ ...structuredClone(s), id: freeId(c), name: `${s.name} (copie)`.slice(0, 60) })));
    dup.disabled = e.states.length >= MAX_STATES;
    row.append(dup);
    const lastIdle = s.kind === "idle" && e.states.filter((x) => x.kind === "idle").length === 1;
    const used = s.kind === "reaction" ? ctx.usage(e.id, s.id) : 0;
    const del = removeButton("cet état", () => edit(e.id, (c) => (c.states = c.states.filter((x) => x.id !== s.id))), used ? `Utilisé par ${used} réaction${used > 1 ? "s" : ""} : sûr ?` : undefined);
    if (lastIdle) Object.assign(del, { disabled: true, title: "Un élément garde toujours au moins un état au repos" });
    row.append(del);
    wrap.append(row, ...stateWarnings(s).map((w) => h("div", "elv-warn", `⚠ ${w}`)));
    return wrap;
  }

  /** Cartes dont les détails sont ouverts : gardées d'un dessin à l'autre. */
  const opened = new Set<string>();

  function card(e: LivingElement) {
    const on = !!ctx.live()[e.id];
    const c = h("div", `elv-card${on ? " on" : ""}`);
    const head = h("div", "elv-row");
    head.append(nameInput(e.name, "Nom de l'élément", (v) => edit(e.id, (x) => (x.name = v))));
    if (on) head.append(h("span", "elv-live", "À l'écran"), button("Remettre au repos", "Arrête le mouvement et vide l'attente", () => ctx.rest(e.id)), button("Retirer", "Enlever de l'écran", () => ctx.hide(e.id)));
    else head.append(button("Mettre à l'écran", "Afficher sur ton overlay", () => ctx.show(e.id), "primary"));
    head.append(removeButton("cet élément", () => void run(ctx.remove(e.id))));

    const moves = h("div", "elv-row");
    const own = e.states.filter((s) => s.kind === "reaction");
    for (const s of own) {
      const b = button(`▶ ${s.name}`, on ? "Essayer ce mouvement" : "Mets l'élément à l'écran d'abord", () => ctx.play(e.id, s.id));
      b.disabled = !on;
      moves.append(b);
    }
    if (!own.length) moves.append(h("span", "hint", "Aucun mouvement pour l'instant."));
    if (e.states.length < MAX_STATES) moves.append(...addMove(e));

    const more = h("details");
    more.open = opened.has(e.id);
    more.addEventListener("toggle", () => (more.open ? opened.add(e.id) : opened.delete(e.id)));
    const section = (title: string, kind: "idle" | "reaction") => {
      const t = h("h5", "", title);
      if (kind === "idle") {
        const b = button("+ Au repos", "Copie le premier comme départ", () => addState(e, kind));
        if (e.states.length >= MAX_STATES) Object.assign(b, { disabled: true, title: `${MAX_STATES} au plus, repos et mouvements ensemble` });
        t.appendChild(b);
      }
      const rows = e.states.filter((s) => s.kind === kind).map((s) => stateRow(e, s, on));
      return rows.length ? [t, ...rows] : [];
    };
    const inner = h("div", "elv-more");
    inner.append(...section("Au repos (au hasard)", "idle"), ...section("Mouvements", "reaction"));
    more.append(h("summary", "", "Détails"), inner);
    c.append(head, moves, more);
    return c;
  }

  let late = false;
  function refresh() {
    // Un champ en cours de saisie n'est pas effacé : on redessine quand on en sort.
    const a = document.activeElement;
    if (a instanceof HTMLInputElement && list.contains(a)) {
      if (late) return;
      late = true;
      a.addEventListener("blur", () => ((late = false), setTimeout(refresh, 0)), { once: true });
      return;
    }
    const all = Object.values(ctx.elements()).sort((x, y) => x.name.localeCompare(y.name));
    list.replaceChildren(...(all.length ? all.map(card) : [h("p", "empty", "Aucun élément. Crée-en un : il reste à l'écran, vit tout seul et bouge quand ton chat le demande.")]));
  }
  refresh();
  return { refresh };
}
