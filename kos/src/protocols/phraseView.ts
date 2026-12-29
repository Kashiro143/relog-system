import type { Voix } from "./voix";
import type { LivingElement } from "./elements";
import { AVATARS, DEFAULT_VOICE, type Protocol, type Trigger, type Who } from "./model";
import { MOVES, moveStateId, type MoveId } from "./moves";
import { mountNewElement, type NewElementContext } from "./newElementForm";
import { normalizeSpamRule } from "./emoteSpam";
import { normalizeEventRule } from "./eventTrigger";
import { defaultCooldown, kindOf, MAX_ACTIONS, missing, newAction, PHRASE_KINDS, phraseName, readAction, readSceneOf, thenText, whenText, type PhraseBlock, type PhraseKind, type PhraseNames } from "./phrase";
import { clampNum, type Block, type Scene } from "./recipe";

// Éditeur « Quand… alors… ». Il modifie directement les blocs de la recette :
// ce que la phrase n'affiche pas reste tel quel. Rien n'est enregistré ici.

export interface PhraseReward {
  id: string;
  title: string;
  /** Sans texte et sans file de demandes : Twitch ne prévient pas le K-OS. */
  unseen: boolean;
}
export interface PhraseDraft {
  protocol: Protocol;
  /** Scènes nouvelles ou changées, utilisées par la phrase. */
  scenes: Record<string, Scene>;
}
export interface PhraseContext {
  names(): PhraseNames;
  voices(): Voix[];
  /** null = Twitch pas connecté, ou liste refusée. */
  rewards(): Promise<PhraseReward[] | null>;
  /** Attend que la récompense soit utilisée ; null si le chat n'est pas connecté. Renvoie « annuler ». */
  capture(onReward: (id: string, title: string) => void): (() => void) | null;
  importSound(f: File): Promise<{ id: string; name: string }>;
  newSceneId(): string;
  /** Scène utilisée aussi par un autre protocole. */
  sceneShared(id: string): boolean;
  openScene(id: string): void;
  newElement: NewElementContext;
  /** Ouvre le mouvement dans le studio (l'ajoute à l'élément si besoin). */
  customize(element: string, state: string): Promise<void>;
  resetMove(element: string, state: string): Promise<void>;
  /** Nombre de réactions enregistrées qui jouent ce mouvement. */
  usage(element: string, state: string): number;
  save(d: PhraseDraft): Promise<void>;
  tryOut(d: PhraseDraft): { ok: boolean; text: string };
  openRecipe(d: PhraseDraft): void;
  close(): void;
}

const STYLE = `
.phr { display: grid; gap: 14px; }
.phr[hidden] { display: none; }
.phr .phr-body, .phr .phr-opts { display: grid; gap: 12px; }
.phr .phr-line { position: relative; display: grid; gap: 8px; padding: 14px 16px; background: var(--panel-bg); border: 1px solid var(--border); }
.phr .phr-body > button { justify-self: start; }
.phr .phr-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; min-width: 0; }
.phr .phr-row > b { min-width: 66px; color: var(--text-strong); font-size: 16px; }
.phr .phr-row select, .phr .phr-row input:not([type="checkbox"]) { flex: 0 1 auto; max-width: 100%; min-width: 0; }
.phr .phr-row label { display: inline-flex; gap: 8px; align-items: center; color: var(--text-dim); font: 400 14px var(--font-ui); letter-spacing: 0; text-transform: none; }
.phr .phr-row input[type="number"] { width: 84px; }
.phr .phr-line:has(.push) { padding-right: 62px; }
.phr .phr-row .push { position: absolute; top: 15px; right: 14px; }
.phr .phr-warn { color: var(--warn); font-size: 14px; }
.phr summary { width: fit-content; cursor: pointer; font-size: 14px; font-weight: 600; color: var(--text-dim); }
`;
function injectStyleOnce() {
  if (document.getElementById("phrase-style")) return;
  const s = document.createElement("style");
  s.id = "phrase-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
function button(text: string, fn: () => void, cls = "btn-sm", title = "") {
  const b = h("button", cls, text);
  b.type = "button";
  if (title) b.title = title;
  b.addEventListener("click", fn);
  return b;
}

const WHEN: Record<Trigger["kind"], string> = {
  command: "on tape une commande",
  reward: "on utilise une récompense",
  event: "un abonnement, un cadeau ou un raid arrive",
  "emote-spam": "une emote est spammée",
  users: "une personne parle",
};
const WHO: [Who, string][] = [["all", "Tout le monde"], ["subs", "Abonnés, VIP, modos"], ["vip", "VIP et modos"], ["mods", "Modérateurs"], ["broadcaster", "Moi seulement"]];

function newTrigger(kind: Trigger["kind"]): Trigger {
  switch (kind) {
    case "command":
      return { kind, command: "", who: "all" };
    case "reward":
      return { kind, rewardId: "", label: "" };
    case "event":
      return { kind, sub: true, gift: false, raid: false };
    case "emote-spam":
      return { kind, ...normalizeSpamRule(null) };
    case "users":
      return { kind, users: [] };
  }
}

/** `fresh` : phrase pas encore enregistrée (nom et délai suivent les choix). `scenes` : scènes pas encore enregistrées. */
export function mountPhrase(box: HTMLElement, start: Protocol, blocks0: PhraseBlock[], fresh: boolean, scenes0: Record<string, Scene>, ctx: PhraseContext): { refresh(): void; destroy(): void } {
  injectStyleOnce();
  const p = structuredClone(start);
  const blocks: PhraseBlock[] = structuredClone(blocks0);
  const pending: Record<string, Scene> = { ...scenes0 };
  let ownCooldown = !fresh;
  let rewards: PhraseReward[] | null | undefined;
  let stopCapture: (() => void) | null = null;
  let newFor: PhraseBlock | null = null;
  let dead = false;

  const names = (): PhraseNames => {
    const n = ctx.names();
    return { ...n, scenes: { ...n.scenes, ...pending } };
  };
  // Un nom proposé par le K-OS continue de suivre la phrase.
  let ownName = !fresh && p.name !== "" && p.name !== phraseName(p.trigger, blocks, names());
  const draft = (): PhraseDraft => {
    const used = new Set(blocks.flatMap((b) => (b.type === "scene" ? [b.scene] : [])));
    const name = (ownName && p.name.trim()) || phraseName(p.trigger, blocks, names());
    return { protocol: { ...p, name: name.slice(0, 40), recipe: structuredClone(blocks) as Block[], format: 2 }, scenes: Object.fromEntries(Object.entries(pending).filter(([id]) => used.has(id))) };
  };

  const body = h("div", "phr-body");
  const opts = h("details");
  opts.append(h("summary", "", "Plus d'options"));
  const optBody = h("div", "phr-opts");
  optBody.style.marginTop = "10px";
  opts.append(optBody);
  const note = h("span", "feedback");
  note.setAttribute("aria-live", "polite");
  const say = (kind: "ok" | "err" | "", text: string) => {
    note.className = `feedback ${kind}`.trim();
    note.textContent = text;
  };
  const newHost = h("div");

  /** Mène au champ qui manque. */
  function complain(m: { at: "when" | number; text: string }) {
    say("err", m.text);
    body.querySelector<HTMLElement>(`[data-at="${m.at}"] .phr-first`)?.focus();
  }

  const saveBtn = button("Enregistrer", () => void save(), "primary");
  async function save() {
    if (saveBtn.disabled) return;
    const d = draft();
    const m = missing(d.protocol.trigger, blocks, names());
    if (m) return complain(m);
    saveBtn.disabled = true;
    say("", "Enregistrement…");
    try {
      await ctx.save(d);
      if (!dead) ctx.close();
    } catch (e) {
      say("err", (e as Error).message || "Transmission refusée : rien n'est enregistré.");
    } finally {
      saveBtn.disabled = false;
    }
  }
  const foot = h("div", "btn-row");
  foot.append(
    saveBtn,
    button("Essayer", () => {
      // Le déclencheur n'est pas utile pour essayer.
      const m = missing({ kind: "command", command: "!essai", who: "all" }, blocks, names());
      if (m) return complain(m);
      const t = ctx.tryOut(draft());
      say(t.ok ? "ok" : "err", t.text);
    }, ""),
    button("Annuler", () => ctx.close(), ""),
    button("Recette détaillée", () => ctx.openRecipe(draft()), "btn-sm", "Ouvrir l'éditeur détaillé, avec tous les blocs"),
  );
  box.classList.add("phr");
  box.replaceChildren(body, opts, foot, note);

  // ---------- Champs ----------

  function select(key: string, label: string, options: [string, string][], value: string, onPick: (v: string) => void) {
    const s = h("select");
    s.dataset.k = key;
    s.setAttribute("aria-label", label);
    s.append(...options.map(([v, t]) => new Option(t, v)));
    s.value = value;
    s.addEventListener("change", () => {
      onPick(s.value);
      say("", "");
      render();
    });
    return s;
  }
  function input(key: string, label: string, value: string, onText: (v: string) => void, attrs: Partial<HTMLInputElement> = {}) {
    const i = h("input");
    i.dataset.k = key;
    i.setAttribute("aria-label", label);
    Object.assign(i, attrs);
    i.value = value;
    i.addEventListener("input", () => {
      onText(i.value);
      syncName();
    });
    return i;
  }
  function tick(key: string, label: string, value: boolean, onTick: (v: boolean) => void) {
    const l = h("label");
    const i = h("input");
    i.type = "checkbox";
    i.dataset.k = key;
    i.checked = value;
    i.addEventListener("change", () => {
      onTick(i.checked);
      syncName();
    });
    l.append(i, label);
    return l;
  }
  const labelled = (text: string, ...fields: HTMLElement[]) => {
    const l = h("label", "", text);
    l.append(...fields);
    return l;
  };
  const first = <T extends HTMLElement>(e: T) => (e.classList.add("phr-first"), e);

  let nameInput: HTMLInputElement | null = null;
  function syncName() {
    if (nameInput && !ownName) nameInput.placeholder = phraseName(p.trigger, blocks, names());
  }

  // ---------- Quand ----------

  /** Ce qui était rempli : revenir en arrière dans le menu ne l'efface pas. */
  const kept = new Map<Trigger["kind"], Trigger>();
  function whenLine() {
    const line = h("div", "phr-line");
    line.dataset.at = "when";
    const row = h("div", "phr-row");
    const t = p.trigger;
    row.append(
      h("b", "", "Quand"),
      select("when", "Ce qui déclenche", Object.entries(WHEN), t.kind, (v) => {
        endCapture();
        kept.set(t.kind, t);
        p.trigger = kept.get(v as Trigger["kind"]) ?? newTrigger(v as Trigger["kind"]);
        // Une emote spammée sans délai se relancerait sans arrêt.
        if (!ownCooldown || (v === "emote-spam" && !p.cooldown)) p.cooldown = defaultCooldown(p.trigger.kind);
      }),
    );
    line.append(row);
    if (t.kind === "command") row.append(first(input("cmd", "Commande", t.command === "!" ? "" : t.command, (v) => (t.command = v.trim().split(/\s+/)[0] ?? ""), { placeholder: "!danse", maxLength: 40 })));
    else if (t.kind === "users") row.append(first(input("users", "Pseudos, séparés par des virgules", t.users.join(", "), (v) => (t.users = v.split(",").map((u) => u.trim().toLowerCase().replace(/^@/, "")).filter(Boolean)), { placeholder: "ximieart, autre_pseudo" })));
    else if (t.kind === "emote-spam") row.append(first(input("emote", "Emote", t.emote, (v) => (t.emote = v.trim()), { placeholder: "n'importe laquelle", maxLength: 40 })));
    else if (t.kind === "event") {
      const r = normalizeEventRule(t);
      Object.assign(t, r);
      row.append(tick("sub", "Abonnement", r.sub, (v) => (t.sub = v)), tick("gift", "Abonnement offert", r.gift, (v) => (t.gift = v)), tick("raid", "Raid", r.raid, (v) => (t.raid = v)));
      first(row.querySelector<HTMLInputElement>('[data-k="sub"]')!);
    } else rewardFields(line, row, t);
    return line;
  }

  function rewardFields(line: HTMLElement, row: HTMLElement, t: Extract<Trigger, { kind: "reward" }>) {
    const linked = t.rewardId ? t.label || "récompense liée" : "";
    if (rewards === undefined) loadRewards();
    if (rewards?.length) {
      const known = rewards.some((r) => r.id === t.rewardId);
      const options: [string, string][] = [["", "— choisir —"], ...(t.rewardId && !known ? [[t.rewardId, linked] as [string, string]] : []), ...rewards.map((r): [string, string] => [r.id, r.title])];
      row.append(
        first(
          select("reward", "Récompense", options, t.rewardId, (v) => {
            t.rewardId = v;
            t.label = rewards?.find((r) => r.id === v)?.title ?? (v ? t.label : "");
          }),
        ),
      );
      if (rewards.find((r) => r.id === t.rewardId)?.unseen)
        line.append(h("div", "phr-warn", "⚠ Cette récompense n'a pas de texte et saute la file de demandes : Twitch ne prévient pas le K-OS. Change l'un des deux réglages sur Twitch."));
    } else {
      row.append(
        h("span", "hint", rewards === undefined ? "Lecture de tes récompenses…" : linked ? `Liée à « ${linked} » ✓` : "Pas encore liée."),
        first(
          button("La reconnaître", () => {
            endCapture();
            stopCapture = ctx.capture((id, title) => {
              stopCapture = null;
              t.rewardId = id;
              t.label = title || t.label || "Récompense";
              say("ok", `Récompense ${title ? `« ${title} » ` : ""}reconnue. Pense à enregistrer.`);
              render();
            });
            if (!stopCapture) return say("err", "Connecte d'abord ta chaîne Twitch (onglet Réglages).");
            render();
          }),
        ),
      );
      if (rewards === null && !stopCapture) line.append(h("span", "hint", "Connecte Twitch dans Mon compte pour choisir dans la liste de tes récompenses."));
    }
    if (stopCapture) {
      const c = h("div", "capture", "En attente : utilise la récompense maintenant sur ta chaîne, le K-OS la reconnaîtra. ");
      c.append(button("Annuler", () => (endCapture(), render())));
      line.append(c);
    }
  }
  function endCapture() {
    stopCapture?.();
    stopCapture = null;
  }
  let loading = false;
  function loadRewards() {
    if (loading) return;
    loading = true;
    ctx
      .rewards()
      .catch(() => null)
      .then((r) => {
        rewards = r;
        loading = false;
        refresh();
      });
  }

  // ---------- Alors ----------

  function thenLine(b: PhraseBlock, i: number) {
    const line = h("div", "phr-line");
    line.dataset.at = String(i);
    const row = h("div", "phr-row");
    const n = names();
    const kind = kindOf(b, n.scenes);
    row.append(
      h("b", "", i ? "et aussi" : "alors"),
      select(`then${i}`, "Ce qui se passe", Object.entries(PHRASE_KINDS), kind, (v) => {
        if (newFor === b) newFor = null;
        blocks[i] = newAction(v as PhraseKind);
      }),
    );
    line.append(row);
    if (b.type === "element-react") moveFields(line, row, b, i, n);
    else if (b.type === "sound") soundFields(row, b, i, n);
    else if (b.type === "emote-rain") row.append(first(input(`emote${i}`, "Emote qui tombe", b.emote, (v) => (b.emote = v.trim()), { placeholder: "celle du message", maxLength: 64 })));
    else if (kind === "read") readFields(row, b, i, n);
    else if (b.type === "scene") {
      const all = Object.values(n.scenes).filter((s) => !s.loop || s.id === b.scene).sort((x, y) => x.name.localeCompare(y.name));
      row.append(first(select(`scene${i}`, "Scène", [["", all.length ? "— choisir —" : "— aucune scène : crée-en une dans À l'écran —"], ...lost(b.scene, all, "scène supprimée"), ...all.map((s): [string, string] => [s.id, s.name])], b.scene, (v) => (b.scene = v))));
      if (ctx.names().scenes[b.scene]) row.append(button("Ouvrir le studio", () => ctx.openScene(b.scene)));
    }
    if (blocks.length > 1)
      row.append(
        button("✕", () => {
          if (newFor === b) newFor = null;
          blocks.splice(i, 1);
          render();
        }, "btn-sm danger push", "Enlever cette action"),
      );
    return line;
  }
  /** Option gardée pour une valeur qui n'existe plus : la changer reste un choix. */
  const lost = (id: string, all: { id: string }[], text: string): [string, string][] => (id && !all.some((x) => x.id === id) ? [[id, `(${text})`]] : []);

  function moveFields(line: HTMLElement, row: HTMLElement, b: Extract<PhraseBlock, { type: "element-react" }>, i: number, n: PhraseNames) {
    const all = Object.values(n.elements).sort((x, y) => x.name.localeCompare(y.name));
    const pick = (id: string) => {
      b.element = id;
      const e = ctx.names().elements[id];
      if (!e || !moves(e).some(([s]) => s === b.state)) b.state = e ? moveStateId("saute") : "";
    };
    row.append(
      first(select(`el${i}`, "Élément", [["", all.length ? "— quel élément ? —" : "— aucun élément —"], ...lost(b.element, all, "élément supprimé"), ...all.map((e): [string, string] => [e.id, e.name])], b.element, pick)),
      button("+ Nouveau", () => {
        newFor = newFor === b ? null : b;
        if (newFor)
          mountNewElement(newHost, ctx.newElement, (id) => {
            newFor = null;
            if (id) pick(id);
            render();
          });
        render();
      }, "btn-sm", "Créer un élément avec une image"),
    );
    if (newFor === b) line.append(newHost);
    const e = n.elements[b.element];
    if (!e) return;
    const list = moves(e);
    const s = select(`mv${i}`, "Mouvement", [["", "— quel mouvement ? —"], ...lost(b.state, list.map(([id]) => ({ id })), "mouvement supprimé"), ...list], b.state, (v) => (b.state = v));
    row.insertBefore(s, row.lastElementChild);
    if (!b.state || !list.some(([id]) => id === b.state)) return;
    const own = e.states.find((x) => x.id === b.state);
    const tools = h("div", "phr-row");
    const act = (fn: (el: string, st: string) => Promise<void>) => () => void fn(b.element, b.state).catch((err) => say("err", (err as Error).message || "Transmission refusée."));
    tools.append(button("Personnaliser", act(ctx.customize), "btn-sm", "Modifier ce mouvement dans le studio"));
    if (own && !own.move && b.state.startsWith("mv-")) tools.append(button("Revenir au mouvement de base", act(ctx.resetMove)));
    const used = ctx.usage(b.element, b.state);
    if (used) tools.append(h("span", "hint", `utilisé par ${used} réaction${used > 1 ? "s" : ""}`));
    line.append(tools);
  }
  /** Les mouvements de l'élément, puis les mouvements tout prêts pas encore ajoutés. */
  function moves(e: LivingElement): [string, string][] {
    const own = e.states.filter((s) => s.kind === "reaction").map((s): [string, string] => [s.id, s.name]);
    const base = (Object.keys(MOVES) as MoveId[]).filter((m) => !e.states.some((s) => s.id === moveStateId(m))).map((m): [string, string] => [moveStateId(m), MOVES[m]]);
    return [...own, ...base];
  }

  function soundFields(row: HTMLElement, b: Extract<PhraseBlock, { type: "sound" }>, i: number, n: PhraseNames) {
    const set = (s: { id: string; name: string }) => Object.assign(b, { sound: s.id, name: s.name });
    const file = h("input");
    file.type = "file";
    file.accept = "audio/*,.ogg,.mp3,.wav";
    file.hidden = true;
    file.addEventListener("change", () => {
      const f = file.files?.[0];
      if (!f) return;
      ctx
        .importSound(f)
        .then((s) => (set(s), say("ok", `Son « ${s.name} » importé ✓`), render()))
        .catch((e) => say("err", (e as Error).message));
    });
    row.append(
      first(select(`sound${i}`, "Son", [["", n.sounds.length ? "— choisir —" : "— aucun son —"], ...lost(b.sound, n.sounds, `${b.name || "son"}, absent de ce PC`), ...n.sounds.map((s): [string, string] => [s.id, s.name])], b.sound, (v) => set({ id: v, name: names().sounds.find((s) => s.id === v)?.name ?? b.name }))),
      button("Importer…", () => file.click()),
      file,
    );
  }

  function readFields(row: HTMLElement, b: PhraseBlock, i: number, n: PhraseNames) {
    const cur = b.type === "scene" ? readSceneOf(n.scenes[b.scene])! : { avatar: "", voice: b.type === "speak" ? b.voice : DEFAULT_VOICE };
    const change = (avatar: string, voice: string) => {
      const r = readAction(b, avatar, voice, { scenes: names().scenes, newId: ctx.newSceneId(), shared: b.type === "scene" && (ctx.sceneShared(b.scene) || blocks.filter((x) => x.type === "scene" && x.scene === b.scene).length > 1) });
      blocks[i] = r.block;
      if (r.scene) pending[r.scene.id] = r.scene;
    };
    const voices = [...ctx.voices()].sort((x, y) => Number(/^fr/i.test(y.lang)) - Number(/^fr/i.test(x.lang))).map((v) => v.name);
    const list = [...new Set([cur.voice, ...voices])].filter(Boolean);
    row.append(
      first(select(`who${i}`, "Qui lit", [["", "par une voix seule"], ...Object.entries(AVATARS).map(([id, a]): [string, string] => [id, `par ${a.label}`])], cur.avatar, (v) => change(v, cur.voice))),
      select(`voice${i}`, "Voix", list.map((v): [string, string] => [v, v.replace(/^Microsoft /, "")]), cur.voice, (v) => change(cur.avatar, v)),
    );
  }

  // ---------- Plus d'options ----------

  function optionFields() {
    const out: HTMLElement[] = [];
    const t = p.trigger;
    nameInput = input("name", "Nom", ownName ? p.name : "", (v) => {
      p.name = v;
      ownName = v.trim() !== "";
    }, { maxLength: 40 });
    nameInput.style.width = "min(100%, 320px)";
    const row = (...e: HTMLElement[]) => {
      const r = h("div", "phr-row");
      r.append(...e);
      out.push(r);
    };
    row(labelled("Nom", nameInput));
    const number = (key: string, label: string, value: number, min: number, max: number, on: (v: number) => void) => {
      const i = input(key, label, String(value), (v) => on(clampNum(v, min, max, value)), { type: "number", min: String(min), max: String(max) });
      return labelled(label, i);
    };
    if (t.kind === "command") row(labelled("Qui peut l'utiliser", select("who", "Qui peut l'utiliser", WHO, t.who, (v) => (t.who = v as Who))));
    if (t.kind === "emote-spam") row(number("people", "Personnes différentes", t.people, 2, 50, (v) => (t.people = v)), number("seconds", "en combien de secondes", t.seconds, 3, 60, (v) => (t.seconds = v)));
    row(
      number("cooldown", "Délai entre deux (s)", p.cooldown, 0, 3600, (v) => {
        p.cooldown = v;
        ownCooldown = true;
      }),
      number("max", "Longueur max. du message lu", p.maxChars, 10, 500, (v) => (p.maxChars = v)),
    );
    return out;
  }

  // ---------- Dessin ----------

  function render() {
    if (dead) return;
    late = false;
    const a = document.activeElement as HTMLInputElement | null;
    const key = a && box.contains(a) ? a.dataset.k : undefined;
    const sel = key && a && (a.type === "text" || a.type === "") ? [a.selectionStart, a.selectionEnd] : null;
    const add = button("Ajouter une action", () => {
      blocks.push(newAction("sound"));
      render();
    });
    body.replaceChildren(whenLine(), ...blocks.map(thenLine), ...(blocks.length < MAX_ACTIONS ? [add] : []));
    optBody.replaceChildren(...optionFields());
    syncName();
    if (!key) return;
    const back = box.querySelector<HTMLInputElement>(`[data-k="${key}"]`);
    back?.focus({ preventScroll: true });
    if (sel && back) back.setSelectionRange(sel[0], sel[1]);
  }

  /** Les données ont changé ailleurs. Un champ ou un menu en cours n'est pas coupé. */
  let late = false;
  function refresh() {
    if (dead) return;
    const a = document.activeElement;
    if (newHost.contains(a) || (box.contains(a) && (a instanceof HTMLSelectElement || a instanceof HTMLInputElement))) return void (late = true);
    render();
  }
  const onOut = () => late && setTimeout(() => late && refresh(), 300);
  box.addEventListener("focusout", onOut);

  render();
  body.querySelector<HTMLElement>(".phr-first")?.focus({ preventScroll: true });
  return {
    refresh,
    destroy() {
      dead = true;
      endCapture();
      box.removeEventListener("focusout", onOut);
      box.replaceChildren();
    },
  };
}

/** Texte d'une ligne de la liste. */
export const phraseLine = (t: Trigger, blocks: PhraseBlock[] | null, n: PhraseNames, size: number) =>
  `${whenText(t)} → ${blocks ? thenText(blocks, n) : `recette détaillée (${size} bloc${size > 1 ? "s" : ""})`}`;
