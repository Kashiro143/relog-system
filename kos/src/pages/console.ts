import "../theme.css";
import { requireMember, blockPage } from "../auth";
import { quandJePilote } from "../app/moteurLive";
import { serverNow } from "../relog/serverTime";
import { appUrl } from "../appUrl";
import {
  clearMission,
  launch,
  patchMission,
  resetBoard,
  saveDisplay,
  setBanned,
  watchAll,
  writeBoard,
  writeFeedback,
  writePts,
  writeResults,
  type ConsoleAll,
} from "../console/data";
import {
  CODE_LEN,
  CRACK_PLAY,
  CRACK_WIN,
  DEFAULT_DISPLAY,
  LIMITS,
  MOODS,
  SYMBOLS,
  TYPE_LABEL,
  agentLabel,
  agentNumber,
  bestClues,
  buildBoard,
  clock,
  countActive,
  displayName,
  feedbackString,
  missionId,
  moodCounts,
  parseFeedback,
  parseQuiz,
  quizPoints,
  randomCode,
  splitHistory,
  tapTotal,
  voteCounts,
  type Clue,
  type Display,
  type Mission,
  type MissionType,
  type Results,
} from "../console/model";
import { agentUrl, qrSvg } from "../console/qr";

// Dock de la Console agent : le membre lance les missions, et ce dock fait
// office de serveur (comptage des votes, correction du casse-code, points).

const member = await requireMember();
const me = member.actorId;
if (!me) {
  blockPage("Compte non relié", "Ton compte n'est lié à aucun membre Re:log.");
  throw new Error("no actor");
}
const actor: string = me;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const val = (id: string) => $<HTMLInputElement>(id).value.trim();
const num = (id: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(val(id)) || 0)));
const STORE = "kos.console.";
const load = (k: string) => {
  try {
    return localStorage.getItem(STORE + k);
  } catch {
    return null;
  }
};
const store = (k: string, v: string) => {
  try {
    localStorage.setItem(STORE + k, v);
  } catch {}
};

let all: ConsoleAll = {};
let display: Display = DEFAULT_DISPLAY;

function feedback(kind: "ok" | "err" | "", text: string) {
  const el = $("launch-fb");
  el.className = `feedback ${kind}`.trim();
  el.textContent = text;
}

// ---------- Lien, QR ----------

const link = agentUrl(actor);
$<HTMLAnchorElement>("disp-link").href = appUrl("disposition.html");
$<HTMLInputElement>("link").value = link;
$("qr").innerHTML = qrSvg(link);
$("copy").addEventListener("click", async () => {
  const b = $("copy");
  try {
    await navigator.clipboard.writeText(link);
    b.textContent = "Copié ✓";
  } catch {
    $<HTMLInputElement>("link").select();
    b.textContent = "Ctrl+C";
  }
  setTimeout(() => (b.textContent = "Copier"), 1500);
});

// ---------- Overlay ----------

function seg(id: string, current: string, onPick: (v: string) => void) {
  const box = $(id);
  box.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
    b.classList.toggle("on", b.dataset.v === current);
    b.onclick = () => onPick(b.dataset.v!);
  });
}
function renderDisplay() {
  seg("seg-qr", display.qr ? "1" : "0", (v) => saveDisplay(actor, { qr: v === "1" }));
  seg("seg-panel", display.panel ? "1" : "0", (v) => saveDisplay(actor, { panel: v === "1" }));
}

// ---------- Formulaires ----------

let tab: MissionType = (load("tab") as MissionType) || "vote";
function renderTabs() {
  document.querySelectorAll<HTMLButtonElement>("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
  document.querySelectorAll<HTMLFormElement>("form[data-f]").forEach((f) => (f.hidden = f.dataset.f !== tab));
}
$("tabs").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-t]");
  if (!b) return;
  tab = b.dataset.t as MissionType;
  store("tab", tab);
  renderTabs();
});

// Les champs sont gardés dans ce navigateur d'un live à l'autre.
for (const id of ["v-title", "v-opts", "v-dur", "v-live", "q-lines", "q-dur", "g-title", "g-goal", "g-dur", "g-reward", "c-title", "c-dur"]) {
  const el = $<HTMLInputElement>(id);
  const saved = load(id);
  if (saved !== null) el.value = saved;
  el.addEventListener("input", () => {
    store(id, el.value);
    if (id === "q-lines") renderQuizPos();
  });
}

let crackCode = randomCode();
function renderCode() {
  $("c-code").innerHTML = [...crackCode].map((d) => `<span style="--c:${SYMBOLS[+d].c}">${SYMBOLS[+d].s}</span>`).join("");
}
$("c-new").addEventListener("click", () => {
  crackCode = randomCode();
  renderCode();
});

let quizIdx = Number(load("q-idx")) || 0;
function renderQuizPos() {
  const qs = parseQuiz($<HTMLTextAreaElement>("q-lines").value);
  if (quizIdx >= qs.length) quizIdx = 0;
  $("q-pos").textContent = qs.length ? `Question ${quizIdx + 1} sur ${qs.length} : « ${qs[quizIdx].title} »` : "Aucune question valide (il faut au moins 2 réponses).";
  $<HTMLButtonElement>("q-go").textContent = qs.length ? `Lancer la question ${quizIdx + 1}` : "Lancer la question";
}
$("q-reset").addEventListener("click", () => {
  quizIdx = 0;
  store("q-idx", "0");
  renderQuizPos();
});

const endsIn = (sec: number) => (sec > 0 ? serverNow() + sec * 1000 : undefined);

async function start(m: Omit<Mission, "startedAt" | "state">, secret: { correct?: number; code?: string }) {
  if (all.mission?.state === "live" && !confirm("Une mission est en cours. La remplacer ?")) return false;
  const clean = Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined && v !== "")) as Omit<Mission, "startedAt" | "state">;
  try {
    await launch(actor, clean, secret);
    feedback("ok", `${TYPE_LABEL[m.type]} lancé ✓`);
    return true;
  } catch (err) {
    feedback("err", `Lancement refusé : ${(err as Error).message}`);
    return false;
  }
}

document.querySelectorAll<HTMLFormElement>("form[data-f]").forEach((form) =>
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const type = form.dataset.f as MissionType;
    const id = missionId();
    if (type === "vote") {
      const options = $<HTMLTextAreaElement>("v-opts")
        .value.split(/\r?\n/)
        .map((o) => o.trim().slice(0, LIMITS.option))
        .filter(Boolean)
        .slice(0, LIMITS.options);
      const title = val("v-title").slice(0, LIMITS.title);
      if (!title || options.length < 2) return feedback("err", "Il faut une question et au moins 2 choix.");
      await start({ id, type, title, options, live: val("v-live") === "1", endsAt: endsIn(num("v-dur", 0, 3600)) }, {});
    } else if (type === "quiz") {
      const qs = parseQuiz($<HTMLTextAreaElement>("q-lines").value);
      const q = qs[quizIdx];
      if (!q) return feedback("err", "Aucune question valide.");
      if (await start({ id, type, title: q.title, options: q.options, endsAt: endsIn(num("q-dur", 5, 600)) }, { correct: q.correct })) {
        quizIdx = (quizIdx + 1) % qs.length;
        store("q-idx", String(quizIdx));
        renderQuizPos();
      }
    } else if (type === "gauge") {
      const title = val("g-title").slice(0, LIMITS.title) || "Remplissez la jauge !";
      await start({ id, type, title, goal: num("g-goal", LIMITS.goalMin, LIMITS.goalMax), reward: val("g-reward").slice(0, LIMITS.reward), endsAt: endsIn(num("g-dur", 0, 3600)) }, {});
    } else {
      const title = val("c-title").slice(0, LIMITS.title) || "Cassez le code";
      if (await start({ id, type, title, endsAt: endsIn(num("c-dur", 0, 3600)) }, { code: crackCode })) {
        crackCode = randomCode();
        renderCode();
      }
    }
  }),
);

// ---------- Le dock fait office de serveur ----------

const written = new Map<string, string>();
/** N'écrit que si la valeur a changé (plusieurs docks ouverts écrivent la même chose). */
async function once(key: string, value: unknown, write: () => Promise<unknown>) {
  const j = JSON.stringify(value);
  if (written.get(key) === j) return;
  written.set(key, j);
  try {
    await write();
  } catch {
    written.delete(key);
  }
}

const closing = new Set<string>();
/** Cette page a la main : elle seule compte et corrige. */
let pilote = false;

function crackState(m: Mission) {
  const code = all.secret?.mid === m.id ? all.secret.code : undefined;
  const guesses = all.guesses?.[m.id] ?? {};
  const clues: Clue[] = [];
  let total = 0;
  let solver: { uid: string; at: number } | null = null;
  for (const [uid, g] of Object.entries(guesses)) {
    if (!g?.h || all.banned?.[uid]) continue;
    const hist = splitHistory(g.h);
    total += hist.length;
    if (!code) continue;
    const fb = parseFeedback(feedbackString(code, g.h));
    hist.forEach((guess, i) => clues.push({ g: guess, ...fb[i] }));
    if (fb.some((f) => f.b === CODE_LEN) && (!solver || g.at < solver.at)) solver = { uid, at: g.at };
  }
  return { code, guesses, clues, total, solver };
}

async function close(m: Mission, extra: Partial<Mission> = {}) {
  if (closing.has(m.id)) return;
  closing.add(m.id);
  const patch: Partial<Mission> = { state: "closed", ...extra };
  if (m.type === "vote" || m.type === "quiz") {
    const answers = all.answers?.[m.id] ?? {};
    const counts = voteCounts(answers, m.options?.length ?? 0);
    await writeResults(actor, { mid: m.id, total: Object.keys(answers).length, counts }).catch(() => {});
    if (m.type === "quiz" && all.secret?.mid === m.id && all.secret.correct !== undefined) {
      const correct = all.secret.correct;
      patch.correct = correct;
      const pts: Record<string, number> = {};
      for (const [uid, a] of Object.entries(answers)) if (a.c === correct && !all.banned?.[uid]) pts[uid] = quizPoints(a.at, m.startedAt, m.endsAt);
      if (Object.keys(pts).length) await writePts(actor, m.id, pts).catch(() => {});
    }
  }
  if (m.type === "crack") {
    const s = crackState(m);
    if (s.code) patch.code = s.code;
    const pts: Record<string, number> = {};
    for (const uid of Object.keys(s.guesses)) if (!all.banned?.[uid]) pts[uid] = CRACK_PLAY;
    const win = extra.winner ? s.solver : null;
    if (win) pts[win.uid] = CRACK_WIN;
    if (Object.keys(pts).length) await writePts(actor, m.id, pts).catch(() => {});
  }
  await patchMission(actor, patch).catch((err) => feedback("err", `Clôture refusée : ${(err as Error).message}`));
}

async function serve() {
  if (!pilote) return;
  const m = all.mission;
  // Classement (toutes missions).
  const board = buildBoard(all.pts ?? {}, all.agents ?? {}, all.banned ?? {});
  void once("board", board, () => writeBoard(actor, board));
  if (!m || m.state !== "live") return;
  if (m.endsAt && serverNow() >= m.endsAt) return close(m);

  if (m.type === "vote" || m.type === "quiz") {
    const answers = all.answers?.[m.id] ?? {};
    const r: Results = { mid: m.id, total: Object.keys(answers).length };
    if (m.type === "vote" && m.live) r.counts = voteCounts(answers, m.options?.length ?? 0);
    void once("results", r, () => writeResults(actor, r));
  } else if (m.type === "gauge") {
    if (tapTotal(all.taps?.[m.id] ?? {}) >= (m.goal ?? Infinity)) return close(m, { done: true });
  } else if (m.type === "crack") {
    const s = crackState(m);
    if (!s.code) return;
    for (const [uid, g] of Object.entries(s.guesses)) {
      if (!g?.h) continue;
      const f = feedbackString(s.code, g.h);
      if (all.feedback?.[m.id]?.[uid] !== f) void once(`fb/${m.id}/${uid}`, f, () => writeFeedback(actor, m.id, uid, f));
    }
    const r: Results = { mid: m.id, total: s.total, best: bestClues(s.clues) };
    void once("results", r, () => writeResults(actor, r));
    if (s.solver) {
      const a = all.agents?.[s.solver.uid];
      return close(m, { winner: { name: a?.name ?? "", num: a?.num ?? agentNumber(s.solver.uid) } });
    }
  }
}

// ---------- Affichage du dock ----------

function pegs(b: number, w: number) {
  return `<span class="pegs">${Array.from({ length: CODE_LEN }, (_, i) => `<i class="${i < b ? "b" : i < b + w ? "w" : ""}"></i>`).join("")}</span>`;
}
const sym = (d: string) => `<span class="s" style="--c:${SYMBOLS[+d]?.c ?? "#fff"}">${SYMBOLS[+d]?.s ?? "?"}</span>`;

function renderLive() {
  const m = all.mission;
  const box = $("live");
  if (!m) {
    box.innerHTML = `<p class="hint" style="margin:0">Aucune mission. Lance-en une ci-dessous : elle apparaît sur l'overlay et sur le téléphone des agents.</p>`;
    return;
  }
  const now = serverNow();
  const live = m.state === "live";
  let body = "";
  if (m.type === "vote" || m.type === "quiz") {
    const answers = all.answers?.[m.id] ?? {};
    const counts = voteCounts(answers, m.options?.length ?? 0);
    const sum = Object.keys(answers).length;
    const correct = all.secret?.mid === m.id ? all.secret.correct : m.correct;
    body = `<div class="res">${(m.options ?? [])
      .map((o, i) => {
        const pct = sum ? Math.round((counts[i] / sum) * 100) : 0;
        return `<div class="${m.type === "quiz" && correct === i ? "ok" : ""}"><i style="width:${pct}%"></i><span>${String.fromCharCode(65 + i)}. ${esc(o)}</span><em>${counts[i]} · ${pct}%</em></div>`;
      })
      .join("")}</div>`;
    if (m.type === "vote" && !m.live && live) body += `<p class="hint" style="margin:0">Résultats cachés sur l'overlay jusqu'à la fin.</p>`;
  } else if (m.type === "gauge") {
    const sum = tapTotal(all.taps?.[m.id] ?? {});
    const goal = m.goal ?? 100;
    body = `<div class="bar"><div style="width:${Math.min(100, (sum / goal) * 100)}%"></div><b>${sum} / ${goal}</b></div>${m.reward ? `<p class="hint" style="margin:0">Récompense : ${esc(m.reward)}${m.done ? " · <b style='color:var(--status-online)'>ATTEINTE</b>" : ""}</p>` : ""}`;
  } else {
    const s = crackState(m);
    const best = bestClues(s.clues, 5);
    body = `<div class="code">Code : ${[...(s.code ?? m.code ?? "????")].map((d) => `<span style="--c:${SYMBOLS[+d]?.c ?? "#fff"}">${SYMBOLS[+d]?.s ?? "?"}</span>`).join("")}</div>
      ${best.map((c) => `<div class="clue">${[...c.g].map(sym).join("")}${pegs(c.b, c.w)}</div>`).join("")}
      ${m.winner ? `<p style="margin:0;color:var(--status-online);font-weight:700">Cassé par ${esc(displayName(m.winner))}</p>` : ""}`;
  }
  const answered =
    m.type === "gauge"
      ? Object.keys(all.taps?.[m.id] ?? {}).length
      : m.type === "crack"
        ? Object.keys(all.guesses?.[m.id] ?? {}).length
        : Object.keys(all.answers?.[m.id] ?? {}).length;
  box.innerHTML = `
    <div class="state${live ? "" : " end"}">${live ? "● EN COURS" : "TERMINÉE"}</div>
    <div class="q">${esc(m.title)}</div>
    <div class="meta"><span>${TYPE_LABEL[m.type]}</span><span><b>${answered}</b> participant${answered > 1 ? "s" : ""}</span>${live && m.endsAt ? `<span>reste <b id="m-clock">${clock(m.endsAt - now)}</b></span>` : ""}${live && !m.endsAt ? "<span>sans limite de temps</span>" : ""}</div>
    ${body}
    <div class="btn-row">${live ? `<button class="primary btn-sm" id="m-stop">${m.type === "quiz" ? "Révéler la réponse" : m.type === "crack" ? "Arrêter et révéler" : "Arrêter"}</button>` : ""}<button class="btn-sm push" id="m-clear">Retirer de l'écran</button></div>`;
  $("m-stop")?.addEventListener("click", () => close(m));
  $("m-clear").addEventListener("click", () => {
    if (live && !confirm("La mission est en cours : la retirer sans résultat ?")) return;
    clearMission(actor);
  });
}

function renderAgents() {
  const now = serverNow();
  const nodes = all.nodes ?? {};
  const agents = all.agents ?? {};
  const banned = all.banned ?? {};
  const pts = all.pts ?? {};
  const total = (uid: string) => Object.values(pts[uid] ?? {}).reduce((a, n) => a + n, 0);
  $("stats").innerHTML = `<span><b>${countActive(nodes, now)}</b>nœuds connectés</span><span><b>${Object.keys(agents).length}</b>agents avec pseudo</span><span><b>${Object.keys(banned).length}</b>écartés</span>`;
  const uids = [...new Set([...Object.keys(agents), ...Object.keys(banned)])];
  uids.sort((a, b) => total(b) - total(a) || (agents[a]?.name ?? "").localeCompare(agents[b]?.name ?? ""));
  $("agents").innerHTML = uids.length
    ? uids
        .map((uid) => {
          const a = agents[uid];
          const on = now - (nodes[uid] ?? 0) < 180000;
          const isBanned = !!banned[uid];
          return `<div class="agent"><span class="dot${on ? " on" : ""}" title="${on ? "connecté" : "absent"}"></span><span class="n">${agentLabel(a?.num ?? agentNumber(uid))}</span><span>${isBanned ? "<i>écarté</i>" : esc(a?.name ?? "")}</span><span class="p">${total(uid) || ""}</span><button class="btn-sm" data-ban="${uid}" data-on="${isBanned ? "0" : "1"}">${isBanned ? "Réintégrer" : "Écarter"}</button></div>`;
        })
        .join("")
    : `<p class="hint" style="margin:0">Aucun agent avec pseudo pour l'instant. Les agents anonymes sont comptés dans les nœuds.</p>`;
}
$("agents").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-ban]");
  if (!b) return;
  const on = b.dataset.on === "1";
  if (on && !confirm("Écarter cet agent ? Son pseudo et ses points sont effacés, et il ne peut plus participer.")) return;
  setBanned(actor, b.dataset.ban!, on);
});

function renderBoard() {
  const board = buildBoard(all.pts ?? {}, all.agents ?? {}, all.banned ?? {});
  $("board").innerHTML = board.length
    ? board.map((r, i) => `<div><span class="r">#${i + 1}</span><span>${esc(displayName(r))}</span><span class="p">${r.pts}</span></div>`).join("")
    : `<p class="hint" style="margin:0">Personne n'a encore marqué de points.</p>`;
}
$("reset-board").addEventListener("click", () => {
  if (confirm("Effacer tous les points du classement ?")) resetBoard(actor);
});

function renderMoods() {
  const c = moodCounts(all.mood ?? {}, serverNow());
  $("moods").innerHTML = MOODS.map((m, i) => `<span>${m.emoji} <b>${c[i]}</b></span>`).join("");
}

function renderAll() {
  renderLive();
  renderAgents();
  renderBoard();
  renderMoods();
}

watchAll(actor, (a) => {
  all = a;
  display = { ...DEFAULT_DISPLAY, ...(a.display ?? {}) };
  renderDisplay();
  renderAll();
  void serve();
});

quandJePilote(actor, "live", () => {
  pilote = true;
  void serve();
});

renderTabs();
renderCode();
renderQuizPos();
renderDisplay();
// Compte à rebours, clôture automatique, nœuds qui s'éteignent.
setInterval(() => {
  const c = document.getElementById("m-clock");
  if (c && all.mission?.endsAt) c.textContent = clock(all.mission.endsAt - serverNow());
  renderMoods();
  void serve();
}, 1000);
setInterval(renderAgents, 15000);
