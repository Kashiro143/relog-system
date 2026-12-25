import "../theme.css";
import { isTauri } from "@tauri-apps/api/core";
import { onValue, ref } from "firebase/database";
import { blockPage, requireMember } from "../auth";
import { demoFaultStore, firebaseFaultStore, type FaultStore } from "../barre/faultStore";
import { BEAT_MS, isVisible, secondsLeft, type Fault } from "../barre/faults";
import { defenseStatus, type Status } from "../barre/defenseStatus";
import { createFaultView, injectTheme, type FaultView } from "../barre/faultView";
import { icon } from "../barre/fx/theme";
import { EPREUVE_ID, epreuveFault, epreuvePhase } from "../barre/epreuve";
import { startHeartbeat } from "../barre/heartbeat";
import { GRACE_MS, flux, phase } from "../barre/intrusion";
import { DEFAULT_BARRE, type BarreState } from "../barre/model";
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
injectTheme();
$("i-icon").innerHTML = icon("fleches");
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
let world: BarreState = DEFAULT_BARRE;
/** Dernier résultat, gardé quelques secondes. */
let held: Status | null = null;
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
    view: createFaultView(f, { close: () => void act(w, (cur) => store.close(cur)), answer: (picks) => void act(w, (cur) => store.answer(cur, picks)) }),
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
  const bad = ph === "result" ? i.result === "pirate" : f <= 60;
  box.className = `intrusion${bad ? " low" : ""}`;
  const playing = ph !== "result";
  $("i-who").textContent = playing ? `${ph === "repair" ? "Répare tout : " : "Intrusion : "}${i.user}.exe` : i.result === "kashiro" ? "Flux rétabli. Tu as gagné." : `Flux perdu. ${i.user}.exe a gagné.`;
  $("i-time").textContent = playing ? `${Math.max(0, Math.ceil(((ph === "open" ? i.until : i.until + GRACE_MS) - now) / 1000))} s` : "";
  $("i-gauge").hidden = !playing;
  [...$("i-fill").children].forEach((s, k) => s.classList.toggle("off", f <= k * 20));
  $("i-flux").textContent = `${f} %`;
  return true;
}

function render() {
  const now = serverNow();
  const trial = epreuveFault(world.epreuve, now);
  const live = [...(trial ? [trial] : []), ...world.faults.filter((f) => isVisible(f, now))];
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
  const s = held && now < held.until ? held : defenseStatus(null, world, now);
  const calm = $("calm");
  calm.hidden = !s && (live.length > 0 || intrusion);
  calm.className = `calm ${s?.tone === "bad" ? "bad" : ""} ${live.length || intrusion ? "mini" : ""}`.trim();
  // Le lecteur d'écran lit chaque changement : on n'écrit que ce qui change, sans compte à rebours.
  const say = (id: string, text: string) => $(id).textContent !== text && ($(id).textContent = text);
  say("c-title", s?.title ?? "Système stable");
  say("c-text", s?.text ?? "Rien à réparer. Pop-ups et captcha : 15 s pour réparer. Pendant une intrusion : 60 s.");
  pill("p-count", live.length ? "bad" : "", live.length ? `${live.length} panne${live.length > 1 ? "s" : ""}` : "aucune panne");
}

let first = true;
store.watch((s) => {
  const seq = world.epreuve?.seq;
  held = (first ? null : defenseStatus(world, s, serverNow())) ?? held;
  // Un résultat seulement : ce qui est en cours se recalcule. Et une nouvelle attaque efface l'ancien résultat.
  if (held?.tone === "info" || s.faults.some((f) => !world.faults.some((o) => o.attack === f.attack)) || (s.epreuve && s.epreuve.seq !== seq)) held = null;
  first = false;
  world = s;
  render();
});
// Depuis un Web Worker : cachée derrière le jeu, la page doit quand même retirer une panne à l'heure.
startHeartbeat(render, 1000);
// Pendant une épreuve, « Attends ! » doit changer à l'instant juste.
startHeartbeat(() => ["arrive", "joue"].includes(epreuvePhase(world.epreuve, serverNow())) && render(), 150);

// Clavier, pour le captcha le plus ancien : 1 à 9 cochent une case (ou 1 à 3 répondent), Entrée valide.
// Sans captcha, Entrée appuie sur le gros bouton. Une épreuve passe avant tout.
addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  // Sur un bouton, Entrée appuie déjà dessus.
  if (e.key === "Enter" && document.activeElement instanceof HTMLButtonElement) return;
  const oldest = (kind: Fault["kind"]) => [...wins.values()].filter((x) => x.f.kind === kind && !x.busy).sort((a, b) => a.f.at - b.f.at)[0];
  const w = e.key === "Enter" && [...wins.values()].find((x) => x.f.id === EPREUVE_ID && !x.busy) || (oldest("captcha") ?? oldest("bouton"));
  if (w?.view.key(e.key)) e.preventDefault();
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
