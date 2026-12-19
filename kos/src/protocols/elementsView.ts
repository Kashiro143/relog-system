import { MAX_STATES, stateWarnings, type ElementState, type LivingElement, type PublicElement } from "./elements";

// Carte « Éléments » de la page Protocoles : créer un élément, ses repos, ses
// réactions, sa place, et le mettre à l'écran. Chaque état s'ouvre dans le studio.

export interface ElementsContext {
  elements(): Record<string, LivingElement>;
  live(): Record<string, PublicElement>;
  save(e: LivingElement): Promise<void>;
  remove(id: string): Promise<void>;
  create(name: string): Promise<void>;
  show(id: string): void;
  hide(id: string): void;
  rest(id: string): void;
  play(id: string, state: string): void;
  openState(id: string, state: string): void;
}

const STYLE = `
.elv { display: grid; gap: 12px; }
.elv .elv-card { display: grid; gap: 10px; padding: 12px 14px; background: var(--panel-bg-alt); border-left: 2px solid var(--text-faint); }
.elv .elv-card.on { border-left-color: var(--accent-neon); }
.elv .elv-row { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; font-size: 13px; }
.elv .elv-row > .name { flex: 1 1 130px; min-width: 0; }
.elv input.nm { width: 100%; box-sizing: border-box; min-width: 0; }
.elv input[type="number"] { width: 84px; }
.elv .elv-row label { display: inline-flex; align-items: center; gap: 6px; color: var(--text-dim); font-size: 12px; }
.elv h5 { margin: 4px 0 0; display: flex; gap: 10px; align-items: center; font: 400 11px var(--font-display, sans-serif); letter-spacing: 2px; color: var(--text-dim); text-transform: uppercase; }
.elv .elv-state { display: grid; gap: 4px; padding-left: 10px; border-left: 1px dashed var(--border-strong); }
.elv .elv-warn { font-size: 12px; color: var(--warn); }
.elv .elv-live { font: 12px var(--font-mono); color: var(--accent-neon); }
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
function removeButton(what: string, fn: () => void) {
  let armed = false;
  const b = button("✕", `Supprimer ${what} (cliquer deux fois)`, () => {
    if (armed) return fn();
    armed = true;
    b.textContent = "Sûr ?";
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

  const adder = h("div", "btn-row");
  adder.style.marginTop = "12px";
  const newName = h("input");
  newName.maxLength = 60;
  newName.placeholder = "Nom de l'élément";
  newName.setAttribute("aria-label", "Nom du nouvel élément");
  adder.append(
    newName,
    button("+ Nouvel élément", "Créer un élément", () => {
      const n = newName.value.trim();
      if (!n) return say(false, "Donne un nom à l'élément.");
      newName.value = "";
      void run(ctx.create(n), "Élément créé ✓");
    }, "primary"),
    feedback,
  );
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

  function numberInput(label: string, value: number, min: number, max: number, step: string, onValue: (v: number) => void) {
    const l = h("label", "", label);
    const i = h("input");
    Object.assign(i, { type: "number", min: String(min), max: String(max), step, value: String(value) });
    i.addEventListener("change", () => {
      const v = Number(i.value);
      if (i.value.trim() === "" || !Number.isFinite(v)) return void (i.value = String(value));
      i.value = String(Math.max(min, Math.min(max, v)));
      onValue(Number(i.value));
    });
    l.appendChild(i);
    return l;
  }

  function addState(e: LivingElement, kind: "idle" | "reaction") {
    edit(e.id, (c) => {
      if (c.states.length >= MAX_STATES) return;
      const base = c.states.find((s) => s.kind === "idle")!;
      const n = c.states.filter((s) => s.kind === kind).length + 1;
      c.states.push({ id: freeId(c), name: `${kind === "idle" ? "Repos" : "Réaction"} ${n}`, kind, stay: false, timeline: structuredClone(base.timeline) });
    });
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
      const play = button("▶", on ? "Jouer cette réaction" : "Mets l'élément à l'écran d'abord", () => ctx.play(e.id, s.id));
      play.disabled = !on;
      row.append(l, play);
    }
    row.append(button("✎ Studio", "Modifier dans le studio", () => ctx.openState(e.id, s.id)));
    const dup = button("⧉", "Dupliquer", () => edit(e.id, (c) => c.states.length < MAX_STATES && c.states.push({ ...structuredClone(s), id: freeId(c), name: `${s.name} (copie)`.slice(0, 60) })));
    dup.disabled = e.states.length >= MAX_STATES;
    row.append(dup);
    const lastIdle = s.kind === "idle" && e.states.filter((x) => x.kind === "idle").length === 1;
    const del = removeButton("cet état", () => edit(e.id, (c) => (c.states = c.states.filter((x) => x.id !== s.id))));
    if (lastIdle) Object.assign(del, { disabled: true, title: "Un élément garde toujours au moins un repos" });
    row.append(del);
    wrap.append(row, ...stateWarnings(s).map((w) => h("div", "elv-warn", `⚠ ${w}`)));
    return wrap;
  }

  function card(e: LivingElement) {
    const on = !!ctx.live()[e.id];
    const c = h("div", `elv-card${on ? " on" : ""}`);
    const head = h("div", "elv-row");
    head.append(nameInput(e.name, "Nom de l'élément", (v) => edit(e.id, (x) => (x.name = v))));
    if (on) head.append(h("span", "elv-live", "◉ à l'écran"), button("Remettre au repos", "Arrête la réaction et vide l'attente", () => ctx.rest(e.id)), button("Retirer", "Enlever de l'écran", () => ctx.hide(e.id)));
    else head.append(button("Mettre à l'écran", "Afficher sur ton overlay", () => ctx.show(e.id), "primary"));
    head.append(removeButton("cet élément", () => void run(ctx.remove(e.id))));

    const place = h("div", "elv-row");
    place.append(
      numberInput("Décaler X", e.x, -1920, 1920, "10", (v) => edit(e.id, (x) => (x.x = v))),
      numberInput("Décaler Y", e.y, -1920, 1920, "10", (v) => edit(e.id, (x) => (x.y = v))),
      numberInput("Taille", e.scale, 0.1, 4, "0.1", (v) => edit(e.id, (x) => (x.scale = v))),
    );
    const section = (title: string, kind: "idle" | "reaction", add: string, empty: string) => {
      const t = h("h5", "", title);
      const b = button(add, "Copie le premier repos comme départ", () => addState(e, kind));
      if (e.states.length >= MAX_STATES) Object.assign(b, { disabled: true, title: `${MAX_STATES} états au plus` });
      t.appendChild(b);
      const rows = e.states.filter((s) => s.kind === kind).map((s) => stateRow(e, s, on));
      return [t, ...(rows.length ? rows : [h("span", "hint", empty)])];
    };
    c.append(head, place, ...section("Repos (au hasard)", "idle", "+ Repos", ""), ...section("Réactions", "reaction", "+ Réaction", "Aucune réaction : ajoutes-en une, puis lance-la avec le bloc « Faire réagir » d'un protocole."));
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
    list.replaceChildren(...(all.length ? all.map(card) : [h("p", "empty", "Aucun élément. Crée-en un : il reste à l'écran, vit tout seul et réagit à ton chat.")]));
  }
  refresh();
  return { refresh };
}
