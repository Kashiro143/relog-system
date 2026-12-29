import "../theme.css";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import { noterManuel, watchCoupe } from "../app/coupeLive";
import { quandJePilote } from "../app/moteurLive";
import { watchActors } from "../registry";
import { connectChat, type ChatConnection } from "../twitch/chat";
import { current as twitchSession } from "../twitch/auth";
import { onEventSubStatus, onRedemption, type EventSubStatus } from "../twitch/eventsub";
import { resolveRedemption } from "../twitch/rewards";
import { serverNow } from "../relog/serverTime";
import {
  addMinutes,
  addProposal,
  addRule,
  cancelDefi,
  dropProposal,
  dropRule,
  endDefi,
  refusePublicly,
  saveSettings,
  startDefi,
  watchInbox,
  watchLive,
  watchRules,
  watchSettings,
  watchStats,
} from "../directives/data";
import { DEFAULT_SETTINGS, LIMITS, activeRules, clean, clock, detectProposal, proposalFromRedemption, type Kind, type Live, type Proposal, type Rule, type Settings } from "../directives/model";

// Directives : cette page lit le chat, range les propositions et les montre au
// membre, qui accepte, modifie ou refuse. Elle termine aussi les défis à la fin du chrono.

const member = await requireMember();
if (!member.actorId) {
  blockPage("Compte non relié", "Ton compte n'est lié à aucun membre Re:log.");
  throw new Error("no actor");
}
const actor: string = member.actorId;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const minutesOf = (v: string) => Math.min(LIMITS.minutes, Math.max(0, Math.round(Number(v) || 0)));
const newId = () => crypto.randomUUID();

let settings: Settings = DEFAULT_SETTINGS;
let settingsReady = false;
let live: Live | null = null;
let rules: Record<string, Rule> = {};
let inbox: Record<string, Proposal> = {};
/** Cette page a la main : elle lit le chat, reçoit les achats et conclut les défis. */
let pilote = false;
/** Tout couper : les nouvelles propositions payées sont remboursées, les autres ignorées. */
let coupe = false;

function say(kind: "ok" | "err" | "", text: string) {
  const el = $("fb");
  el.className = `feedback ${kind}`.trim();
  el.textContent = text;
}
/** Attend une écriture et affiche le résultat. Rend true si elle est passée. */
const run = (p: Promise<unknown>, ok = "") =>
  p.then(
    () => (say(ok ? "ok" : "", ok), true),
    (e) => (say("err", `Refusé : ${(e as Error).message}`), false),
  );

function node(tag: string, cls = "", text = "") {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
}
function button(text: string, cls: string, fn: () => void) {
  const b = node("button", cls, text) as HTMLButtonElement;
  b.type = "button";
  b.onclick = fn;
  return b;
}
/** Premier clic : demande confirmation. Second clic : agit. */
function armed(text: string, ask: string, fn: () => void) {
  const b = button(text, "btn-sm", () => {
    if (b.dataset.armed) return fn();
    b.dataset.armed = "1";
    b.textContent = ask;
    setTimeout(() => {
      delete b.dataset.armed;
      b.textContent = text;
    }, 3000);
  });
  return b;
}

$<HTMLAnchorElement>("disp").href = appUrl("disposition.html");

// ---------- Accepter ----------

interface Form {
  kind: Kind;
  text: string;
  minutes: number;
  reward: string;
  fail: string;
  onZero: "won" | "lost";
  by?: string;
}
async function accept(id: string, f: Form): Promise<boolean> {
  const text = clean(f.text, LIMITS.text);
  if (!text) {
    say("err", "Écris un texte.");
    return false;
  }
  if (f.kind === "defi")
    return run(
      startDefi(actor, id, { text, by: f.by, minutes: f.minutes, reward: clean(f.reward, LIMITS.extra), fail: clean(f.fail, LIMITS.extra), onZero: f.onZero }),
      "Défi lancé.",
    );
  if (activeRules(rules, serverNow()).length >= LIMITS.rules) {
    say("err", `${LIMITS.rules} règles au plus : retires-en une.`);
    return false;
  }
  return run(addRule(actor, id, { text, by: f.by, minutes: f.minutes }), "Règle affichée.");
}

// ---------- Propositions ----------

const cards = new Map<string, HTMLElement>();
let uid = 0;
function field(label: string, el: HTMLInputElement | HTMLSelectElement) {
  const d = node("div", "field");
  const l = node("label", "", label) as HTMLLabelElement;
  el.id = `f${++uid}`;
  l.htmlFor = el.id;
  d.append(l, el);
  return d;
}
function textInput(value: string, max: number) {
  const i = document.createElement("input");
  i.maxLength = max;
  i.value = value;
  return i;
}

function makeCard(id: string, p: Proposal) {
  const card = node("div", `card ${p.kind}`);
  const top = node("div", "top");
  const label = node("span", "", p.kind === "defi" ? "DÉFI" : "RÈGLE");
  top.append(label, node("b", "", p.by), node("span", "", p.mod ? "commande" : "points de chaîne"));
  if (p.minutes) top.append(node("span", "", `${p.minutes} min demandées`));

  const edit = node("div", "edit");
  edit.hidden = true;
  const text = textInput(p.text, LIMITS.text);
  const minutes = textInput("", 4);
  minutes.type = "number";
  minutes.min = "0";
  minutes.max = String(LIMITS.minutes);
  // Une seule récompense peut tout proposer : le membre choisit ici défi ou règle.
  const kind = document.createElement("select");
  kind.innerHTML = `<option value="defi">Défi</option><option value="regle">Règle</option>`;
  kind.value = p.kind;
  const defaultMinutes = () => String(p.minutes ?? (kind.value === "defi" ? settings.minutes : 0));
  const reward = textInput("", LIMITS.extra);
  const fail = textInput("", LIMITS.extra);
  const zero = document.createElement("select");
  zero.innerHTML = `<option value="lost">Échoué</option><option value="won">Réussi (ex. survivre)</option>`;
  const two = node("div", "two");
  const zeroField = field("Chrono à zéro", zero);
  two.append(field("Type", kind), field("Minutes (0 = sans limite)", minutes), zeroField);
  const extra = node("div", "edit");
  extra.style.margin = "0";
  extra.append(field("Récompense (facultatif)", reward), field("En cas d'échec (facultatif)", fail));
  edit.append(field("Texte", text), two, extra);
  const syncKind = () => {
    const defi = kind.value === "defi";
    card.className = `card ${kind.value}`;
    label.textContent = defi ? "DÉFI" : "RÈGLE";
    zeroField.hidden = extra.hidden = !defi;
    ok.dataset.accept = kind.value;
    if (!p.minutes) minutes.value = defaultMinutes();
    refreshAccept();
  };
  kind.addEventListener("change", syncKind);

  const row = node("div", "btn-row");
  const ok = button("Accepter", "primary btn-sm", async () => {
    ok.disabled = true;
    const done = await accept(id, {
      kind: kind.value as Kind,
      text: text.value,
      minutes: minutesOf(minutes.value || defaultMinutes()),
      reward: reward.value,
      fail: fail.value,
      onZero: zero.value as "won" | "lost",
      by: p.by,
    });
    // Demande validée dans la file Twitch (sans bruit si la récompense n'est pas de K-OS).
    if (done && p.reward) resolveRedemption(p.reward, id, "FULFILLED").catch(() => {});
    ok.disabled = false;
    refreshAccept();
  });
  ok.dataset.accept = p.kind;
  zeroField.hidden = extra.hidden = p.kind !== "defi";
  row.append(
    ok,
    button("Modifier", "btn-sm", () => {
      edit.hidden = !edit.hidden;
      if (!minutes.value) minutes.value = defaultMinutes();
    }),
    button("Refuser", "btn-sm", () => refuse(id, p, dropProposal(actor, id), "Refusé.")),
    armed("Refuser à l'écran", "Afficher le refus ?", () => refuse(id, p, refusePublicly(actor, id, { ...p, kind: kind.value as Kind }), "Refus affiché sur l'overlay.")),
  );
  card.append(top, node("div", "txt", p.text), edit, row);
  return card;
}

/** Refuse, et rembourse les points quand la proposition vient d'une demande EventSub. */
async function refuse(id: string, p: Proposal, write: Promise<unknown>, okText: string) {
  if (!(await run(write))) return;
  if (p.mod) return say("ok", okText);
  if (!p.reward) return say("ok", `${okText} Pense à rembourser dans la file de récompenses Twitch.`);
  try {
    await resolveRedemption(p.reward, id, "CANCELED");
    say("ok", `${okText} Points remboursés ✓`);
  } catch (e) {
    say("err", `${okText} ${(e as Error).message}`);
  }
}

/** Un seul défi à la fois : « Accepter » attend la fin du défi en cours. */
function refreshAccept() {
  const busy = live?.state === "live";
  document.querySelectorAll<HTMLButtonElement>("[data-accept]").forEach((b) => {
    const blocked = busy && b.dataset.accept === "defi";
    b.disabled = blocked;
    b.title = blocked ? "Termine d'abord le défi en cours, ou change le type en règle" : "";
  });
}

// Les fiches déjà affichées sont gardées : on ne perd pas une modification en cours.
watchInbox(actor, (i) => {
  inbox = i;
  for (const [id, el] of cards)
    if (!i[id]) {
      el.remove();
      cards.delete(id);
    }
  const list = Object.entries(i).sort((a, b) => a[1].at - b[1].at);
  for (const [id, p] of list)
    if (!cards.has(id)) {
      const c = makeCard(id, p);
      cards.set(id, c);
      $("inbox").appendChild(c);
    }
  $("empty").hidden = list.length > 0;
  $("count").textContent = list.length ? `(${list.length})` : "";
  refreshAccept();
});

// ---------- Défi en cours ----------

let nowKey = "";
function renderNow() {
  const box = $("now");
  const l = live?.state === "live" ? live : null;
  const key = JSON.stringify(live);
  if (key !== nowKey) {
    nowKey = key;
    box.textContent = "";
    if (!l) {
      box.append(node("p", "hint", live ? `Dernier défi : ${live.state === "won" ? "réussi" : "échoué"} (« ${live.text} »).` : "Aucun défi en cours."));
      return;
    }
    if (l.endsAt) box.append(node("div", "clk"));
    box.append(node("div", "txt", l.text));
    const meta = [
      `Directive ${l.n}`,
      l.by && `proposée par ${l.by}`,
      l.reward && `récompense : ${l.reward}`,
      l.fail && `échec : ${l.fail}`,
      l.endsAt && `à zéro : ${l.onZero === "won" ? "réussi" : "échoué"}`,
    ];
    box.append(node("div", "meta", meta.filter(Boolean).join(" · ")));
    const row = node("div", "btn-row");
    row.append(
      button("✓ Réussi", "primary btn-sm", () => run(endDefi(actor, l.id, "won"))),
      button("✗ Échoué", "btn-sm", () => run(endDefi(actor, l.id, "lost"))),
    );
    if (l.endsAt) row.append(button("+5 min", "btn-sm", () => live?.endsAt && run(addMinutes(actor, live.endsAt, 5))));
    row.append(armed("Annuler", "Annuler pour de bon ?", () => run(cancelDefi(actor, l.n), "Défi annulé, il ne compte pas.")));
    box.append(row);
  }
  const clk = box.querySelector(".clk");
  if (clk && l?.endsAt) clk.textContent = clock(l.endsAt - serverNow());
}
watchLive(actor, (l) => {
  live = l;
  renderNow();
  refreshAccept();
});

// ---------- Règles ----------

let rulesKey = "";
function renderRules() {
  const now = serverNow();
  const list = activeRules(rules, now);
  const key = JSON.stringify(list);
  const box = $("rules");
  if (key !== rulesKey) {
    rulesKey = key;
    box.textContent = "";
    if (!list.length) box.append(node("p", "hint", "Aucune règle affichée."));
    for (const [id, r] of list) {
      const row = node("div", "row");
      const s = node("span", "", r.text);
      if (r.by) s.append(node("small", "", `proposée par ${r.by}`));
      row.append(s);
      if (r.endsAt) {
        const t = node("em");
        t.dataset.rule = id;
        row.append(t);
      }
      row.append(button("Retirer", "btn-sm", () => run(dropRule(actor, id))));
      box.append(row);
    }
  }
  box.querySelectorAll<HTMLElement>("[data-rule]").forEach((t) => (t.textContent = clock((rules[t.dataset.rule!]?.endsAt ?? now) - now)));
}
watchRules(actor, (r) => {
  rules = r;
  renderRules();
});

// Fin du chrono : on conclut le défi et on efface les règles terminées.
setInterval(() => {
  const now = serverNow();
  if (pilote && live?.state === "live" && live.endsAt && now >= live.endsAt) endDefi(actor, live.id, live.onZero).catch(() => {});
  if (pilote) for (const [id, r] of Object.entries(rules)) if (r.endsAt && now >= r.endsAt) dropRule(actor, id).catch(() => {});
  renderNow();
  renderRules();
}, 1000);

// ---------- Créer soi-même ----------

const mKind = $<HTMLSelectElement>("m-kind");
mKind.addEventListener("change", () => {
  $("m-defi").hidden = mKind.value !== "defi";
  input("m-min").value = mKind.value === "defi" ? String(settings.minutes) : "0";
});
$("m-go").addEventListener("click", async () => {
  const done = await accept(newId(), {
    kind: mKind.value as Kind,
    text: input("m-text").value,
    minutes: minutesOf(input("m-min").value),
    reward: input("m-reward").value,
    fail: input("m-fail").value,
    onZero: $<HTMLSelectElement>("m-zero").value as "won" | "lost",
  });
  if (done) for (const i of ["m-text", "m-reward", "m-fail"]) input(i).value = "";
});

// ---------- Réglages ----------

let capture: Kind | null = null;
/** Source des récompenses : EventSub (« on ») ou le chat anonyme. */
let esStatus: EventSubStatus = "off";
function renderSettings() {
  for (const kind of ["defi", "regle"] as const) {
    const linked = !!settings[`${kind}Reward`];
    $(`st-${kind}`).textContent = capture === kind ? "Utilise maintenant la récompense sur ta chaîne…" : linked ? "Liée ✓" : "Pas encore liée";
    $(`ln-${kind}`).textContent = capture === kind ? "Annuler" : linked ? "Changer" : "Lier";
  }
  $("mods").textContent = settings.mods ? "Activées" : "Coupées";
  if (document.activeElement !== input("s-min")) input("s-min").value = String(settings.minutes);
}
for (const kind of ["defi", "regle"] as const)
  $(`ln-${kind}`).addEventListener("click", () => {
    capture = capture === kind ? null : kind;
    renderSettings();
  });
$("mods").addEventListener("click", () => run(saveSettings(actor, { mods: !settings.mods })));
input("s-min").addEventListener("change", () => run(saveSettings(actor, { minutes: minutesOf(input("s-min").value) }), "Durée enregistrée."));
watchSettings(actor, (s) => {
  settings = s;
  if (!settingsReady && mKind.value === "defi") input("m-min").value = String(s.minutes);
  settingsReady = true;
  renderSettings();
});
watchStats(actor, (s) => {
  const box = $("stats");
  box.textContent = "";
  for (const [n, label] of [
    [s.n, "directives"],
    [s.won, "réussies"],
    [s.lost, "échouées"],
  ] as const) {
    const d = node("div", "", label);
    d.prepend(node("b", "", String(n)));
    box.append(d);
  }
});

// ---------- Chat ----------

let chat: ChatConnection | null = null;
let channel = "";
function pill(cls: string, text: string) {
  $("chat").className = `pill ${cls}`;
  $("chat").textContent = text;
}
const lireChat = () => watchActors((actors) => {
  const next = actors[actor]?.twitch ?? "";
  if (next === channel && chat) return;
  channel = next;
  chat?.close();
  chat = null;
  if (!channel) return pill("bad", "chat : aucune chaîne Twitch sur ta fiche");
  chat = connectChat(channel, {
    onStatus: (s) => pill(s === "connected" ? "ok" : "", s === "connected" ? `chat : #${channel} lu` : "chat : connexion…"),
    onMessage(m) {
      if (!settingsReady) return;
      // Lier une récompense : le streamer l'utilise lui-même, sa demande sert de repère.
      if (capture && m.rewardId && m.broadcaster && esStatus !== "on") {
        const kind = capture;
        const other: Kind = kind === "defi" ? "regle" : "defi";
        capture = null;
        const patch: Record<string, string | null> = { [`${kind}Reward`]: m.rewardId };
        if (settings[`${other}Reward`] === m.rewardId) patch[`${other}Reward`] = null;
        renderSettings();
        run(saveSettings(actor, patch), "Récompense liée.");
        return;
      }
      // Avec EventSub, les demandes de récompense arrivent par là (remboursables) : on ignore leur copie du chat.
      if (m.rewardId && esStatus === "on") return;
      const p = detectProposal(m, settings);
      if (!p) return;
      if (coupe) return p.mod ? undefined : noterManuel(actor, p.by, p.kind === "defi" ? "Défi" : "Règle");
      // Une proposition payée en points n'est jamais perdue ; les commandes gratuites ont une limite.
      if (p.mod && Object.keys(inbox).length >= LIMITS.inbox) return;
      addProposal(actor, m.id || newId(), p).catch((e) => say("err", `Proposition non enregistrée : ${(e as Error).message}`));
    },
  });
});

// ---------- Demandes EventSub (Twitch connecté dans Mon compte) ----------

const ES_TEXT: Record<EventSubStatus, [string, string]> = {
  on: ["ok", "récompenses : en direct (remboursables)"],
  connecting: ["", "récompenses : connexion à Twitch…"],
  error: ["bad", "récompenses : Twitch refuse, lues dans le chat"],
  off: ["", "récompenses : lues dans le chat (connecte Twitch dans Mon compte pour rembourser)"],
};
onEventSubStatus((s) => {
  esStatus = s;
  $("es").className = `pill ${ES_TEXT[s][0]}`.trim();
  $("es").textContent = ES_TEXT[s][1];
});
const lireAchats = () => onRedemption((r) => {
  if (!settingsReady) return;
  // Lier : le streamer utilise lui-même la récompense (aussi les récompenses sans texte).
  if (capture && r.userId === twitchSession()?.userId) {
    const kind = capture;
    const other: Kind = kind === "defi" ? "regle" : "defi";
    capture = null;
    const patch: Record<string, string | null> = { [`${kind}Reward`]: r.rewardId };
    if (settings[`${other}Reward`] === r.rewardId) patch[`${other}Reward`] = null;
    renderSettings();
    run(saveSettings(actor, patch), "Récompense liée.");
    return;
  }
  const p = proposalFromRedemption(r, settings);
  if (p && coupe) {
    resolveRedemption(r.rewardId, r.id, "CANCELED").catch(() => noterManuel(actor, r.user, r.rewardTitle));
    return;
  }
  if (p) addProposal(actor, r.id, p).catch((e) => say("err", `Proposition non enregistrée : ${(e as Error).message}`));
});

quandJePilote(actor, "live", () => {
  pilote = true;
  watchCoupe(actor, (on) => (coupe = on));
  lireChat();
  lireAchats();
});
