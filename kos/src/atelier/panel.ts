import type { BugId } from "../barre/model";
import type { AtelierStore } from "./data";
import { PATCHES } from "../barre/bugContent";
import { creationFixe } from "./fixe";
import { mountBugForm, type BugForm } from "./form";
import { MAX_POOL, acceptPatch, cleanContenu, FACES, contenuProblem, readContenu, refusePatch, titleOf, typeInfo, type AtelierSettings, type Contenu, type Pending, type Pool } from "./model";

// Zone Atelier du dock : Kashiro accepte, corrige ou refuse. Les décisions partent
// en une écriture ; le dock pilote règle ensuite l'achat (redeem.ts).

export interface PanelDeps {
  store: AtelierStore;
  link: string;
  now(): number;
  openAtelier(on: boolean): Promise<void>;
  createReward(): Promise<void>;
  /** La récompense porte encore son nom d'avant. */
  outdated(): Promise<boolean>;
  updateReward(): Promise<void>;
  /** « Voir en entier », dans l'aperçu du dock. */
  play(c: Contenu, by: string): void;
  /** Sur le stream. */
  test(cid: string, bug: BugId): Promise<void>;
  /** Création retirée : ferme aussi sa fenêtre dans K-OS Défense. */
  removed(cid: string): Promise<void>;
  ban(uid: string, login: string): Promise<void>;
  failed(): ReadonlyMap<string, string>;
  retry(id: string): void;
  forget(id: string): Promise<void>;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const button = (text: string, click: (b: HTMLButtonElement) => void, cls = "btn btn-sm") => {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", () => click(b));
  return b;
};
/** Demande un deuxième clic : pas de fenêtre du navigateur, un dock OBS peut les bloquer. */
const twice = (text: string, sure: string, go: (b: HTMLButtonElement) => void) => {
  let armed = 0;
  return button(text, (b) => {
    if (armed) {
      clearTimeout(armed);
      armed = 0;
      b.textContent = text;
      return go(b);
    }
    b.textContent = sure;
    armed = window.setTimeout(() => ((armed = 0), (b.textContent = text)), 5000);
  }, "btn btn-sm danger");
};

/** Ce que l'image fixe ne montre pas, une ligne chacun. `all` : tout, pour la liste sans image. */
function extras(c: Contenu, all = false): string[] {
  const row = (name: string, list?: string[]) => (list?.length ? [`${name} : ${list.join(" / ")}`] : []);
  const face = FACES.find((f) => f.id === c.ad?.face)?.label;
  if (c.ad) return [...(all ? [c.ad.text, ...row("Étoile", c.ad.star ? [c.ad.star] : [])] : []), ...row("Autocollants", c.ad.bits), ...row("Réaction", face ? [face] : [])];
  const p = c.petit;
  return [
    ...(all ? row(p.type === "bleu" ? "Modules" : "Avec", p.more) : []),
    ...(all ? row("Réponses", p.choices) : []),
    ...row("Bonne réponse", p.choices && [p.choices[p.good ?? 0]]),
    ...row("Chargement", p.loads),
    ...row("Effet sur la barre", p.patch === undefined ? [] : [PATCHES[p.patch].name]),
  ];
}

export function mountAtelierPanel(root: HTMLElement, d: PanelDeps): { refresh(): void } {
  let settings: AtelierSettings | null = null;
  let pending: Record<string, Pending> = {};
  let pool: Pool = {};

  root.innerHTML = `<h4>Atelier</h4>
    <div class="atp">
      <div class="atp-bar"></div>
      <p class="feedback" role="status"></p>
      <p class="atp-warn atp-secret" hidden>Pas encore lu : ne montre pas ce dock en stream.</p>
      <div class="atp-list"></div>
      <details class="atp-mine"><summary></summary><div></div></details>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const fb = q(".feedback");
  const say = (kind: "ok" | "err" | "", text: string) => {
    fb.className = `feedback ${kind}`.trim();
    fb.textContent = text;
  };
  /** Grise les boutons de `zone` pendant l'envoi, et dit l'erreur. */
  const run = async (zone: HTMLElement, job: () => Promise<unknown>, done = "") => {
    const list = [...zone.querySelectorAll("button")].filter((b) => !b.disabled);
    list.forEach((b) => (b.disabled = true));
    try {
      await job();
      say("ok", done);
      return true;
    } catch (e) {
      say("err", (e as Error).message);
      return false;
    } finally {
      list.forEach((b) => (b.disabled = false));
    }
  };

  // ---------- Ouvrir, fermer, lien ----------

  const head = q(".atp-bar");
  const state = el("span");
  const toggle = button("", () => void run(head, () => d.openAtelier(!settings!.on)));
  const create = button("Créer la récompense", () => void run(head, d.createReward, "Récompense « Créer un bug » créée (2 000 points). Tu peux ouvrir l'Atelier."), "btn btn-sm primary");
  const copy = button("Copier le lien", () =>
    void navigator.clipboard.writeText(d.link).then(() => say("ok", "Lien copié."), () => say("err", `Copie impossible. Le lien : ${d.link}`)));
  const rename = button("Mettre à jour la récompense", () => void run(head, d.updateReward, "Récompense renommée « Créer un bug » sur Twitch.").then((ok) => ok && (rename.hidden = true)));
  rename.hidden = true;
  head.append(state, toggle, create, copy, rename);
  /** Une seule question à Twitch par récompense. */
  let checked = "";
  const checkReward = () => {
    const id = settings?.rewardId ?? "";
    if (id === checked) return;
    checked = id;
    rename.hidden = true;
    if (id) d.outdated().then((old) => checked === id && (rename.hidden = !old), () => {});
  };

  const drawHead = () => {
    const on = !!settings?.on;
    const has = !!settings?.rewardId;
    state.textContent = on ? "Atelier ouvert" : has || !settings ? "Atelier fermé" : "Pas encore de récompense";
    state.className = `atp-state ${on ? "on" : ""}`.trim();
    toggle.textContent = on ? "Fermer" : "Ouvrir";
    toggle.className = `btn btn-sm ${on ? "" : "primary"}`.trim();
    toggle.hidden = !settings || (!has && !on);
    create.hidden = !settings || has;
  };

  // ---------- Propositions ----------
  // Une carte par achat, faite une seule fois : une correction en cours n'est jamais effacée.

  const list = q(".atp-list");
  const empty = el("p", "empty", "Aucun bug à lire.");
  const cards = new Map<string, HTMLElement>();
  const badge = new Map<string, HTMLElement>();

  function decide(id: string, card: HTMLElement, c: Contenu | null, launch: boolean): void {
    const p = pending[id];
    if (!p || p.decision) return;
    if (c && Object.keys(pool).length >= MAX_POOL) return say("err", "Retire d'abord une création : tu en as déjà 60.");
    void run(card, () => d.store.patch(c ? acceptPatch(id, p, c, launch, d.now()) : refusePatch(id, p, d.now())), c ? (launch ? `Bug de ${p.user} accepté, il passe dès que possible.` : `Bug de ${p.user} accepté.`) : `Bug de ${p.user} refusé, ses points vont être rendus.`);
  }

  function makeCard(id: string, p: Pending): HTMLElement {
    const card = el("article", "atp-card");
    const what = readContenu(p);
    const title = el("h5", "atp-title", `${typeInfo(p).label} de ${p.user}`);
    const view = el("div", "atp-view");
    const extra = el("p", "atp-bits");
    const warn = el("p", "atp-warn");
    const draw = (c: Contenu) => {
      creationFixe(view, c, p.user);
      const text = contenuProblem(c)?.text;
      warn.textContent = text ? `À regarder : ${text}` : "";
      warn.hidden = !text;
      extra.textContent = extras(c).join("\n");
      extra.hidden = !extra.textContent;
    };

    let form: BugForm | null = null;
    const normal = el("div", "atp-do");
    /** Une correction vide ne part pas ; le reste est l'affaire de Kashiro. */
    const mine = (): Contenu | null => {
      const c = cleanContenu(form!.value());
      form!.problem(c ? null : contenuProblem(readContenu(form!.value())));
      return c;
    };
    const edit = (on: boolean) => {
      fields.hidden = fixRow.hidden = !on;
      normal.hidden = more.hidden = on;
      if (!on) return draw(what);
      if (form) form.set(what);
      else form = mountBugForm(fields, what, () => draw(readContenu(form!.value())));
    };
    const fields = el("div");
    fields.hidden = true;
    const fixRow = el("div", "atp-do");
    fixRow.hidden = true;
    fixRow.append(
      button("Accepter ma version", () => { const c = mine(); if (c) decide(id, card, c, false); }, "btn primary"),
      button("Accepter et lancer", () => { const c = mine(); if (c) decide(id, card, c, true); }, "btn"),
      button("Annuler", () => edit(false), "btn"),
    );
    normal.append(
      button("Accepter", () => decide(id, card, what, false), "btn primary"),
      button("Corriger", () => edit(true), "btn"),
      button("Refuser", () => decide(id, card, null, false), "btn danger"),
    );
    const more = el("details", "atp-more");
    const rest = el("div", "atp-do");
    rest.append(
      button("Accepter et lancer", () => decide(id, card, what, true), "btn"),
      button("Voir en entier", () => d.play(what, p.user), "btn"),
      twice(`Bloquer ${p.user}`, "Sûr ? Bug refusé, Instances bloquées aussi", () => void run(card, async () => {
        await d.ban(p.uid, p.login);
        if (pending[id] && !pending[id].decision) await d.store.patch(refusePatch(id, p, d.now()));
      }, `${p.user} est bloqué. Tu peux le débloquer dans le dock des Instances.`)),
    );
    more.append(el("summary", "", "Plus"), rest);
    card.append(title, view, warn, extra, fields, normal, fixRow, more);
    // La carte doit être dans la page pour mesurer sa largeur.
    list.append(card);
    draw(what);
    return card;
  }

  /** Décision prise, achat pas encore réglé. */
  function drawBadge(id: string, p: Pending) {
    const why = d.failed().get(id);
    const key = `${p.decision}|${why ?? ""}`;
    let row = badge.get(id);
    if (row?.dataset.key === key) return;
    const next = el("div", "atp-wait");
    next.dataset.key = key;
    const verb = p.decision === "ok" ? "valider" : "rembourser";
    if (why) {
      next.append(
        el("p", "", `Twitch refuse de ${verb} l'achat de ${p.user} : ${why} Réessaie, ou fais-le à la main dans ta file de récompenses sur Twitch.`),
        button("Réessayer", () => d.retry(id)),
        button("C'est fait", () => void run(next, () => d.forget(id))),
      );
    } else next.append(el("p", "", `${p.user} : ${p.decision === "ok" ? "achat à valider" : "points à rendre"}. Le dock qui pilote s'en occupe.`));
    if (row) row.replaceWith(next);
    else list.append(next);
    row = next;
    badge.set(id, row);
  }

  const drawList = () => {
    for (const [map, keep] of [[cards, (p?: Pending) => p && !p.decision], [badge, (p?: Pending) => p?.decision]] as const)
      for (const [id, e] of map) if (!keep(pending[id])) (e.remove(), map.delete(id));
    const rows = Object.entries(pending).sort((a, b) => a[1].at - b[1].at);
    for (const [id, p] of rows) {
      if (p.decision) drawBadge(id, p);
      else if (!cards.has(id)) cards.set(id, makeCard(id, p));
    }
    q(".atp-secret").hidden = !cards.size;
    if (rows.length) empty.remove();
    else list.append(empty);
  };

  // ---------- Mes créations ----------

  const mine = q<HTMLDetailsElement>(".atp-mine");
  const opened = new Set<string>();
  const drawMine = () => {
    const rows = Object.entries(pool).sort((a, b) => b[1].at - a[1].at);
    mine.querySelector("summary")!.textContent = `Bugs acceptés (${rows.length})`;
    const box = mine.querySelector("div")!;
    box.replaceChildren(
      ...rows.map(([cid, c]) => {
        const row = el("div", "atp-row");
        const on = el("input");
        on.type = "checkbox";
        on.checked = c.on;
        on.title = "Peut passer sur le stream";
        on.setAttribute("aria-label", `« ${titleOf(c)} » peut passer sur le stream`);
        on.addEventListener("change", () => void run(row, () => d.store.patch({ [`pool/${cid}/on`]: on.checked })).then((ok) => ok || (on.checked = !on.checked)));
        const more = el("details");
        more.open = opened.has(cid);
        more.addEventListener("toggle", () => (more.open ? opened.add(cid) : opened.delete(cid)));
        const line = el("summary", "", `${typeInfo(c).label} : ${titleOf(c)}, par ${c.by}`);
        const acts = el("div", "atp-do");
        acts.append(
          button("Voir", () => d.play(c, c.by)),
          button("Tester sur le stream", () => void run(row, () => d.test(cid, typeInfo(c).bug), "Test envoyé sur le stream.")),
          twice("Retirer", "Sûr ? Clique encore", () => void run(row, async () => {
            await d.store.patch({ [`pool/${cid}`]: null, [`play/${cid}`]: null });
            await d.removed(cid);
          }, `Bug de ${c.by} retiré.`)),
        );
        const detail = extras(c, true).join("\n");
        more.append(line, ...(detail ? [el("p", "", detail)] : []), acts);
        row.append(on, more);
        return row;
      }),
      ...(rows.length ? [] : [el("p", "empty", "Aucune pour le moment.")]),
    );
  };

  d.store.watchSettings((s) => ((settings = s), drawHead(), checkReward()));
  d.store.watchPending((p) => ((pending = p), drawList()));
  d.store.watchPool((p) => ((pool = p), drawMine()));
  drawHead();
  return { refresh: drawList };
}
