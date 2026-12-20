import "../theme.css";
import { isTauri } from "@tauri-apps/api/core";
import { onValue, ref } from "firebase/database";
import { blockPage, requireMember } from "../auth";
import { demoFaultStore, firebaseFaultStore, type FaultStore } from "../barre/faultStore";
import { BEAT_MS, isLive, secondsLeft, type Fault } from "../barre/faults";
import { createFaultView, type FaultView } from "../barre/faultView";
import { startHeartbeat } from "../barre/heartbeat";
import { GRACE_MS, flux, phase, type World } from "../barre/intrusion";
import { db } from "../firebase";
import { serverNow } from "../relog/serverTime";

// K-OS Défense : les pannes en cours, à réparer depuis le PC de Kashiro. Fermer
// ou bien répondre retire la panne de Firebase ; barre.html montre la réparation.
// ?demo=1 : sans compte, relié à barre.html?demo=1 ouvert dans un autre onglet.

const demo = new URLSearchParams(location.search).get("demo") === "1";
const $ = (id: string) => document.getElementById(id)!;

async function openStore(): Promise<FaultStore> {
  if (demo) return demoFaultStore();
  const member = await requireMember();
  if (!member.actorId) {
    blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
    throw new Error("no actor");
  }
  return firebaseFaultStore(member.actorId);
}
if (isTauri()) document.body.classList.add("native");
const store = await openStore();
const shell = isTauri() ? (await import("../barre/shell")).createShell(store, serverNow, () => render()) : null;
// Démo : kosDefense.fire("popups", "Bob") et kosDefense.driver, sans ouvrir barre.html.
if (demo) (window as unknown as { kosDefense: object }).kosDefense = store;

function feedback(text: string) {
  $("fb").className = text ? "feedback err" : "feedback";
  $("fb").textContent = text;
}
function pill(id: string, kind: "ok" | "bad" | "", text: string) {
  $(id).className = `pill ${kind}`.trim();
  $(id).textContent = text;
}

// ---------- Fenêtres ----------
// Une fenêtre par panne, gardée d'un état à l'autre : un clic ou le focus ne se perd pas.

interface Win {
  f: Fault;
  view: FaultView;
  busy: boolean;
}
const wins = new Map<string, Win>();
let world: World = { faults: [], defenseSeen: 0 };
const keyOf = (f: Fault) => `${f.id}:${f.attack}`;

async function act(w: Win, run: (f: Fault) => Promise<void>) {
  if (w.busy) return;
  w.busy = true;
  render();
  try {
    await run(w.f);
    feedback("");
  } catch (e) {
    feedback(`Réparation non envoyée : ${(e as Error).message}. Réessaie.`);
  }
  w.busy = false;
  render();
}

function build(f: Fault): Win {
  const w: Win = {
    f,
    busy: false,
    view: createFaultView(f, { close: () => void act(w, (cur) => store.close(cur)), answer: (i) => void act(w, (cur) => store.answer(cur, i)) }),
  };
  return w;
}

/** En-tête de l'intrusion ; true si elle est affichée. */
function renderIntrusion(now: number): boolean {
  const i = world.intrusion;
  const ph = phase(i, now);
  const box = $("intrusion");
  box.hidden = ph === "none";
  if (!i || ph === "none") return false;
  const f = flux(world, now);
  box.className = `intrusion ${ph === "result" ? (i.result === "kashiro" ? "won" : "") : f <= 40 ? "low" : f === 60 ? "mid" : ""}`.trim();
  const playing = ph !== "result";
  $("i-who").textContent = playing ? `${ph === "repair" ? "Répare tout : " : "Intrusion : "}${i.user}.exe` : i.result === "kashiro" ? "FLUX RÉTABLI. Tu as gagné." : `${i.user}.exe a pris le contrôle`;
  $("i-time").textContent = playing ? `${Math.max(0, Math.ceil(((ph === "open" ? i.until : i.until + GRACE_MS) - now) / 1000))} s` : "";
  $("i-gauge").hidden = !playing;
  $("i-fill").style.transform = `scaleX(${f / 100})`;
  $("i-flux").textContent = `${f} %`;
  return true;
}

function render() {
  const now = serverNow();
  const live = world.faults.filter((f) => isLive(f, now));
  // Dans la coque, chaque panne a sa fenêtre ; la page garde celles qui n'ont pas pu s'ouvrir.
  const inPage = shell ? shell.sync(live) : live;
  const keys = new Set(inPage.map(keyOf));
  for (const [k, w] of wins)
    if (!keys.has(k)) {
      w.view.el.remove();
      wins.delete(k);
    }
  for (const f of inPage) {
    let w = wins.get(keyOf(f));
    if (!w) {
      wins.set(keyOf(f), (w = build(f)));
      $("wins").append(w.view.el);
    }
    w.f = f;
    w.view.update(f, secondsLeft(f, now), w.busy, "");
  }
  const intrusion = renderIntrusion(now);
  $("calm").hidden = live.length > 0 || intrusion;
  pill("p-count", live.length ? "bad" : "", live.length ? `${live.length} panne${live.length > 1 ? "s" : ""}` : "aucune panne");
}

store.watch((s) => {
  world = s;
  render();
});
// Depuis un Web Worker : cachée derrière le jeu, la page doit quand même retirer une panne à 60 s.
startHeartbeat(render, 1000);

// Touches 1 à 3 : réponse au captcha le plus ancien.
addEventListener("keydown", (e) => {
  const i = ["1", "2", "3"].indexOf(e.key);
  if (i < 0 || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  const w = [...wins.values()].filter((x) => x.f.kind === "captcha").sort((a, b) => a.f.at - b.f.at)[0];
  if (w) void act(w, (f) => store.answer(f, i));
});

$("stop").addEventListener("click", () => store.stopAll().then(() => feedback(""), (e) => feedback(`Arrêt impossible : ${(e as Error).message}`)));

// ---------- Présence ----------

let online = demo;
let beatError = "";
const renderLink = () => pill("p-link", online && !beatError ? "ok" : "bad", beatError ? `signal refusé : ${beatError}` : demo ? "démo" : online ? "connectée" : "hors ligne");
const beat = () =>
  store.beat().then(
    () => ((beatError = ""), renderLink()),
    (e) => ((beatError = (e as Error).message), renderLink()),
  );
startHeartbeat(beat, BEAT_MS);
if (!demo)
  onValue(ref(db, ".info/connected"), (snap) => {
    online = snap.val() === true;
    renderLink();
    // Connexion revenue : on se signale sans attendre le prochain battement.
    if (online) void beat();
  });
