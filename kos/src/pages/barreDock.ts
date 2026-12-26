import "../theme.css";
import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import { connectChat } from "../twitch/chat";
import { current as twitchSession, onTwitchChange } from "../twitch/auth";
import { onEventSubStatus, onRedemption, type EventSubStatus } from "../twitch/eventsub";
import { listWaiting, resolveRedemption } from "../twitch/rewards";
import { atelierReward, createBugReward } from "../recompenses/kosRewards";
import { firebaseAtelier } from "../atelier/data";
import { TYPES, adOf, petitOf, pickCreation, typeInfo, type AtelierSettings, type Pool } from "../atelier/model";
import { mountAtelierPanel } from "../atelier/panel";
import { AtelierRedeemer } from "../atelier/redeem";
import { setBan } from "../instances/data";
import { mountBarre } from "../barre/barreDisplay";
import { barreUrl } from "../barre/visages";
import { loadMyVisages } from "../barre/visagesData";
import { fireBarreEvent, saveBarre, saveProgram, watchBarre } from "../barre/data";
import { firebaseFaultStore } from "../barre/faultStore";
import { epreuveBusy, isEpreuveKind, type EpreuveKind } from "../barre/epreuve";
import { EpreuveDriver } from "../barre/epreuveDriver";
import { FaultDriver } from "../barre/faultDriver";
import { attackOf, defensePresent, planFaults } from "../barre/faults";
import { END_LABELS } from "../barre/bugContent";
import { createSon, type SonName } from "../barre/son";
import { drawVariant, isBugId, isDouble, isFull, lasting, shieldOf } from "../barre/variants";
import { startHeartbeat } from "../barre/heartbeat";
import { IntrusionDriver, STAMP } from "../barre/intrusion";
import { serverNow } from "../relog/serverTime";
import { readCategory } from "../barre/twitchCategory";
import { BugRedeemer } from "../barre/redeem";
import { BUGS, DEFAULT_BARRE, TEST_KINDS, applyCommand, bugNotif, categoryChange, cleanName, parseCommand, testNotif, type BarreState, type BugId, type Command, type Program } from "../barre/model";

// Dock de la Barre K-OS : programme (en cours + ensuite), commandes des modos,
// suivi de la catégorie Twitch, récompenses « bugs » et tests.

const member = await requireMember();
const me: string = member.actorId ?? "";
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const newId = () => Math.random().toString(36).slice(2, 10);
let state: BarreState = DEFAULT_BARRE;
let loaded = false;
// Numéro du dernier événement envoyé : deux envois rapprochés ne partagent pas le même numéro.
let lastSeq = 0;
const nextSeq = () => (lastSeq = Math.max(lastSeq, state.event?.seq ?? 0) + 1);
/** `faults` : le bug a créé des pannes, qui s'affichent par l'état au lieu de se refermer seules. `variant` absente : tirée au sort. */
const fire = (kind: "test" | "bug", text: string, user?: string, variant = isBugId(text) ? drawVariant(text) : 0, creation?: string) => {
  const seq = nextSeq();
  const now = serverNow();
  const double = isBugId(text) && isDouble(state.effets, now);
  const petit = petitOf(pool[creation ?? ""]);
  const faults = planFaults(text, user ?? "Agent_Test", seq, state, now, Math.random, false, variant, double, petit ? { cid: creation!, petit } : undefined);
  const extra = isBugId(text) ? lasting(text, variant, now, double) : {};
  return { faults: Object.values(faults).some((f) => f.kind !== "bouton"), variant, double, attack: attackOf(seq), sent: fireBarreEvent(me, seq - 1, kind, text, user, faults, variant, extra, creation, double) };
};
const faultStore = firebaseFaultStore(me);

/** Ce dock a le verrou : il écoute le chat et les achats. */
let worker = false;
let chatOn = false;
const driver = new IntrusionDriver({
  world: () => state,
  now: serverNow,
  nextSeq,
  // Un dock sans le verrou n'a pas de chat : celui qui pilote s'en occupe.
  chatReady: () => !worker || chatOn,
  write: (p) => saveBarre(me, p),
});
const epreuveDriver = new EpreuveDriver({ world: () => state, now: serverNow, nextSeq, write: (p) => saveBarre(me, p) });
/** Une intrusion ou une épreuve occupe l'écran : les achats attendent. */
const busy = () => (state.intrusion ? "intrusion" : epreuveBusy(state.epreuve, serverNow()) ? "epreuve" : "");
/** Le bouclier sert une fois. Retrait et annonce partent ensemble. */
async function blocked(login: string, user: string) {
  const shield = shieldOf(state.effets, login, serverNow());
  if (!shield) return false;
  await saveBarre(me, { [`effets/boucliers/${shield.id}`]: null, event: { seq: nextSeq(), kind: "info", text: "bouclier", user: user.slice(0, 40), at: STAMP } });
  return true;
}
const channelName = async () => (await get(ref(db, `registry/users/${me}/twitch`))).val();

function feedback(el: HTMLElement, kind: "ok" | "err" | "", text: string) {
  el.className = `feedback ${kind}`.trim();
  el.textContent = text;
}
function pill(id: string, kind: "ok" | "bad" | "", text: string) {
  const el = $(id);
  el.className = `pill ${kind}`.trim();
  el.textContent = text;
}
const progFb = $("prog-fb");

// ---------- Aperçu ----------

const previewRoot = $("preview-root");
const preview = mountBarre(previewRoot, me, { live: false });
const fit = () => (previewRoot.style.transform = `scale(${$("preview").clientWidth / 1920})`);
new ResizeObserver(fit).observe($("preview"));
fit();

// ---------- Programme ----------

async function writeProgram(p: Program, what?: string) {
  try {
    await saveProgram(me, p);
    if (what) feedback(progFb, "ok", what);
  } catch (e) {
    feedback(progFb, "err", `Enregistrement impossible : ${(e as Error).message}`);
  }
}
const program = (): Program => ({ current: state.current, next: state.next });

function renderProgram() {
  const nowEl = $<HTMLInputElement>("now");
  if (document.activeElement !== nowEl) nowEl.value = state.current.name;
  $("now-from").textContent = state.current.name ? (state.current.from === "twitch" ? "· suit ta catégorie Twitch" : "· choisi à la main") : "";
  const list = $("next");
  if (!state.next.length) {
    list.innerHTML = `<li class="empty">Rien de prévu ensuite. Ajoute un jeu ou une activité ci-dessous.</li>`;
    return;
  }
  list.innerHTML = state.next
    .map(
      (it, i) => `<li><span>${esc(it.name)}</span>
      <button class="btn btn-sm" data-up="${i}" ${i === 0 ? "disabled" : ""} title="Monter">↑</button>
      <button class="btn btn-sm" data-down="${i}" ${i === state.next.length - 1 ? "disabled" : ""} title="Descendre">↓</button>
      <button class="btn btn-sm" data-del="${i}" title="Retirer">✕</button></li>`,
    )
    .join("");
}

$("next").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest("button");
  if (!b) return;
  const next = [...state.next];
  const i = Number(b.dataset.up ?? b.dataset.down ?? b.dataset.del);
  if (b.dataset.del !== undefined) next.splice(i, 1);
  else {
    const j = b.dataset.up !== undefined ? i - 1 : i + 1;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
  }
  writeProgram({ current: state.current, next });
});

const add = () => {
  const input = $<HTMLInputElement>("add");
  const name = cleanName(input.value);
  if (!name) return;
  const before = program();
  const p = applyCommand(before, { op: "add", name }, newId);
  if (p === before) return feedback(progFb, "err", "Déjà dans la liste, ou liste pleine (20).");
  input.value = "";
  writeProgram(p);
};
$("add-btn").addEventListener("click", add);
$("add").addEventListener("keydown", (e) => e.key === "Enter" && add());
$("skip").addEventListener("click", () => {
  if (!state.next.length) return feedback(progFb, "err", "Rien ensuite.");
  writeProgram(applyCommand(program(), { op: "skip" }, newId));
});
const saveNow = () => {
  const name = cleanName($<HTMLInputElement>("now").value);
  writeProgram({ current: { name, from: "dock" }, next: state.next }, "Enregistré ✓");
};
$("now-save").addEventListener("click", saveNow);
$("now").addEventListener("keydown", (e) => e.key === "Enter" && saveNow());

// ---------- Bugs payés ----------

/** Quelle fin tester. */
const ends = (id: BugId, title: string) =>
  END_LABELS[id] ? `<select data-end="${id}" aria-label="Fin à tester : ${esc(title)}"><option value="">Au hasard</option>${END_LABELS[id].map((l, i) => `<option value="${i}">${esc(l.replaceAll("{moi}", "Kashiro"))}</option>`).join("")}</select>` : "<span></span>";

function renderBugs() {
  $("bugs").innerHTML = BUGS.map((b) => {
    const has = !!state.rewards[b.id];
    return `<div class="bug"><div><b>${esc(b.title)} · ${b.cost} points</b><small>${esc(b.prompt)}</small></div>
      ${ends(b.id, b.title)}<button class="btn btn-sm" data-test-bug="${b.id}">${b.id === "intrusion" ? "Tester l'intrusion" : "Tester"}</button>
      ${has ? `<span class="pill ok">Créée ✓</span>` : `<button class="btn btn-sm" data-create="${b.id}">Créer la récompense</button>`}</div>`;
  }).join("");
}

$("bugs").addEventListener("click", async (ev) => {
  const b = (ev.target as HTMLElement).closest("button");
  if (!b) return;
  const fb = $("bug-fb");
  if (b.dataset.testBug === "intrusion") return testIntrusion();
  if (isEpreuveKind(b.dataset.testBug)) return testEpreuve(b.dataset.testBug);
  if (b.dataset.testBug) {
    const end = $("bugs").querySelector<HTMLSelectElement>(`select[data-end="${b.dataset.testBug}"]`)?.value;
    return test("bug", b.dataset.testBug, end ? Number(end) : undefined);
  }
  const bug = BUGS.find((x) => x.id === b.dataset.create);
  if (!bug) return;
  b.disabled = true;
  try {
    const r = await createBugReward(me, bug.id);
    feedback(fb, "ok", `Récompense « ${r.title} » créée (${r.cost} points).`);
  } catch (e) {
    feedback(fb, "err", (e as Error).message);
    b.disabled = false;
  }
});

// ---------- Atelier : les bugs des viewers ----------

const atelier = firebaseAtelier(me);
let pool: Pool = {};
let atSettings: AtelierSettings = { on: false, rewardId: "" };
/** Dernière création payée de chaque bug, et dernière pub maison : jamais deux fois de suite. */
const lastMade: Partial<Record<BugId, string | null>> = {};
let lastAd = -1;

/** Achat d'un bug : la création de l'acheteur, celle d'un autre, ou un texte de la maison. */
function buyBug(bug: BugId, user: string, wanted?: string) {
  const type = TYPES.find((t) => t.bug === bug)?.id;
  const creation = wanted ?? (type ? pickCreation(pool, type, user, lastMade[bug] ?? null) : null);
  // Une mise à jour peut avoir choisi son effet sur la barre.
  let variant = pool[creation ?? ""]?.petit?.patch ?? drawVariant(bug);
  if (bug === "fakead") {
    while (!creation && variant === lastAd) variant = drawVariant(bug);
    lastAd = creation ? -1 : variant;
  }
  lastMade[bug] = creation;
  return fire("bug", bug, user, variant, creation ?? undefined).sent;
}

const atelierRedeemer = new AtelierRedeemer({
  readDrafts: atelier.readDrafts,
  readBans: atelier.readBans,
  patch: atelier.patch,
  resolve: resolveRedemption,
  listWaiting,
  launch: (cid, by, bug) => buyBug(bug, by, cid),
  // Avant le premier état lu, on ne sait pas si quelque chose est en cours.
  busy: (bug) => !loaded || !!busy() || (isFull(bug) && !redeemer.canFull),
  now: serverNow,
  log,
});
atelier.watchSettings((settings) => ((atSettings = settings), atelierRedeemer.set({ settings })));
atelier.watchPending((pending) => atelierRedeemer.set({ pending }));
atelier.watchPlay((play) => atelierRedeemer.set({ play }));
atelier.watchPool((p) => ((pool = p), atelierRedeemer.set({ pool }), preview.creations(pool)));

const pubReward = atelierReward(me, atelier, () => atSettings);

const atelierPanel = mountAtelierPanel($("atelier"), {
  // Une décision n'est réglée sur Twitch qu'une fois enregistrée.
  store: { ...atelier, patch: (p) => atelierRedeemer.decide(p) },
  link: pubReward.link,
  now: serverNow,
  openAtelier: pubReward.open,
  createReward: () => pubReward.create(),
  outdated: pubReward.outdated,
  updateReward: pubReward.rename,
  play(c, by) {
    preview.bug(typeInfo(c).bug, by, { now: true, quiet: true, variant: c.petit?.patch, ad: adOf({ ...c, by }) ?? undefined, petit: petitOf({ ...c, by }) ?? undefined });
    $("preview").scrollIntoView({ block: "nearest" });
  },
  test: (cid, bug) => fire("test", bug, undefined, pool[cid]?.petit?.patch ?? 0, cid).sent,
  async removed(cid) {
    const attack = state.event?.creation === cid ? attackOf(state.event.seq) : "";
    // Sa pop-up ou son captcha, ou le bouton du bug plein écran : les autres fenêtres de l'attaque restent.
    for (const f of state.faults) if (f.c === cid || (f.kind === "bouton" && f.attack === attack)) await faultStore.close(f);
  },
  ban: (uid, login) => setBan(me, uid, login, true),
  failed: () => atelierRedeemer.failed,
  retry: (id) => atelierRedeemer.retry(id),
  forget: (id) => atelierRedeemer.forget(id),
});

// ---------- Tests et intensité ----------

$("tests").innerHTML = TEST_KINDS.map((k) => `<button class="btn btn-sm" data-kind="${k.id}">${esc(k.label)}</button>`).join("");
$("tests").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-kind]");
  if (b) test("test", b.dataset.kind!);
});

async function test(kind: "test" | "bug", what: string, end?: number) {
  const { faults, variant, double, attack, sent } = fire("test", what, undefined, end);
  if (kind === "bug") {
    preview.notify(bugNotif(what as BugId, "Agent_Test"));
    if (!faults) preview.bug(what as BugId, "Agent_Test", { variant, attack, double });
  } else preview.notify(testNotif(what));
  try {
    await sent;
  } catch (e) {
    feedback($("bug-fb"), "err", `Test non envoyé : ${(e as Error).message}`);
  }
}

/** La vraie épreuve, comme un achat : elle se joue dans K-OS Défense. */
async function testEpreuve(kind: EpreuveKind) {
  const fb = $("bug-fb");
  try {
    const res = await epreuveDriver.start(kind, "Agent_Test", "agent_test");
    if (res === "started") feedback(fb, "ok", kind === "surcharge" ? "Surcharge lancée : clique « Délester » dans K-OS Défense." : "Corruption lancée : clique « Recharger » dans K-OS Défense.");
    else if (res === "prolongee") feedback(fb, "ok", "La corruption tenait déjà les bords : elle y reste plus longtemps.");
    else if (res === "busy") feedback(fb, "err", "Attends la fin de ce qui est en cours.");
    else feedback(fb, "err", "Ouvre d'abord K-OS Défense : sans elle, l'achat serait remboursé.");
  } catch (e) {
    feedback(fb, "err", `Test non lancé : ${(e as Error).message}`);
  }
}

/** Simule un acheteur. Le login est celui de la chaîne : les commandes de Kashiro comptent comme celles du pirate. */
async function testIntrusion() {
  const fb = $("bug-fb");
  try {
    const channel = await channelName();
    if (typeof channel !== "string" || !channel) return feedback(fb, "err", "Aucune chaîne Twitch sur ta fiche : tes commandes n'arriveraient pas.");
    if (busy() === "epreuve") return feedback(fb, "err", "Attends la fin de l'épreuve en cours.");
    const res = await driver.start("Agent_Test", channel);
    if (res === "started") {
      preview.notify(bugNotif("intrusion", "Agent_Test"));
      feedback(fb, "ok", "Intrusion lancée : écris !pub, !popups, !scan… dans ton chat pendant 90 s.");
    } else if (res === "busy") feedback(fb, "err", "Une intrusion est déjà en cours.");
    else feedback(fb, "err", defensePresent(state.defenseSeen, serverNow()) ? "Le chat n'est pas connecté." : "Ouvre d'abord K-OS Défense : sans elle, l'achat serait remboursé.");
  } catch (e) {
    feedback(fb, "err", `Intrusion non lancée : ${(e as Error).message}`);
  }
}

$("intensity").addEventListener("click", (ev) => {
  const v = (ev.target as HTMLElement).closest("button")?.dataset.v;
  if (v) saveBarre(me, { intensity: v }).catch((e) => feedback($("bug-fb"), "err", `Enregistrement impossible : ${(e as Error).message}`));
});

// ---------- Son des bugs ----------
// Le son sort de la source OBS. Ici, seul « Écouter » en fait, sur cet appareil.

const listen = createSon("dock");
/** Un son qui résume bien chaque bug. */
const SAMPLE_OF: Record<BugId, SonName> = { fakead: "jingle", popups: "popup", crash: "fall", projectile: "glass", ecranbleu: "powerOn", scan: "scanEnd", captcha: "win", intrusion: "crunch", maj: "done", surcharge: "powerOff", corruption: "crunch" };
const sonFb = $("son-fb");
const slider = (id: string, label: string) => `<label for="${id}">${esc(label)}</label><input type="range" id="${id}" min="0" max="100" step="5" /><output for="${id}"></output>`;
$("son-bugs").innerHTML = BUGS.map((b) => `<div class="vol">${slider(`vol-${b.id}`, b.title)}<button class="btn btn-sm" data-listen="${b.id}" aria-label="Écouter ${esc(b.title)}">Écouter</button></div>`).join("");
const saveSon = (path: string, v: unknown) =>
  saveBarre(me, { [`son/${path}`]: v }).then(() => feedback(sonFb, "", ""), (e) => feedback(sonFb, "err", `Enregistrement impossible : ${(e as Error).message}`));
const sliders: [HTMLInputElement, string, () => number][] = [[$<HTMLInputElement>("vol"), "volume", () => state.son.volume], ...BUGS.map((b): [HTMLInputElement, string, () => number] => [$<HTMLInputElement>(`vol-${b.id}`), `bugs/${b.id}`, () => state.son.bugs[b.id] ?? 100])];
for (const [input, path] of sliders) {
  const show = () => (input.nextElementSibling!.textContent = `${input.value} %`);
  // On voit le chiffre bouger, mais l'écriture part quand on lâche.
  input.addEventListener("input", show);
  input.addEventListener("change", () => void saveSon(path, Number(input.value)));
}
$("son-on").addEventListener("change", (e) => void saveSon("on", (e.target as HTMLInputElement).checked));
$("son-bugs").addEventListener("click", async (ev) => {
  const id = (ev.target as HTMLElement).closest("button")?.dataset.listen as BugId | undefined;
  if (!id) return;
  if (!state.son.on) return feedback(sonFb, "err", "Le son des bugs est coupé.");
  if (!(await listen.unlock())) return feedback(sonFb, "err", "Le navigateur bloque encore le son. Clique une fois dans la page, puis réessaie.");
  feedback(sonFb, "", "");
  listen.of(id)(SAMPLE_OF[id]);
});
const renderSon = () => {
  listen.set(state.son);
  $<HTMLInputElement>("son-on").checked = state.son.on;
  for (const [input, , value] of sliders) {
    input.value = String(value());
    input.nextElementSibling!.textContent = `${input.value} %`;
  }
};
renderSon();

// ---------- Source OBS ----------

// La clé des images privées est dans l'adresse : le champ est masqué, seul « Copier » la donne.
const visages = loadMyVisages(me).catch(() => null);
for (const [input, button, jeu] of [["url", "copy", false], ["url-jeu", "copy-jeu", true]] as const) {
  const el = $<HTMLInputElement>(input);
  const b = $<HTMLButtonElement>(button);
  b.disabled = true;
  void visages.then((key) => {
    el.type = key ? "password" : "text";
    el.value = barreUrl(appUrl("barre.html"), me, key, jeu);
    b.disabled = false;
    $("url-prive").hidden = !key;
  });
  b.addEventListener("click", () => navigator.clipboard.writeText(el.value).then(() => (b.textContent = "Copié ✓")));
}
$("open-notifs").addEventListener("click", (e) => {
  e.preventDefault();
  window.open(`${appUrl("notifs.html")}?u=${encodeURIComponent(me)}`, "kos-notifs", "width=380,height=560");
});

// ---------- K-OS Défense ----------

const renderDefense = () => {
  const on = defensePresent(state.defenseSeen, serverNow());
  pill("p-defense", on ? "ok" : "", `Défense : ${on ? "connectée" : "absente"}`);
};
setInterval(() => (renderDefense(), renderShields()), 5000);
/** Une ligne, seulement quand il y a un bouclier. */
function renderShields() {
  const now = serverNow();
  const names = (state.effets.boucliers ?? []).filter((s) => now < s.until).map((s) => s.user);
  $("shields").hidden = !names.length;
  $("shields").textContent = `Bouclier prêt contre le prochain bug de : ${names.join(", ")}`;
}
$("stop-all").addEventListener("click", () => {
  // Une pub « Accepter et lancer » qui attendait la fin de l'intrusion ne part pas non plus.
  atelier.patch({ play: null }).catch(() => {});
  faultStore.stopAll().then(() => feedback($("bug-fb"), "ok", "Tout est arrêté, boucliers compris."), (e) => feedback($("bug-fb"), "err", `Arrêt impossible : ${(e as Error).message}`));
});

const faultDriver = new FaultDriver({ world: () => state, now: serverNow, write: (p) => saveBarre(me, p) });

// ---------- État ----------

/** L'état arrive aussi à chaque signal de Défense : on ne redessine que ce qui a changé. */
const drawn = new Map<string, string>();
function ifChanged(key: string, value: unknown, draw: () => void) {
  const v = JSON.stringify(value);
  if (drawn.get(key) === v) return;
  drawn.set(key, v);
  draw();
}

watchBarre(me, (s) => {
  state = s;
  loaded = true;
  void redeemer.setRewards(s.rewards);
  preview.apply(s);
  ifChanged("program", program(), renderProgram);
  ifChanged("bugs", s.rewards, renderBugs);
  ifChanged("son", s.son, renderSon);
  const e = s.event;
  if (e?.kind === "bug" && isBugId(e.text) && isFull(e.text)) redeemer.sawFull(e.at);
  renderDefense();
  ifChanged("shields", s.effets.boucliers, renderShields);
  document.querySelectorAll<HTMLButtonElement>("#intensity button").forEach((b) => b.classList.toggle("on", b.dataset.v === s.intensity));
});

// ---------- Travail de fond (un seul dock à la fois) ----------
// Le dock peut être ouvert deux fois (Cockpit + onglet) : un verrou évite qu'un
// !passer soit appliqué deux fois ou qu'un bug acheté se lance deux fois.

function log(text: string) {
  const li = document.createElement("li");
  li.textContent = `${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · ${text}`;
  $("log").prepend(li);
  while ($("log").children.length > 30) $("log").lastElementChild!.remove();
}

function describe(c: Command): string {
  return c.op === "skip" ? "!passer" : `${c.op === "add" ? "!ensuite" : "!retirer"} ${c.name}`;
}

async function startChat() {
  const channel = await channelName();
  if (typeof channel !== "string" || !channel) return pill("p-chat", "bad", "chat : aucune chaîne Twitch sur ta fiche");
  connectChat(channel, {
    onMessage: (m) => {
      // D'abord le pirate : pendant une intrusion, l'acheteur n'a besoin d'aucun badge.
      driver.command(m.login, m.text).then(
        (res) => res !== "ignored" && log(`${m.user} : ${m.text.slice(0, 40)}${res === "full" ? " (système saturé)" : ""}`),
        (e) => log(`${m.user} : commande non lancée (${(e as Error).message})`),
      );
      if (!m.broadcaster && !m.moderator) return;
      const c = parseCommand(m.text);
      if (!c || !loaded) return;
      const before = program();
      const p = applyCommand(before, c, newId);
      if (p === before) return log(`${m.user} : ${describe(c)} (rien à changer)`);
      writeProgram(p).then(() => log(`${m.user} : ${describe(c)}`));
    },
    onStatus: (s) => {
      chatOn = s === "connected";
      pill("p-chat", chatOn ? "ok" : s === "closed" ? "bad" : "", `chat : ${chatOn ? "connecté" : s === "closed" ? "coupé" : "connexion…"}`);
    },
  });
}

let prevCategory: string | null = null;
async function pollCategory() {
  if (!twitchSession()) return pill("p-cat", "", "catégorie Twitch : Twitch non connecté (Mon compte)");
  const cat = await readCategory();
  if (cat === null) return pill("p-cat", "bad", "catégorie Twitch : illisible");
  pill("p-cat", "ok", `catégorie Twitch : ${cat || "aucune"}`);
  if (!loaded || !cat) return;
  const p = categoryChange(program(), prevCategory, cat);
  prevCategory = cat;
  if (p) writeProgram(p).then(() => log(`Twitch : catégorie « ${cat} »`));
}

const ES: Record<EventSubStatus, ["ok" | "bad" | "", string]> = {
  off: ["", "achats : Twitch non connecté"],
  connecting: ["", "achats : connexion…"],
  on: ["ok", "achats : à l'écoute"],
  error: ["bad", "achats : Twitch refuse"],
};

// Le travail de fond bat chaque seconde depuis un Web Worker : un dock caché
// derrière le jeu garde son rythme (résultat de l'intrusion, achats en attente).
let waiters: { at: number; resolve: () => void }[] = [];
let nextCatchUp = 0;
function beat() {
  const now = serverNow();
  const due = waiters.filter((w) => w.at <= now);
  waiters = waiters.filter((w) => w.at > now);
  due.forEach((w) => w.resolve());
  if (!loaded) return;
  // Un remboursement refusé ou une lecture ratée ne reste pas bloqué.
  if (now >= nextCatchUp) {
    nextCatchUp = now + 120_000;
    if (twitchSession()) void atelierRedeemer.catchUp();
  }
  void atelierRedeemer.tick().then(atelierPanel.refresh);
  faultDriver.tick().catch((e) => console.warn("pannes", e));
  const trial = state.epreuve;
  epreuveDriver.tick().then(
    (res) => {
      if (res !== "ended" || !trial) return;
      if (trial.result) log(`Surcharge : délestée, bouclier contre ${trial.user}`);
      else log(trial.kind === "surcharge" ? "Surcharge : fusible grillé, bugs doublés 30 s" : `Corruption : ${trial.user} garde les bords`);
    },
    (e) => console.warn("épreuve", e),
  );
  const before = state.intrusion;
  driver.tick().then(
    (res) => {
      if (res === "ended") log(state.intrusion?.result === "pirate" ? `Intrusion : ${state.intrusion.user} a gagné` : "Intrusion : Kashiro a gagné");
      else if (res === "cleared" && !before?.result) log("Intrusion arrêtée sans gagnant");
      void redeemer.release();
    },
    (e) => console.warn("intrusion", e),
  );
}

const redeemer = new BugRedeemer({
  fire: (bug, user) => buyBug(bug, user),
  start: (user, login) => driver.start(user, login),
  epreuve: (kind, user, login) => epreuveDriver.start(kind, user, login),
  blocked,
  busy,
  now: serverNow,
  wait: (ms) => new Promise((resolve) => waiters.push({ at: serverNow() + ms, resolve })),
  resolve: resolveRedemption,
  log,
});

function startRedemptions() {
  onRedemption((r) => {
    void redeemer.handle(r);
    void atelierRedeemer.handle(r);
  });
  // Twitch ne renvoie pas les achats faits pendant une coupure : on les redemande à chaque retour.
  onEventSubStatus((s) => {
    pill("p-es", ...ES[s]);
    if (s === "on") void atelierRedeemer.catchUp();
  });
}

function startWorker() {
  worker = true;
  pill("p-worker", "ok", "ce dock pilote la barre");
  startChat().catch(() => pill("p-chat", "bad", "chat : fiche illisible"));
  pollCategory();
  setInterval(pollCategory, 30_000);
  onTwitchChange(() => pollCategory());
  startRedemptions();
  startHeartbeat(beat, 1000);
}

const locks = (navigator as Navigator & { locks?: LockManager }).locks;
if (!locks) startWorker();
else {
  pill("p-worker", "", "un autre dock ouvert pilote la barre");
  for (const id of ["p-cat", "p-chat", "p-es"]) $(id).hidden = true;
  locks.request(`kos.barre.worker.${me}`, () => {
    for (const id of ["p-cat", "p-chat", "p-es"]) $(id).hidden = false;
    startWorker();
    return new Promise<void>(() => {});
  });
}
