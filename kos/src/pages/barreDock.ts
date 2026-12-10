import "../theme.css";
import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import { connectChat } from "../twitch/chat";
import { current as twitchSession, onTwitchChange } from "../twitch/auth";
import { onEventSubStatus, onRedemption, type EventSubStatus } from "../twitch/eventsub";
import { createReward, resolveRedemption } from "../twitch/rewards";
import { EMPTY_FORM, toBody } from "../twitch/rewardsModel";
import { mountBarre } from "../barre/barreDisplay";
import { fireBarreEvent, saveBarre, saveProgram, watchBarre } from "../barre/data";
import { readCategory } from "../barre/twitchCategory";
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
const fire = (kind: "test" | "bug", text: string, user?: string) => {
  lastSeq = Math.max(lastSeq, state.event?.seq ?? 0) + 1;
  return fireBarreEvent(me, lastSeq - 1, kind, text, user);
};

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

function renderBugs() {
  $("bugs").innerHTML = BUGS.map((b) => {
    const has = !!state.rewards[b.id];
    return `<div class="bug"><div><b>${esc(b.title)} · ${b.cost} points</b><small>${esc(b.prompt)}</small></div>
      <button class="btn btn-sm" data-test-bug="${b.id}">Tester</button>
      ${has ? `<span class="pill ok">Créée ✓</span>` : `<button class="btn btn-sm" data-create="${b.id}">Créer la récompense</button>`}</div>`;
  }).join("");
}

$("bugs").addEventListener("click", async (ev) => {
  const b = (ev.target as HTMLElement).closest("button");
  if (!b) return;
  const fb = $("bug-fb");
  if (b.dataset.testBug) return test("bug", b.dataset.testBug);
  const bug = BUGS.find((x) => x.id === b.dataset.create);
  if (!bug) return;
  if (!twitchSession()) return feedback(fb, "err", "Connecte d'abord Twitch dans Mon compte.");
  b.disabled = true;
  try {
    const r = await createReward(toBody({ ...EMPTY_FORM, title: bug.title, cost: bug.cost, prompt: bug.prompt, color: "#ff4757", cooldownOn: true, cooldown: 60 }, "create"));
    await saveBarre(me, { [`rewards/${bug.id}`]: r.id });
    feedback(fb, "ok", `Récompense « ${r.title} » créée (${r.cost} points).`);
  } catch (e) {
    feedback(fb, "err", (e as Error).message);
    b.disabled = false;
  }
});

// ---------- Tests et intensité ----------

$("tests").innerHTML = TEST_KINDS.map((k) => `<button class="btn btn-sm" data-kind="${k.id}">${esc(k.label)}</button>`).join("");
$("tests").addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-kind]");
  if (b) test("test", b.dataset.kind!);
});

async function test(kind: "test" | "bug", what: string) {
  if (kind === "bug") {
    preview.notify(bugNotif(what as BugId, "Agent_Test"));
    preview.bug(what as BugId, "Agent_Test");
  } else preview.notify(testNotif(what));
  try {
    await fire("test", what);
  } catch (e) {
    feedback($("bug-fb"), "err", `Test non envoyé : ${(e as Error).message}`);
  }
}

$("intensity").addEventListener("click", (ev) => {
  const v = (ev.target as HTMLElement).closest("button")?.dataset.v;
  if (v) saveBarre(me, { intensity: v });
});

// ---------- Source OBS ----------

const obsUrl = `${appUrl("barre.html")}?u=${encodeURIComponent(me)}`;
$<HTMLInputElement>("url").value = obsUrl;
$("copy").addEventListener("click", () => navigator.clipboard.writeText(obsUrl).then(() => ($("copy").textContent = "Copié ✓")));
$("open-notifs").addEventListener("click", (e) => {
  e.preventDefault();
  window.open(`${appUrl("notifs.html")}?u=${encodeURIComponent(me)}`, "kos-notifs", "width=380,height=560");
});

// ---------- État ----------

watchBarre(me, (s) => {
  state = s;
  loaded = true;
  preview.apply(s);
  renderProgram();
  renderBugs();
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
  const channel = (await get(ref(db, `registry/users/${me}/twitch`))).val();
  if (typeof channel !== "string" || !channel) return pill("p-chat", "bad", "chat : aucune chaîne Twitch sur ta fiche");
  connectChat(channel, {
    onMessage: (m) => {
      if (!m.broadcaster && !m.moderator) return;
      const c = parseCommand(m.text);
      if (!c || !loaded) return;
      const before = program();
      const p = applyCommand(before, c, newId);
      if (p === before) return log(`${m.user} : ${describe(c)} (rien à changer)`);
      writeProgram(p).then(() => log(`${m.user} : ${describe(c)}`));
    },
    onStatus: (s) => pill("p-chat", s === "connected" ? "ok" : s === "closed" ? "bad" : "", `chat : ${s === "connected" ? "connecté" : s === "closed" ? "coupé" : "connexion…"}`),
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

function startRedemptions() {
  onEventSubStatus((s) => pill("p-es", ...ES[s]));
  onRedemption(async (r) => {
    const bug = BUGS.find((b) => state.rewards[b.id] === r.rewardId);
    if (!bug) return;
    try {
      await fire("bug", bug.id, r.user);
      await resolveRedemption(r.rewardId, r.id, "FULFILLED");
      log(`${r.user} a acheté « ${bug.title} »`);
    } catch (e) {
      log(`${r.user} : « ${bug.title} » a échoué (${(e as Error).message}), remboursement…`);
      resolveRedemption(r.rewardId, r.id, "CANCELED").catch(() => log(`Rembourse ${r.user} à la main sur Twitch.`));
    }
  });
}

function startWorker() {
  pill("p-worker", "ok", "ce dock pilote la barre");
  startChat().catch(() => pill("p-chat", "bad", "chat : fiche illisible"));
  pollCategory();
  setInterval(pollCategory, 30_000);
  onTwitchChange(() => pollCategory());
  startRedemptions();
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
