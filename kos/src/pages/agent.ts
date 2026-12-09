import "../theme.css";
import { onAuthStateChanged, signInAnonymously, type User } from "firebase/auth";
import { ref, onValue, get } from "firebase/database";
import { auth, db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { watchActorTools } from "../toolsLive";
import {
  answer,
  forgetMe,
  ping,
  react,
  saveAgent,
  sendGuess,
  sendTaps,
  unping,
  watchBanned,
  watchBoard,
  watchMission,
  watchMood,
  watchMyAgent,
  watchMyAnswer,
  watchMyFeedback,
  watchMyGuess,
  watchMyPts,
  watchNodes,
  watchResults,
  watchTaps,
} from "../console/data";
import {
  CODE_LEN,
  HEARTBEAT,
  LIMITS,
  MOODS,
  SYMBOLS,
  TYPE_LABEL,
  agentLabel,
  agentNumber,
  cleanName,
  clock,
  countActive,
  displayName,
  moodCounts,
  parseFeedback,
  splitHistory,
  tapTotal,
  type Agent,
  type Answer,
  type BoardRow,
  type Guess,
  type Mission,
  type Results,
  type Tap,
} from "../console/model";

// Console agent : la page publique ouverte par le QR code du stream.
// Sans compte (connexion anonyme Firebase) : le téléphone devient une console.
// Par défaut c'est un miroir du live (les overlays sont invisibles sur l'app
// mobile de Twitch) ; on y vote, réagit et pirate avec le reste du chat.

const app = document.getElementById("app")!;
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const actor = new URLSearchParams(location.search).get("u") ?? "";
const SKIP_KEY = `kos.agent.anon.${actor}`;
const PING_KEY = `kos.agent.ping.${actor}`;

function stop(text: string) {
  document.getElementById("boot")!.innerHTML = text;
  throw new Error(text);
}

if (!/^[A-Za-z0-9_-]{1,40}$/.test(actor)) stop("Lien incomplet : scanne le QR code affiché sur le stream.");

const nameSnap = await get(ref(db, `registry/users/${actor}/name`)).catch(() => null);
const channel = (nameSnap?.val() as string | null) ?? null;
if (!channel) stop("Cette console n'existe pas (chaîne inconnue).");
document.getElementById("ch")!.innerHTML = `connecté à<br><b>${esc(channel!)}</b>`;
document.title = `K-OS // Console agent · ${channel}`;

function authReady(): Promise<User | null> {
  return new Promise((res) => {
    const off = onAuthStateChanged(auth, (u) => {
      off();
      res(u);
    });
  });
}

let user = await authReady();
if (!user) {
  try {
    user = (await signInAnonymously(auth)).user;
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    stop(
      code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation"
        ? "La console n'est pas encore ouverte : le streamer doit activer la connexion anonyme dans Firebase."
        : `Connexion impossible (${esc(code || "réseau")}). Recharge la page.`,
    );
  }
}
const uid = user!.uid;
const myNum = agentNumber(uid);

// ---------- Sections ----------

document.getElementById("boot")!.remove();
const section = (id: string, title?: string) => {
  const el = document.createElement("section");
  el.className = "card";
  el.id = id;
  if (title) el.dataset.title = title;
  app.appendChild(el);
  return el;
};
const idCard = section("id");
const missionCard = section("mission");
const moodCard = section("mood");
const pingCard = section("ping");
const protoCard = section("proto");
const boardCard = section("board");
const instCard = section("inst", "Instance");
instCard.hidden = true;
const privacyCard = section("privacy");

// ---------- État ----------

let banned = false;
let agent: Agent | null = null;
let editing = false;
let mission: Mission | null = null;
let results: Results | null = null;
let board: BoardRow[] = [];
let nodes: Record<string, number> = {};
let mood: Record<string, { r: number; at: number }> = {};
let myAnswer: Answer | null = null;
let myGuess: Guess | null = null;
let myFeedback: string | null = null;
let myPts: Record<string, number> = {};
let taps: Record<string, Tap> = {};
let stage: { phase?: string; ts?: number; who?: string; text?: string } | null = null;
let pinged = false;
let lastMood = -1;
let lastMoodAt = 0;
let draft = "";
let guessLockUntil = 0;
let error = "";

const isAnon = () => {
  try {
    return localStorage.getItem(SKIP_KEY) === "1";
  } catch {
    return false;
  }
};

function flash(msg: string) {
  error = msg;
  renderMission();
  setTimeout(() => {
    if (error === msg) {
      error = "";
      renderMission();
    }
  }, 4000);
}

async function safe(p: Promise<unknown>, msg = "Refusé par le réseau (trop rapide, ou mission fermée).") {
  try {
    await p;
    return true;
  } catch {
    flash(msg);
    return false;
  }
}

// ---------- Identité ----------

function renderId() {
  if (banned) {
    idCard.innerHTML = `<h2>Accès coupé</h2><p class="small">Le streamer a retiré cet agent de la console.</p>`;
    return;
  }
  if (!agent && (!isAnon() || editing)) {
    idCard.innerHTML = `
      <h2>Ton identité d'agent</h2>
      <form class="row" id="name-form"><input id="name" maxlength="${LIMITS.name}" placeholder="Ton pseudo (ex. ton pseudo Twitch)" autocomplete="nickname" aria-label="Pseudo" /><button class="primary btn-sm">Valider</button></form>
      <p class="small">Le pseudo sert au classement (quiz, casse-code). Les votes, les réactions et le « je suis là » restent anonymes. <a href="#" id="skip">Rester anonyme</a></p>`;
    return;
  }
  idCard.innerHTML = `
    <div class="id"><span class="num">${agentLabel(agent?.num ?? myNum)}</span><span class="name">${agent ? esc(agent.name) : "anonyme"}</span><button class="btn-sm edit" id="edit">${agent ? "Modifier" : "Choisir un pseudo"}</button></div>`;
}

idCard.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = cleanName((document.getElementById("name") as HTMLInputElement).value);
  if (name.length < 2) return;
  editing = false;
  try {
    localStorage.removeItem(SKIP_KEY);
  } catch {}
  await safe(saveAgent(actor, uid, name, myNum), "Pseudo refusé.");
});
idCard.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "skip") {
    e.preventDefault();
    try {
      localStorage.setItem(SKIP_KEY, "1");
    } catch {}
    renderId();
  }
  if (t.id === "edit") {
    editing = true;
    agent = null;
    renderId();
    const input = document.getElementById("name") as HTMLInputElement | null;
    input?.focus();
  }
});

// ---------- Mission ----------

const missionOpen = () => !!mission && mission.state === "live" && (!mission.endsAt || serverNow() < mission.endsAt) && !banned;
let missionKey = "";

function pegs(b: number, w: number) {
  return `<span class="pegs">${Array.from({ length: CODE_LEN }, (_, i) => `<i class="${i < b ? "b" : i < b + w ? "w" : ""}"></i>`).join("")}</span>`;
}
const sym = (d: string) => {
  const s = SYMBOLS[Number(d)] ?? { s: "?", c: "#fff" };
  return `<span class="s" style="--c:${s.c}">${s.s}</span>`;
};

function gaugeBar(m: Mission) {
  const goal = m.goal ?? 100;
  const sum = tapTotal(taps) + pendingTaps;
  const pct = Math.min(100, Math.round((sum / goal) * 100));
  const done = m.done || sum >= goal;
  return `<div class="bar${done ? " done" : ""}"><div style="width:${pct}%"></div><b>${Math.min(sum, goal)} / ${goal}</b></div>`;
}

function missionBody(m: Mission): string {
  const open = missionOpen();
  const r = results?.mid === m.id ? results : null;
  if (m.type === "vote" || m.type === "quiz") {
    const counts = r?.counts;
    const sum = counts ? Object.values(counts).reduce((a, n) => a + n, 0) : 0;
    const mine = myAnswer?.c;
    const locked = m.type === "quiz" && myAnswer !== null;
    const opts = (m.options ?? [])
      .map((o, i) => {
        const pct = counts && sum ? Math.round(((counts[i] ?? 0) / sum) * 100) : 0;
        const cls = ["opt", mine === i ? "mine" : "", m.correct === i ? "ok" : "", m.correct !== undefined && mine === i && m.correct !== i ? "ko" : ""].filter(Boolean).join(" ");
        return `<button class="${cls}" data-c="${i}"${!open || locked ? " disabled" : ""}><span class="fill" style="width:${pct}%"></span><span>${String.fromCharCode(65 + i)}. ${esc(o)}</span>${counts ? `<em>${pct}%</em>` : ""}</button>`;
      })
      .join("");
    let note = "";
    if (m.type === "vote") note = mine !== undefined ? (open ? "Vote enregistré, anonyme. Tu peux encore changer." : "Ton vote a compté.") : open ? "Ton vote est anonyme : aucun pseudo n'apparaît." : "";
    else if (m.correct !== undefined) {
      const pts = myPts[m.id];
      note = mine === undefined ? "Pas de réponse." : mine === m.correct ? `<span class="note ok">Bonne réponse ! +${pts ?? "…"} pts</span>` : `<span class="note bad">Raté.</span>`;
    } else note = locked ? "Réponse verrouillée. Résultat à la fin." : open ? "Une seule réponse : la vitesse rapporte des points." : "";
    return `<div class="opts">${opts}</div><div class="note">${note}</div>`;
  }
  if (m.type === "gauge") {
    return `<div id="gauge">${gaugeBar(m)}</div>${m.reward ? `<div class="note">Récompense de groupe : ${esc(m.reward)}</div>` : ""}<button class="tap" id="tap"${open ? "" : " disabled"}>${open ? "TAPOTE ICI" : "TERMINÉ"}</button>`;
  }
  // Casse-code
  const hist = splitHistory(myGuess?.h ?? "");
  const fb = parseFeedback(myFeedback);
  const solved = fb.some((f) => f.b === CODE_LEN);
  const left = LIMITS.guessMax - hist.length;
  const wait = Math.max(0, guessLockUntil - Date.now());
  const slots = Array.from({ length: CODE_LEN }, (_, i) => {
    const d = (m.code && !open ? m.code : draft)[i];
    const s = d !== undefined ? SYMBOLS[Number(d)] : null;
    return `<span style="--c:${s?.c ?? "var(--text-faint)"}">${s?.s ?? "·"}</span>`;
  }).join("");
  const pad = SYMBOLS.map((s, i) => `<button data-s="${i}" style="--c:${s.c}" aria-label="Symbole ${i + 1}"${open && !solved ? "" : " disabled"}>${s.s}</button>`).join("");
  const mine = hist
    .map((g, i) => `<div class="clue"><span class="k">${i + 1}</span>${[...g].map(sym).join("")}${fb[i] ? pegs(fb[i].b, fb[i].w) : `<span class="pegs" style="font-size:12px">analyse…</span>`}</div>`)
    .reverse()
    .join("");
  const best = (r?.best ?? []).map((c) => `<div class="clue">${[...c.g].map(sym).join("")}${pegs(c.b, c.w)}</div>`).join("");
  const status = m.winner
    ? `<div class="note ok">Code cassé par ${esc(displayName(m.winner))}${solved ? " : c'est toi !" : ""}</div>`
    : !open && m.state === "closed"
      ? `<div class="note bad">Mission terminée, code non cassé.</div>`
      : "";
  return `
    <div class="slots">${slots}</div>
    ${open && !solved ? `<div class="pad">${pad}</div>
    <div class="acts"><button class="btn-sm" id="del"${draft ? "" : " disabled"}>Effacer</button><button class="primary btn-sm" id="send"${draft.length === CODE_LEN && wait === 0 && left > 0 ? "" : " disabled"}>${wait ? `Recharge ${Math.ceil(wait / 1000)} s` : left > 0 ? "Envoyer" : "Plus d'essais"}</button></div>
    <div class="legend">Retour : <i style="background:var(--status-online)"></i>bien placé <i style="background:var(--warn)"></i>bon symbole, mauvaise place · ${left} essai${left > 1 ? "s" : ""} restant${left > 1 ? "s" : ""}</div>` : ""}
    ${status}
    ${best ? `<div class="sub">MEILLEURS INDICES DU CHAT</div><div class="hist">${best}</div>` : ""}
    ${mine ? `<div class="sub">TES ESSAIS</div><div class="hist">${mine}</div>` : ""}`;
}

function renderMission() {
  if (!mission) {
    missionKey = "";
    missionCard.innerHTML = `<h2>Mission</h2><p class="small">Aucune mission pour l'instant. Garde la page ouverte : elle s'affiche ici dès que ${esc(channel!)} en lance une.</p>`;
    return;
  }
  const m = mission;
  const open = missionOpen();
  const left = m.endsAt ? m.endsAt - serverNow() : null;
  missionKey = `${m.id}:${m.state}:${open}`;
  missionCard.innerHTML = `
    <div class="ban${open ? "" : " end"}">${open ? "PIRATAGE COLLECTIF EN COURS" : "MISSION TERMINÉE"}</div>
    <div class="mmeta"><span>${TYPE_LABEL[m.type]}</span>${open && left !== null ? `<span class="t${left < 10000 ? " low" : ""}" id="clock">${clock(left)}</span>` : ""}</div>
    <div class="q">${esc(m.title)}</div>
    ${missionBody(m)}
    ${error ? `<p class="err">${esc(error)}</p>` : ""}`;
}

/** Mise à jour légère (compte à rebours, jauge) sans reconstruire les boutons. */
function tick() {
  if (!mission) return;
  const open = missionOpen();
  if (`${mission.id}:${mission.state}:${open}` !== missionKey) return renderMission();
  const c = document.getElementById("clock");
  if (c && mission.endsAt) {
    const left = mission.endsAt - serverNow();
    c.textContent = clock(left);
    c.classList.toggle("low", left < 10000);
  }
  if (mission.type === "crack" && guessLockUntil && Date.now() < guessLockUntil + 1000) renderMission();
}

missionCard.addEventListener("click", async (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("button");
  if (!t || !mission || !missionOpen()) return;
  const m = mission;
  if (t.dataset.c !== undefined) {
    const c = Number(t.dataset.c);
    if (m.type === "quiz" && myAnswer) return;
    autoPing();
    myAnswer = { c, at: serverNow() };
    renderMission();
    if (!(await safe(answer(actor, m.id, uid, c)))) myAnswer = null;
    return;
  }
  if (t.dataset.s !== undefined && draft.length < CODE_LEN) {
    draft += t.dataset.s;
    return renderMission();
  }
  if (t.id === "del") {
    draft = draft.slice(0, -1);
    return renderMission();
  }
  if (t.id === "send" && draft.length === CODE_LEN) {
    autoPing();
    const g = draft;
    draft = "";
    guessLockUntil = Date.now() + LIMITS.guessEvery + 300;
    renderMission();
    await safe(sendGuess(actor, m.id, uid, myGuess, g));
  }
});

// Jauge : les taps sont regroupés (8 au plus par envoi, un envoi toutes les 600 ms).
let pendingTaps = 0;
let sending = false;
let lastSent = 0;
missionCard.addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement).id !== "tap" || !mission || mission.type !== "gauge" || !missionOpen()) return;
  e.preventDefault();
  autoPing();
  pendingTaps++;
  const g = document.getElementById("gauge");
  if (g) g.innerHTML = gaugeBar(mission);
  navigator.vibrate?.(8);
});
setInterval(async () => {
  // Marge de 200 ms sur la règle : le réseau peut rapprocher deux envois.
  if (!pendingTaps || sending || !mission || mission.type !== "gauge" || Date.now() - lastSent < LIMITS.tapEvery + 200) return;
  const mid = mission.id;
  const add = Math.min(pendingTaps, LIMITS.tapBatch);
  const n = (taps[uid]?.n ?? 0) + add;
  sending = true;
  lastSent = Date.now();
  pendingTaps -= add;
  try {
    await sendTaps(actor, mid, uid, n);
  } catch {
    pendingTaps = 0;
  } finally {
    sending = false;
  }
}, 120);

// ---------- Humeur ----------

function renderMood() {
  const counts = moodCounts(mood, serverNow());
  moodCard.innerHTML = `<h2>Humeur du chat</h2><div class="moods">${MOODS.map(
    (m, i) => `<button data-m="${i}" class="${lastMood === i && Date.now() - lastMoodAt < 60000 ? "mine" : ""}" aria-label="${m.label}"${banned ? " disabled" : ""}><b>${m.emoji}</b>${counts[i]}</button>`,
  ).join("")}</div><p class="small">Un tap, anonyme. Compté pendant une minute sur le stream.</p>`;
}
moodCard.addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-m]");
  if (!b || banned || Date.now() - lastMoodAt < LIMITS.moodEvery + 100) return;
  lastMood = Number(b.dataset.m);
  lastMoodAt = Date.now();
  autoPing();
  renderMood();
  await safe(react(actor, uid, lastMood), "Doucement : une réaction par seconde.");
});

// ---------- Je suis là ----------

function renderPing() {
  const n = countActive(nodes, serverNow());
  pingCard.className = `card ping${pinged ? " on" : ""}`;
  pingCard.innerHTML = `<span class="dot" aria-hidden="true"></span><p>${pinged ? n > 1 ? `<b>Nœud connecté.</b> Tu es compté parmi les <b>${n}</b> nœuds, sans parler.` : `<b>Nœud connecté.</b> Tu es compté, sans parler.` : `<b>${n}</b> nœud${n > 1 ? "s" : ""} connecté${n > 1 ? "s" : ""}. Signale-toi sans écrire dans le chat.`}</p><button class="${pinged ? "btn-sm" : "primary btn-sm"}" id="ping"${banned ? " disabled" : ""}>${pinged ? "Me déconnecter" : "Je suis là"}</button>`;
}
async function doPing() {
  pinged = true;
  try {
    localStorage.setItem(PING_KEY, "1");
  } catch {}
  renderPing();
  if (!(await safe(ping(actor, uid)))) pinged = false;
}
function autoPing() {
  if (!pinged && !banned) void doPing();
}
pingCard.addEventListener("click", async (e) => {
  if ((e.target as HTMLElement).id !== "ping") return;
  if (pinged) {
    pinged = false;
    try {
      localStorage.removeItem(PING_KEY);
    } catch {}
    renderPing();
    await unping(actor, uid).catch(() => {});
  } else await doPing();
});
setInterval(() => {
  if (pinged && !banned && document.visibilityState === "visible") ping(actor, uid).catch(() => {});
}, HEARTBEAT);
document.addEventListener("visibilitychange", () => {
  if (pinged && document.visibilityState === "visible") ping(actor, uid).catch(() => {});
});

// ---------- Protocole en cours (miroir de la scène) ----------

function renderProto() {
  const live = stage && stage.phase && stage.phase !== "idle" && stage.phase !== "out" && stage.ts && serverNow() - stage.ts < 120000;
  protoCard.hidden = !live;
  if (!live) return;
  protoCard.innerHTML = `<h2>Sur le stream</h2><div class="proto"><b>PROTOCOLE EN COURS</b>${stage!.who ? ` · déclenché par ${esc(stage!.who)}` : ""}${stage!.text ? `<p class="small">« ${esc(stage!.text)} »</p>` : ""}</div>`;
}

// ---------- Classement ----------

function renderBoard() {
  boardCard.hidden = !board.length;
  if (!board.length) return;
  const total = Object.values(myPts).reduce((a, n) => a + n, 0);
  boardCard.innerHTML = `<h2>Classement</h2><div class="board">${board
    .slice(0, 10)
    .map((r, i) => `<div class="${r.num === (agent?.num ?? myNum) && total === r.pts ? "me" : ""}"><span class="r">#${i + 1}</span><span>${esc(displayName(r))}</span><span class="p">${r.pts}</span></div>`)
    .join("")}</div>${total ? `<p class="small">Toi : ${total} pts.</p>` : ""}`;
}

// ---------- Instances (outil du streamer, s'il l'a allumé) ----------

watchActorTools(actor, (active) => {
  instCard.hidden = !active("instances");
  instCard.innerHTML = `<h2>Instance</h2><p class="small">Paie une récompense de points de chaîne et prends la main sur le live pendant un moment : projectiles, GIF, clip.</p><div class="btn-row" style="margin-top:8px"><a class="btn btn-sm" href="instance.html?u=${encodeURIComponent(actor)}">🎟 Ouvrir mon instance</a></div>`;
});

// ---------- Vie privée ----------

function renderPrivacy() {
  privacyCard.innerHTML = `
    <details>
      <summary>Ce qui est enregistré</summary>
      <ul>
        <li>Un identifiant anonyme créé par Firebase pour ce navigateur. Pas d'adresse e-mail, pas de compte Twitch.</li>
        <li>Ton pseudo d'agent, si tu en choisis un : lu par ${esc(channel!)}, affiché au classement.</li>
        <li>Ton « je suis là » (l'heure du dernier signal) et ta dernière réaction : comptés anonymement.</li>
        <li>Tes votes, réponses et essais de la mission en cours. Ils ne sont jamais affichés avec ton pseudo. Le dock du streamer les reçoit pour faire les totaux.</li>
        <li>Les réponses sont effacées à chaque nouvelle mission. Les points restent jusqu'à la remise à zéro du classement.</li>
        <li>« Me retirer » efface tout de suite pseudo, présence, réactions et points. Seule une réponse à un quiz ou un casse-code en cours attend la fin de la mission.</li>
      </ul>
    </details>
    <div class="btn-row" style="margin-top:10px"><button class="btn-sm btn-danger" id="forget">Me retirer et tout effacer</button></div>`;
}
privacyCard.addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  if (t.id !== "forget") return;
  if (!confirm("Effacer ton pseudo, ta présence, tes réactions, tes réponses et tes points sur cette console ?")) return;
  (t as HTMLButtonElement).disabled = true;
  try {
    const res = await forgetMe(actor, uid, mission?.id ?? null);
    try {
      localStorage.removeItem(SKIP_KEY);
      localStorage.removeItem(PING_KEY);
    } catch {}
    const wasAnon = !!auth.currentUser?.isAnonymous;
    if (wasAnon) await auth.currentUser!.delete().catch(() => auth.signOut());
    const kept = res === "kept-live" ? "<p>Ta réponse à la mission en cours sera effacée au lancement de la suivante.</p>" : "";
    app.innerHTML = `<div class="center"><p>C'est effacé.${wasAnon ? " Ton identifiant anonyme a été supprimé." : ""}</p>${kept}<p><a href="${esc(location.href)}">Revenir comme nouvel agent</a></p></div>`;
  } catch {
    (t as HTMLButtonElement).disabled = false;
    alert("Effacement incomplet : réessaie.");
  }
});

// ---------- Abonnements ----------

let stopMine: (() => void)[] = [];
let mineMid = "";
function watchMine(m: Mission | null) {
  if ((m?.id ?? "") === mineMid) return;
  stopMine.forEach((f) => f());
  stopMine = [];
  mineMid = m?.id ?? "";
  myAnswer = null;
  myGuess = null;
  myFeedback = null;
  taps = {};
  pendingTaps = 0;
  draft = "";
  if (!m) return;
  if (m.type === "vote" || m.type === "quiz")
    stopMine.push(
      watchMyAnswer(actor, m.id, uid, (a) => {
        myAnswer = a;
        renderMission();
      }),
    );
  if (m.type === "crack") {
    stopMine.push(
      watchMyGuess(actor, m.id, uid, (g) => {
        myGuess = g;
        renderMission();
      }),
      watchMyFeedback(actor, m.id, uid, (f) => {
        myFeedback = f;
        renderMission();
      }),
    );
  }
  if (m.type === "gauge")
    stopMine.push(
      watchTaps(actor, m.id, (t) => {
        taps = t;
        const g = document.getElementById("gauge");
        if (g && mission) g.innerHTML = gaugeBar(mission);
        else renderMission();
      }),
    );
}

watchBanned(actor, uid, (b) => {
  banned = b;
  if (b) pinged = false;
  renderId();
  renderMission();
  renderMood();
  renderPing();
});
watchMyAgent(actor, uid, (a) => {
  if (!editing) agent = a;
  renderId();
});
watchMission(actor, (m) => {
  mission = m;
  watchMine(m);
  renderMission();
});
watchResults(actor, (r) => {
  results = r;
  renderMission();
});
watchBoard(actor, (b) => {
  board = b;
  renderBoard();
});
watchMyPts(actor, uid, (p) => {
  myPts = p;
  renderBoard();
  renderMission();
});
watchNodes(actor, (n) => {
  nodes = n;
  renderPing();
});
watchMood(actor, (m) => {
  mood = m;
  renderMood();
});
onValue(ref(db, `relog/stage/${actor}`), (s) => {
  stage = s.val();
  renderProto();
});

renderId();
renderMission();
renderMood();
renderPing();
renderProto();
renderBoard();
renderPrivacy();
try {
  if (localStorage.getItem(PING_KEY) === "1") void doPing();
} catch {}
setInterval(tick, 500);
setInterval(() => {
  renderMood();
  renderPing();
  renderProto();
}, 15000);
