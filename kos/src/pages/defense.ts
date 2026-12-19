import "../theme.css";
import { onValue, ref } from "firebase/database";
import { blockPage, requireMember } from "../auth";
import { demoFaultStore, firebaseFaultStore, type FaultStore } from "../barre/faultStore";
import { BEAT_MS, FAULT_MS, isLive, popupLineOf, questionOf, type Fault } from "../barre/faults";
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
const store = await openStore();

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
  el: HTMLElement;
  busy: boolean;
}
const wins = new Map<string, Win>();
let world: World = { faults: [], defenseSeen: 0 };
const keyOf = (f: Fault) => `${f.id}:${f.attack}`;

function el(cls: string, text = "", tag = "div"): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

async function act(w: Win, run: (f: Fault) => Promise<void>) {
  if (w.busy) return;
  w.busy = true;
  w.el.classList.add("busy");
  try {
    await run(w.f);
    feedback("");
  } catch (e) {
    feedback(`Réparation non envoyée : ${(e as Error).message}. Réessaie.`);
  }
  w.busy = false;
  w.el.classList.remove("busy");
}

function fillQuestion(w: Win) {
  const q = questionOf(w.f.n);
  w.el.querySelector(".txt")!.textContent = q.q;
  w.el.querySelectorAll(".choices button").forEach((b, i) => b.replaceChildren(el("", String(i + 1), "kbd"), q.choices[i]));
}

function build(f: Fault): Win {
  const captcha = f.kind === "captcha";
  const box = el(`win ${f.kind}`, "", "section");
  const w: Win = { f, el: box, busy: false };
  const head = el("", "", "header");
  head.append(el("", captcha ? "Prouve que tu n'es pas un virus" : "Erreur système", "span"), el("", "", "time"));
  const body = el("bd");
  body.append(el("who", `Attaque de ${f.user}`, "p"), el("txt", captcha ? "" : popupLineOf(f.n), "p"));
  if (captcha) {
    const choices = el("choices");
    for (let i = 0; i < 3; i++) {
      const b = el("btn", "", "button");
      b.addEventListener("click", () => act(w, (cur) => store.answer(cur, i)));
      choices.append(b);
    }
    const fail = el("fail", "", "p");
    fail.setAttribute("role", "alert");
    body.append(fail, choices);
  } else {
    const x = el("", "✕", "button");
    x.setAttribute("aria-label", "Fermer la fenêtre");
    x.addEventListener("click", () => act(w, (cur) => store.close(cur)));
    head.append(x);
  }
  box.append(head, body);
  if (captcha) fillQuestion(w);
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
  const keys = new Set(live.map(keyOf));
  for (const [k, w] of wins)
    if (!keys.has(k)) {
      w.el.remove();
      wins.delete(k);
    }
  for (const f of live) {
    let w = wins.get(keyOf(f));
    if (!w) {
      wins.set(keyOf(f), (w = build(f)));
      $("wins").append(w.el);
    } else if (w.f.n !== f.n) {
      w.f = f;
      fillQuestion(w);
      w.el.querySelector(".fail")!.textContent = "ÉCHEC. Nouvelle question.";
    } else w.f = f;
    w.el.querySelector("time")!.textContent = `${Math.min(FAULT_MS / 1000, Math.ceil((f.at + FAULT_MS - now) / 1000))} s`;
  }
  const intrusion = renderIntrusion(now);
  $("calm").hidden = live.length > 0 || intrusion;
  pill("p-count", live.length ? "bad" : "", live.length ? `${live.length} panne${live.length > 1 ? "s" : ""}` : "aucune panne");
}

store.watch((s) => {
  world = s;
  render();
});
setInterval(render, 1000);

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
