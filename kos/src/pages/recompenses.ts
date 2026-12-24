import "../theme.css";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import type { Backend } from "../recompenses/backend";
import { rewardForm } from "../recompenses/form";
import { filterOf, groupRewards, matches, priceChanges, readCost, saleOf, type Filter, type Links, type Row } from "../recompenses/model";
import { current, missingTwitchScopes, onTwitchChange } from "../twitch/auth";
import { pendingCopies, setPendingCopy } from "../twitch/rewards";
import { fromApi, toBody, type ApiReward } from "../twitch/rewardsModel";

// Récompenses : tous les points de chaîne au même endroit. Les prix se changent
// dans la liste et partent ensemble ; le reste s'ouvre sous la ligne.
// ?demo=1 en développement : une fausse chaîne, sans compte ni Twitch.

const demo = import.meta.env.DEV && new URLSearchParams(location.search).get("demo") === "1";

async function open(): Promise<Backend> {
  if (import.meta.env.DEV && demo) return (await import("../recompenses/demo")).demoBackend();
  const member = await requireMember();
  if (!member.actorId) {
    blockPage("Compte non relié", "Ton compte n'est lié à aucun membre Re:log.");
    throw new Error("no actor");
  }
  return (await import("../recompenses/backend")).liveBackend(member.actorId);
}
const api = await open();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let all: ApiReward[] | null = null;
let manageable = new Set<string>();
let links: Links | null = null;
/** Prix écrits et pas encore enregistrés. */
const drafts = new Map<string, string>();
/** Prix choisis pour des récompenses pas encore créées. */
const wishes = new Map<string, string>();
/** Réglages ouverts : gardés tels quels quand la liste se redessine. */
let editor: { key: string; el: HTMLElement } | null = null;
/** Une action après l'autre : on peut enchaîner sans attendre Twitch. */
let queue: Promise<unknown> = Promise.resolve();
let working = 0;
let filter: Filter = "tout";
/** Lignes montrées, choisies quand on cherche ou filtre : une ligne qu'on vient de changer ne disparaît pas. */
let shown: Set<string> | null = null;
/** Dernier message, affiché sous la ligne qu'il concerne ; sans ligne, sous les prix. */
let note: { key: string; kind: "ok" | "err"; text: string } | null = null;

function say(kind: "ok" | "err", text: string, key = "") {
  note = { key, kind, text };
  render();
}
function noteEl(key: string) {
  if (note?.key !== key) return [];
  const el = node("div", `feedback full ${note.kind}`, note.text);
  el.setAttribute("role", "status");
  return [el];
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function button(text: string, cls: string, fn: () => void) {
  const b = node("button", cls, text);
  b.type = "button";
  b.addEventListener("click", fn);
  return b;
}

/** À la suite des autres ; la liste est relue ensuite, même après une erreur. */
function act(p: () => Promise<unknown>, ok: string, key = ""): Promise<void> {
  working++;
  const mine = queue.then(async () => {
    try {
      await p();
      note = { key, kind: "ok", text: ok };
    } finally {
      working--;
      await load();
    }
  });
  queue = mine.catch(() => {});
  return mine;
}
const tryAct = (p: () => Promise<unknown>, ok: string, key = "") => act(p, ok, key).catch((e) => say("err", (e as Error).message, key));

// ---------- Lignes ----------

const points = (n: number) => `${n.toLocaleString("fr-FR")} points`;
const dur = (s: number) => (s % 60 === 0 ? `${s / 60} min` : `${s} s`);
function metaOf(r: ApiReward): string {
  const parts: string[] = [];
  if (r.is_user_input_required) parts.push("le viewer écrit un texte");
  if (r.global_cooldown_setting.is_enabled) parts.push(`délai de ${dur(r.global_cooldown_setting.global_cooldown_seconds)}`);
  if (r.max_per_stream_setting.is_enabled) parts.push(`${r.max_per_stream_setting.max_per_stream} par live`);
  if (r.max_per_user_per_stream_setting.is_enabled) parts.push(`${r.max_per_user_per_stream_setting.max_per_user_per_stream} par viewer`);
  return parts.join(", ");
}

function priceField(row: Row, changedNow: (on: boolean) => void) {
  const map = row.reward ? drafts : wishes;
  const key = row.reward?.id ?? row.key;
  const wrap = node("label", "price");
  const input = node("input");
  input.inputMode = "numeric";
  input.autocomplete = "off";
  input.dataset.f = `prix ${row.key}`;
  input.value = map.get(key) ?? row.cost.toLocaleString("fr-FR");
  input.setAttribute("aria-label", `Prix de ${row.title}, en points`);
  const mark = () => {
    const cost = readCost(input.value);
    wrap.classList.toggle("bad", cost === null);
    const changed = !!row.reward && cost !== null && cost !== row.cost;
    wrap.classList.toggle("changed", changed);
    changedNow(changed);
  };
  input.addEventListener("input", () => {
    if (readCost(input.value) === row.cost) map.delete(key);
    else map.set(key, input.value);
    mark();
    renderSave();
  });
  // On entre dans le champ : tout est sélectionné, il suffit de taper.
  let fresh = false;
  input.addEventListener("focus", () => {
    if (restoring) return;
    input.value = input.value.replace(/\s/g, "");
    input.select();
    fresh = true;
  });
  input.addEventListener("click", () => (fresh && input.select(), (fresh = false)));
  input.addEventListener("blur", () => {
    const cost = readCost(input.value);
    if (cost !== null) input.value = cost.toLocaleString("fr-FR");
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      if (readCost(input.value) === null) return;
      if (row.reward) void savePrices(row.reward.id);
      nextPrice(input, 1);
    } else if (e.key === "ArrowDown") nextPrice(input, 1);
    else if (e.key === "ArrowUp") nextPrice(input, -1);
    else if (e.key === "Escape" && map.has(key)) {
      map.delete(key);
      input.value = String(row.cost);
      input.select();
      mark();
      renderSave();
    } else return;
    e.preventDefault();
  });
  mark();
  wrap.append(input, "points");
  return wrap;
}

function nextPrice(from: HTMLInputElement, step: number) {
  const list = [...document.querySelectorAll<HTMLInputElement>(".price input")];
  const to = list[list.findIndex((i) => i.dataset.f === from.dataset.f) + step];
  if (!to) return;
  to.focus({ preventScroll: true });
  to.closest(".row")!.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
}
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const SALE = { vente: "En vente", pause: "En pause", masquee: "Masquée" };

function rowEl(row: Row) {
  const el = node("div", "row");
  const title = node("div", "t", row.title);
  const r = row.reward;
  const isOpen = editor?.key === row.key;
  // Prix changé : le bouton de la ligne l'enregistre, sans aller le chercher ailleurs.
  let changed = false;
  const edit = button("", "btn-sm edit", () => (changed ? void savePrices(r!.id) : isOpen ? closeEditor() : openEditor(row)));
  edit.dataset.f = `bouton ${row.key}`;
  const price = priceField(row, (on) => {
    changed = on;
    edit.textContent = on ? "Enregistrer" : isOpen ? "Fermer" : "Régler";
    edit.classList.toggle("on", on);
  });
  el.append(title, price);
  if (!r) {
    title.append(node("span", "meta", "Pas encore créée"));
    el.append(
      button("Créer", "btn-sm wide", () => {
        const cost = readCost(wishes.get(row.key) ?? String(row.cost));
        if (cost === null) return say("err", `Le prix de « ${row.title} » est un nombre entier, 1 au minimum.`, row.key);
        void tryAct(async () => {
          await (row.bug ? api.createBug(row.bug, cost) : api.createPub(cost));
          wishes.delete(row.key);
        }, row.bug ? `« ${row.title} » créée et en vente (${points(cost)}).` : `« ${row.title} » créée (${points(cost)}). Elle reste en pause tant que l'Atelier est fermé.`, row.key);
      }),
      ...noteEl(row.key),
    );
    return el;
  }
  const meta = metaOf(r);
  if (meta) title.append(node("span", "meta", meta));
  const sale = saleOf(r);
  const onSale = sale === "vente";
  const sw = button("", "sale", () => {
    // La réponse se voit tout de suite ; la relecture qui suit remet la vérité de Twitch.
    all = all!.map((x) => (x.id === r.id ? { ...x, is_paused: onSale, is_enabled: true } : x));
    render();
    const atelier = row.kind === "pub" ? (onSale ? " L'Atelier est fermé." : " L'Atelier est ouvert.") : "";
    void tryAct(() => api.sell(row, !onSale), `« ${r.title} » ${onSale ? "en pause" : "en vente"}.${atelier}`, row.key);
  });
  sw.append(node("i"), SALE[sale]);
  sw.dataset.f = `vente ${row.key}`;
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-checked", String(onSale));
  sw.setAttribute("aria-label", `${r.title} en vente`);
  edit.setAttribute("aria-expanded", String(isOpen));
  el.append(sw, edit);
  el.append(...noteEl(row.key));
  if (isOpen) el.append(editor!.el);
  return el;
}

// ---------- Réglages ----------

function closeEditor() {
  const key = editor?.key;
  editor = null;
  render();
  const back = key === "new" ? $("new") : [...document.querySelectorAll<HTMLElement>("[data-f]")].find((e) => e.dataset.f === `bouton ${key}`);
  if (document.activeElement === document.body) back?.focus({ preventScroll: true });
}
function openEditor(row: Row | null) {
  const el = rewardForm(row, {
    close: closeEditor,
    async save(body, title) {
      await act(() => (row ? api.update(row.reward!.id, body) : api.create(body)), row ? `« ${title} » enregistrée.` : `« ${title} » créée et en vente.`, row?.key ?? "new");
      if (!row) show("tout");
      closeEditor();
    },
    ...(row && {
      async remove() {
        await act(() => api.remove(row), `« ${row.title} » supprimée.`);
        drafts.delete(row.reward!.id);
        closeEditor();
      },
    }),
  });
  note = null;
  editor = { key: row?.key ?? "new", el };
  render();
  el.addEventListener("keydown", (e) => e.key === "Escape" && closeEditor());
  el.querySelector("input")!.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest", behavior: calm() ? "auto" : "smooth" });
}
$("new").addEventListener("click", () => (editor?.key === "new" ? closeEditor() : openEditor(null)));

// ---------- Prix ----------

function renderSave() {
  const { changes, bad } = priceChanges(drafts, all ?? []);
  const n = changes.length;
  $("count").textContent = bad.length ? "Un prix est un nombre entier de points, 1 au minimum." : n ? `${n} prix à enregistrer.` : "Entrée enregistre un prix et passe au suivant.";
  $<HTMLButtonElement>("save").disabled = !n || bad.length > 0;
  $<HTMLButtonElement>("undo").disabled = drafts.size === 0;
}

/** Un seul prix, sous sa ligne, ou tous. */
async function savePrices(only?: string) {
  const { changes, bad } = priceChanges(only ? new Map([[only, drafts.get(only) ?? ""]]) : drafts, all ?? []);
  if (!changes.length || bad.length) return;
  const key = only ? (rows().find((r) => r.reward?.id === only)?.key ?? "") : "";
  await tryAct(async () => {
    const failed: string[] = [];
    let why = "";
    for (const c of changes)
      try {
        await api.update(c.id, { cost: c.cost });
        // Retouché pendant l'envoi : le nouveau prix reste à enregistrer.
        if (readCost(drafts.get(c.id) ?? "") === c.cost) drafts.delete(c.id);
      } catch (e) {
        failed.push(c.title);
        why = (e as Error).message;
      }
    // Les prix refusés restent écrits, pour réessayer.
    if (failed.length) throw new Error(`Prix pas changé : ${failed.join(", ")}. ${why}`);
  }, changes.length > 1 ? `${changes.length} prix changés sur Twitch.` : `« ${changes[0].title} » passe à ${points(changes[0].cost)}.`, key);
}
$("save").addEventListener("click", () => void savePrices());
$("undo").addEventListener("click", () => {
  drafts.clear();
  note = null;
  render();
});
addEventListener("beforeunload", (e) => priceChanges(drafts, all ?? []).changes.length && e.preventDefault());

// ---------- Créées ailleurs ----------

function renderOthers(list: ApiReward[]) {
  const pending = demo ? {} : pendingCopies();
  $("others").replaceChildren(
    ...list.map((r) => {
      const el = node("div", "row");
      el.append(node("div", "t", r.title), node("span", "read", points(r.cost)));
      if (pending[r.id]) el.append(node("span", "hint wide", "Copie en attente"));
      else
        el.append(
          button("Recréer dans le K-OS", "btn-sm wide", () => {
            if (demo) return say("ok", "En démo, rien n'est recréé.");
            setPendingCopy(r.id, fromApi(r));
            render();
            $("pending-panel").scrollIntoView({ block: "nearest" });
          }),
        );
      return el;
    }),
  );

  const copies = Object.entries(pending);
  $("pending-panel").hidden = !copies.length || !!shown;
  $("pending").replaceChildren(
    ...copies.map(([oldId, f]) => {
      const el = node("div", "row");
      el.append(node("div", "t", f.title), node("span", "read", points(f.cost)));
      const steps = node("ol", "steps full");
      const first = node("li");
      if (all!.some((r) => r.id === oldId)) {
        const a = node("a", "", "Supprime l'ancienne sur Twitch");
        a.href = `https://dashboard.twitch.tv/u/${encodeURIComponent(current()?.login ?? "")}/viewer-rewards/channel-points/rewards`;
        a.target = "_blank";
        a.rel = "noopener";
        first.append(a, " : son titre doit être libre.");
      } else first.textContent = "L'ancienne est bien supprimée.";
      steps.append(first, node("li", "", "Reviens ici et clique sur « Créer la copie »."));
      const btns = node("div", "btn-row full");
      const drop = () => (setPendingCopy(oldId, null), render());
      btns.append(
        button("Créer la copie", "btn-sm primary", () => void tryAct(async () => (await api.create(toBody({ ...f, paused: false }, "create")), setPendingCopy(oldId, null)), `« ${f.title} » recréée. Pense à refaire « Lier » dans Directives ou Protocoles.`)),
        button("Annuler", "btn-sm", drop),
      );
      el.append(steps, btns);
      return el;
    }),
  );
}

// ---------- Recherche et filtres ----------

const find = $<HTMLInputElement>("find");
const FILTERS: [Filter, string][] = [["tout", "Toutes"], ["vente", "En vente"], ["pause", "En pause"], ["creer", "À créer"], ["ailleurs", "Créées ailleurs"]];
const group = () => groupRewards(all ?? [], manageable, links ?? { bugs: {}, pub: "" });
const rows = () => (({ bugs, tools }) => [...bugs, ...tools])(group());

/** Choisit les lignes montrées. */
function show(f: Filter = filter) {
  if (f === "tout" && f !== filter) find.value = "";
  filter = f;
  const q = find.value;
  if (f === "tout" && !q.trim()) shown = null;
  else {
    const list = [...rows().map((r) => ({ key: r.key, title: r.title, f: filterOf(r.reward, false) })), ...group().others.map((r) => ({ key: r.id, title: r.title, f: filterOf(r, true) }))];
    shown = new Set(list.filter((r) => (f === "tout" || r.f === f) && matches(r.title, q)).map((r) => r.key));
  }
  render();
}
find.addEventListener("input", () => show());
find.addEventListener("keydown", (e) => {
  if (e.key === "Escape") ((find.value = ""), show());
  else if (e.key === "Enter" || e.key === "ArrowDown") document.querySelector<HTMLInputElement>(".price input")?.focus();
  else return;
  e.preventDefault();
});
// « / » amène à la recherche, sauf pendant qu'on écrit.
addEventListener("keydown", (e) => {
  if (e.key !== "/" || (e.target as HTMLElement).closest("input, textarea")) return;
  e.preventDefault();
  find.select();
});
$("clear").addEventListener("click", () => {
  find.value = "";
  show("tout");
  find.focus();
});

function renderFilters() {
  const g = group();
  const n: Record<Filter, number> = { tout: g.bugs.length + g.tools.length + g.others.length, vente: 0, pause: 0, creer: 0, ailleurs: g.others.length };
  for (const r of [...g.bugs, ...g.tools]) n[filterOf(r.reward, false)]++;
  $("filters").replaceChildren(
    ...FILTERS.map(([f, text]) => {
      const b = button(text, "", () => show(f));
      b.dataset.f = `filtre ${f}`;
      b.setAttribute("aria-pressed", String(f === filter));
      b.append(node("b", "", String(n[f])));
      return b;
    }),
  );
}

// ---------- Chargement ----------

/** Pendant un nouveau dessin : le champ retrouve sa sélection, il ne se resélectionne pas. */
let restoring = false;

function render() {
  if (!all || !links) return;
  // Ce qui a le focus le garde, avec sa sélection.
  const active = document.activeElement as HTMLInputElement | null;
  const f = active?.dataset.f;
  const typed = active?.value ?? "";
  const [from, to] = [active?.selectionStart ?? null, active?.selectionEnd ?? null];
  const g = group();
  const seen = (key: string) => !shown || shown.has(key) || editor?.key === key;
  const [bugs, tools, others] = [g.bugs.filter((r) => seen(r.key)), g.tools.filter((r) => seen(r.key)), g.others.filter((r) => seen(r.id))];
  $("bugs").replaceChildren(...bugs.map(rowEl));
  $("tools").replaceChildren(...tools.map(rowEl));
  renderOthers(others);
  $("p-bugs").hidden = !bugs.length;
  $("p-tools").hidden = !!shown && !tools.length;
  $("new-row").hidden = !!shown;
  $("p-others").hidden = !others.length;
  $("nothing").hidden = bugs.length + tools.length + others.length > 0;
  $("nothing-text").textContent = find.value.trim() ? `Aucune récompense ne correspond à « ${find.value.trim()} ».` : "Aucune récompense ici.";
  $("new-form").replaceChildren(...noteEl("new"), ...(editor?.key === "new" ? [editor.el] : []));
  $("new").setAttribute("aria-expanded", String(editor?.key === "new"));
  renderFilters();
  $("fb").replaceChildren(...noteEl(""));
  renderSave();
  $("total").textContent = `${all.length} récompenses sur 50 possibles`;
  if (!f) return;
  const back = [...document.querySelectorAll<HTMLInputElement>("[data-f]")].find((e) => e.dataset.f === f);
  restoring = true;
  back?.focus({ preventScroll: true });
  if (back?.matches(".price input")) {
    back.value = typed;
    back.setSelectionRange(from, to);
  }
  restoring = false;
}

function gate(text: string | null) {
  $("gate").hidden = text === null;
  $("main").hidden = text !== null;
  if (text === null) return;
  const a = node("a", "", "Mon compte");
  a.href = appUrl("compte.html");
  $("gate-text").replaceChildren(text, " Va dans ", a, ".");
}

let loading = 0;
async function load() {
  if (!demo) {
    const s = current();
    if (!s) return gate("Twitch n'est pas connecté sur cet appareil.");
    if (missingTwitchScopes(s).length) return gate("Le K-OS a besoin de nouveaux droits Twitch : reconnecte Twitch.");
  }
  gate(null);
  const ticket = ++loading;
  try {
    const r = await api.list();
    // Une action attend encore : sa propre relecture suivra.
    if (ticket !== loading || working) return render();
    all = r.all;
    manageable = r.manageable;
    render();
  } catch (e) {
    if (ticket === loading) say("err", (e as Error).message);
  }
}

$("reload").addEventListener("click", () => void load());
if (!demo) onTwitchChange(() => void load());
api.watchLinks((l) => {
  links = l;
  render();
});
renderSave();
void load();
