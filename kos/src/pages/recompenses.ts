import "../theme.css";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import { current, missingTwitchScopes, onTwitchChange } from "../twitch/auth";
import { createReward, deleteReward, listRewards, pendingCopies, setPendingCopy, updateReward, type ApiReward } from "../twitch/rewards";
import { EMPTY_FORM, fromApi, splitRewards, toBody, validate, type RewardForm } from "../twitch/rewardsModel";

// Récompenses : liste, création, modification des récompenses de points de chaîne
// de la chaîne connectée dans Mon compte. Rien n'est stocké dans Firebase.

const member = await requireMember();
if (!member.actorId) {
  blockPage("Compte non relié", "Ton compte n'est lié à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const inp = (id: string) => $<HTMLInputElement>(id);

let all: ApiReward[] = [];
let manageable = new Set<string>();
let editing: { id: string; paused: boolean } | null = null;
let busy = false;

function say(id: string, kind: "ok" | "err" | "", text: string) {
  const el = $(id);
  el.className = `feedback ${kind}`.trim();
  el.textContent = text;
  if (kind === "ok")
    setTimeout(() => {
      if (el.textContent === text) el.textContent = "";
    }, 4000);
}

/** Lance une action Twitch, une seule à la fois, puis recharge la liste. */
async function act(fbId: string, p: () => Promise<unknown>, ok: string): Promise<boolean> {
  if (busy) return false;
  busy = true;
  document.body.style.cursor = "progress";
  try {
    await p();
    say(fbId, "ok", ok);
    return true;
  } catch (e) {
    say(fbId, "err", (e as Error).message);
    return false;
  } finally {
    busy = false;
    document.body.style.cursor = "";
    void load();
  }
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
function armed(text: string, ask: string, fn: () => void) {
  const b = button(text, "btn-sm danger", () => {
    if (b.dataset.armed) return fn();
    b.dataset.armed = "1";
    b.textContent = ask;
    setTimeout(() => {
      delete b.dataset.armed;
      b.textContent = text;
    }, 4000);
  });
  return b;
}

const dur = (s: number) => (s % 60 === 0 ? `${s / 60} min` : `${s} s`);
function metaOf(r: ApiReward): string {
  const parts: string[] = [];
  if (r.is_user_input_required) parts.push("texte demandé");
  if (r.global_cooldown_setting.is_enabled) parts.push(`délai ${dur(r.global_cooldown_setting.global_cooldown_seconds)}`);
  if (r.max_per_stream_setting.is_enabled) parts.push(`${r.max_per_stream_setting.max_per_stream} par live`);
  if (r.max_per_user_per_stream_setting.is_enabled) parts.push(`${r.max_per_user_per_stream_setting.max_per_user_per_stream} par viewer`);
  if (r.should_redemptions_skip_request_queue) parts.push("validée tout de suite");
  if (r.is_paused) parts.push("⏸ en pause");
  if (!r.is_enabled) parts.push("désactivée");
  return parts.join(" · ") || "aucun réglage particulier";
}

function card(r: { title: string; cost: number; color: string }, off = false) {
  const c = node("div", `card${off ? " off" : ""}`);
  c.style.setProperty("--c", r.color);
  const top = node("div", "top");
  top.append(node("span", "t", r.title), node("span", "cost", `${r.cost.toLocaleString("fr-FR")} pts`));
  c.append(top);
  return c;
}

// ---------- Affichage ----------

function renderMine(list: ApiReward[]) {
  const box = $("mine");
  box.replaceChildren();
  for (const r of list) {
    const c = card({ title: r.title, cost: r.cost, color: r.background_color }, !r.is_enabled);
    c.append(node("div", "meta", metaOf(r)));
    const row = node("div", "btn-row");
    const on = button(r.is_enabled ? "● Activée" : "○ Désactivée", `btn-sm${r.is_enabled ? " on" : ""}`, () =>
      act("fb", () => updateReward(r.id, { is_enabled: !r.is_enabled }), r.is_enabled ? `« ${r.title} » désactivée.` : `« ${r.title} » activée ✓`),
    );
    on.setAttribute("aria-pressed", String(r.is_enabled));
    const pause = button(r.is_paused ? "▶ Relancer" : "⏸ Pause", "btn-sm", () =>
      act("fb", () => updateReward(r.id, { is_paused: !r.is_paused }), r.is_paused ? `« ${r.title} » relancée ✓` : `« ${r.title} » en pause.`),
    );
    row.append(
      on,
      pause,
      button("Modifier", "btn-sm", () => startEdit(r)),
      armed("Supprimer", "Sûr ? Les demandes en attente seront validées sans remboursement", () => act("fb", () => deleteReward(r.id), `« ${r.title} » supprimée.`)),
    );
    c.append(row);
    box.append(c);
  }
  $("n-mine").textContent = list.length ? String(list.length) : "";
  $("mine-empty").hidden = list.length > 0;
}

function renderOthers(list: ApiReward[]) {
  const box = $("others");
  box.replaceChildren();
  const pending = pendingCopies();
  for (const r of list) {
    const c = card({ title: r.title, cost: r.cost, color: r.background_color }, !r.is_enabled);
    c.append(node("div", "meta", metaOf(r)));
    const row = node("div", "btn-row");
    if (pending[r.id]) row.append(node("span", "hint", "Copie en attente ↑"));
    else
      row.append(
        button("Recréer dans K-OS", "btn-sm", () => {
          setPendingCopy(r.id, fromApi(r));
          render();
          say("fb", "ok", `Réglages de « ${r.title} » gardés. Suis les 2 étapes dans « Copies en attente ».`);
        }),
      );
    c.append(row);
    box.append(c);
  }
  $("n-others").textContent = list.length ? String(list.length) : "";
  $("others-empty").hidden = list.length > 0;
}

function renderPending() {
  const box = $("pending");
  box.replaceChildren();
  const pending = Object.entries(pendingCopies());
  const login = current()?.login ?? "";
  for (const [oldId, f] of pending) {
    const c = card({ title: f.title, cost: f.cost, color: f.color });
    const stillThere = all.some((r) => r.id === oldId);
    const steps = node("ol", "steps");
    const s1 = node("li");
    if (stillThere) {
      const a = node("a", "", "supprime l'ancienne sur Twitch");
      a.href = `https://dashboard.twitch.tv/u/${encodeURIComponent(login)}/viewer-rewards/channel-points/rewards`;
      a.target = "_blank";
      a.rel = "noopener";
      s1.append("Ouvre ton tableau de bord et ", a, " (son titre doit être libre).");
    } else s1.textContent = "L'ancienne est bien supprimée ✓";
    steps.append(s1, node("li", "", "Clique sur « Créer la copie »."));
    c.append(steps);
    const row = node("div", "btn-row");
    row.append(
      button("Créer la copie", "primary btn-sm", async () => {
        const done = await act("fb", () => createReward(toBody({ ...f, paused: false }, "create")), `« ${f.title} » recréée dans K-OS ✓ Pense à refaire « Lier » dans Directives ou Protocoles.`);
        if (done) {
          setPendingCopy(oldId, null);
          render();
        }
      }),
      button("Annuler", "btn-sm", () => {
        setPendingCopy(oldId, null);
        render();
      }),
    );
    c.append(row);
    box.append(c);
  }
  $("pending-panel").hidden = pending.length === 0;
}

function render() {
  const { mine, others } = splitRewards(all, manageable);
  renderMine(mine);
  renderPending();
  renderOthers(others);
  $("total").textContent = `${all.length} / 50 récompenses sur la chaîne`;
}

// ---------- Formulaire ----------

function fillForm(f: RewardForm) {
  inp("f-title").value = f.title;
  inp("f-color").value = f.color;
  inp("f-cost").value = String(f.cost);
  inp("f-input").checked = f.input;
  $<HTMLTextAreaElement>("f-prompt").value = f.prompt;
  inp("f-cd-on").checked = f.cooldownOn;
  inp("f-cd").value = String(f.cooldown);
  inp("f-ms-on").checked = f.maxStreamOn;
  inp("f-ms").value = String(f.maxStream);
  inp("f-mu-on").checked = f.maxUserOn;
  inp("f-mu").value = String(f.maxUser);
  inp("f-enabled").checked = f.enabled;
  inp("f-skip").checked = f.skipQueue;
  syncForm();
}

function readForm(): RewardForm {
  const num = (id: string) => (inp(id).value.trim() === "" ? NaN : Number(inp(id).value));
  return {
    title: inp("f-title").value,
    color: inp("f-color").value,
    cost: num("f-cost"),
    input: inp("f-input").checked,
    prompt: $<HTMLTextAreaElement>("f-prompt").value,
    cooldownOn: inp("f-cd-on").checked,
    cooldown: num("f-cd"),
    maxStreamOn: inp("f-ms-on").checked,
    maxStream: num("f-ms"),
    maxUserOn: inp("f-mu-on").checked,
    maxUser: num("f-mu"),
    enabled: inp("f-enabled").checked,
    paused: editing?.paused ?? false,
    skipQueue: inp("f-skip").checked,
  };
}

function syncForm() {
  $("f-prompt-box").hidden = !inp("f-input").checked;
  inp("f-cd").disabled = !inp("f-cd-on").checked;
  inp("f-ms").disabled = !inp("f-ms-on").checked;
  inp("f-mu").disabled = !inp("f-mu-on").checked;
  $("form-title").textContent = editing ? "Modifier la récompense" : "Nouvelle récompense";
  $("f-save").textContent = editing ? "Enregistrer" : "Créer";
  $("f-cancel").hidden = !editing;
}
for (const id of ["f-input", "f-cd-on", "f-ms-on", "f-mu-on"]) inp(id).addEventListener("change", syncForm);

function startEdit(r: ApiReward) {
  editing = { id: r.id, paused: r.is_paused };
  fillForm(fromApi(r));
  say("f-fb", "", "");
  inp("f-title").focus();
}
function stopEdit() {
  editing = null;
  fillForm(EMPTY_FORM);
}
$("f-cancel").addEventListener("click", stopEdit);

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = readForm();
  const problem = validate(f);
  if (problem) return say("f-fb", "err", problem);
  const id = editing?.id;
  const done = await act("f-fb", () => (id ? updateReward(id, toBody(f, "update")) : createReward(toBody(f, "create"))), id ? `« ${f.title.trim()} » enregistrée ✓` : `« ${f.title.trim()} » créée ✓`);
  if (done) stopEdit();
});

// ---------- Chargement ----------

function gate(text: string | null) {
  $("gate").hidden = text === null;
  $("main").hidden = text !== null;
  if (text !== null) {
    const p = $("gate-text");
    const a = node("a", "", "Mon compte");
    a.href = appUrl("compte.html");
    p.replaceChildren(text, " Va dans ", a, ".");
  }
}

let loading = 0;
async function load() {
  const s = current();
  if (!s) return gate("Twitch n'est pas connecté sur cet appareil.");
  if (missingTwitchScopes(s).length) return gate("K-OS a besoin de nouveaux droits Twitch : reconnecte Twitch.");
  gate(null);
  const ticket = ++loading;
  try {
    const r = await listRewards();
    if (ticket !== loading) return;
    all = r.all;
    manageable = r.manageable;
    render();
  } catch (e) {
    if (ticket === loading) say("fb", "err", (e as Error).message);
  }
}

$("reload").addEventListener("click", () => void load());
onTwitchChange(() => void load());
fillForm(EMPTY_FORM);
void load();
