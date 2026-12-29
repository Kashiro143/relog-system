import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { connectChat } from "../twitch/chat";
import { serverNow } from "../relog/serverTime";
import { watchBarre } from "../barre/data";
import { watchSoon } from "../soon/data";
import { DEFAULT_SOON, isJoinVisible, playlist, type SoonConfig } from "../soon/model";
import { PLUS_MS, formatLeft, freshLocal, markSeen, screenPhase, syncLocal, viewOf, type LocalLive, type ScreenPhase } from "../soon/clock";
import { TERMINAL_STYLE, mountTerminal } from "../soon/terminal";
import { INTRO_STYLE, startIntro, switchScene } from "../soon/intro";
import { createIntroSon } from "../soon/introSon";

// Source OBS « Starting soon » du K-OS : soon-ecran.html?u={membre}, 1920 × 1080,
// fond transparent (la vidéo de fond reste une source OBS en dessous).
// Starting soon → [READY] → intro → scène de jeu.
// ?demo=1 : aperçu sans Firebase ni chat (Lost Ark, LoL, Saitho, 30 s) ; &reset=1 efface sa mémoire.
// Le Stream Deck envoie les événements « kos-soon-go » et « kos-soon-plus » (obs-browser emit_event).

const q = new URLSearchParams(location.search);
const actorId = q.get("u") ?? "";
const demo = q.get("demo") === "1" || !actorId;
const now = () => (demo ? Date.now() : serverNow());

const STYLE = `
${TERMINAL_STYLE}
${INTRO_STYLE}
.st-count { position: absolute; right: 70px; bottom: 60px; text-align: right; font-family: "Courier New", monospace; font-weight: bold; color: #00ffff; text-shadow: 0 0 12px #00ffff; }
.st-count .l { font-size: 22px; letter-spacing: 6px; opacity: .85; }
.st-count .t { font-size: 84px; letter-spacing: 4px; }
.st-count.wait .t { font-size: 40px; animation: st-blink 1.4s steps(1) infinite; }
.st-joins { position: absolute; left: 60px; bottom: 60px; display: flex; flex-direction: column; gap: 6px; font-family: "Courier New", monospace; font-size: 24px; font-weight: bold; color: #bff; text-shadow: 0 0 10px #00ffff; }
.st-joins div { animation: st-jin .4s ease-out, st-jout .6s ease-in 9.4s forwards; }
.st-joins b { color: #fff; }
@keyframes st-jin { from { opacity: 0; transform: translateX(-30px); } }
@keyframes st-jout { to { opacity: 0; } }
`;
document.head.append(Object.assign(document.createElement("style"), { textContent: STYLE }));

const root = document.getElementById("soon")!;
const term = mountTerminal(root);
const count = document.createElement("div");
count.className = "st-count";
count.innerHTML = `<div class="l"></div><div class="t"></div>`;
const joins = document.createElement("div");
joins.className = "st-joins";
root.append(joins, count);

let cfg: SoonConfig = DEFAULT_SOON;
let program = { now: "", next: "" };
let loaded = false;
let lastCmd = -1;

// ---------- Mémoire du live (dans la source OBS elle-même) ----------
const MEM_KEY = `kos_soon_live_${demo ? "demo" : actorId}`;
if (demo && q.get("reset") === "1") localStorage.removeItem(MEM_KEY);
function readLocal(): LocalLive | null {
  try {
    return JSON.parse(localStorage.getItem(MEM_KEY) ?? "null");
  } catch {
    return null;
  }
}
// Relue telle quelle : elle n'est comparée au live qu'une fois la config chargée.
let local: LocalLive = readLocal() ?? freshLocal("");
const keep = () => localStorage.setItem(MEM_KEY, JSON.stringify(local));

// ---------- Arrivées du chat ----------
function join(user: string, login: string, broadcaster: boolean) {
  if (!loaded || phase !== "attente" || !isJoinVisible(login, broadcaster) || !markSeen(local, login)) return;
  keep();
  const d = document.createElement("div");
  const b = document.createElement("b");
  b.textContent = user;
  d.append("[CONNEXION] ", b, " rejoint le système");
  joins.append(d);
  while (joins.children.length > 5) joins.firstElementChild!.remove();
  setTimeout(() => d.remove(), 10_000);
}

// ---------- Déroulé ----------
let phase: ScreenPhase = "attente";
let running = false;

const lines = () => playlist(cfg, program.now, program.next, cfg.guest);
function startLoop() {
  if (running || phase !== "attente") return;
  running = true;
  term.run(lines, () => cfg.holdSeconds * 1000);
}

const son = createIntroSon();
// Hors d'OBS, le navigateur attend un clic avant le premier son.
if (!("obsstudio" in window)) addEventListener("pointerdown", () => son.unlock());

/** L'intro, puis le passage à la scène de jeu. */
async function afterLaunch(jeu: string, scene: string): Promise<void> {
  await startIntro(root, jeu, son);
  if (demo) return;
  if (!(await switchScene(scene))) console.warn("Starting soon : OBS n'a pas changé de scène. Dans la source, « Permissions de la page » doit être sur « Accès avancé à OBS ».");
}

async function launch() {
  phase = "lancement";
  local.launchedAt = now();
  keep();
  joins.replaceChildren();
  count.style.display = "none";
  await term.typeOnce("[READY] Kashiro_Virus injecté.\n[LANCEMENT] Initialisation du K-OS...");
  await new Promise((r) => setTimeout(r, 900));
  term.clear();
  await afterLaunch(program.now, cfg.gameScene);
  finish();
}

function finish() {
  phase = "fini";
  term.stop();
  term.clear();
  joins.replaceChildren();
  count.style.display = "none";
}

function tick() {
  if (!loaded || phase !== "attente") return;
  local = syncLocal(local, cfg, now());
  keep();
  const v = viewOf(cfg, local, now());
  if (v.mode === "fini") return finish();
  if (v.mode === "lancer") return void launch();
  startLoop();
  count.style.display = "";
  count.classList.toggle("wait", v.mode === "attente");
  count.querySelector(".l")!.textContent = v.mode === "compte" ? "DÉMARRAGE DANS" : "PRÊT";
  count.querySelector(".t")!.textContent = v.mode === "compte" ? formatLeft(v.leftMs) : "EN ATTENTE DE KASHIRO";
}
setInterval(tick, 250);

function applyConfig(c: SoonConfig) {
  cfg = c;
  local = syncLocal(local, cfg, now(), !loaded);
  // Un nouveau live rallume l'écran qui avait fini (OBS reste ouvert d'un live à l'autre).
  const before = phase;
  phase = screenPhase(phase, local);
  if (before === "fini" && phase === "attente") running = false;
  term.setSkin(c.skin);
  if (c.cmd && c.cmd.seq !== lastCmd) {
    const first = lastCmd === -1;
    lastCmd = c.cmd.seq;
    if (!first && phase === "attente") void term.typeNow(c.cmd.text, c.cmd.raid);
  }
  if (lastCmd === -1) lastCmd = c.cmd?.seq ?? 0;
  loaded = true;
  tick();
}

// ---------- Stream Deck (obs-browser emit_event) ----------
addEventListener("kos-soon-go", () => {
  if (!loaded || phase !== "attente") return;
  local.goAt = now();
  keep();
  tick();
});
addEventListener("kos-soon-plus", () => {
  if (!loaded || phase !== "attente") return;
  local.plusMs += PLUS_MS;
  keep();
  tick();
});

// ---------- Sources ----------
if (demo) {
  program = { now: "Lost Ark", next: "League of Legends" };
  applyConfig({ ...DEFAULT_SOON, liveId: "demo", startAt: Date.now() + 30_000, guest: "Saitho" });
  const FAKE = ["Nox_77", "TheTeaLover", "pixel_mage", "Kuro_shi", "Ombre143", "nightbot"];
  let i = 0;
  setInterval(() => {
    const n = FAKE[i++ % FAKE.length];
    join(n, n.toLowerCase(), false);
  }, 5000);
  Object.assign(window, { kosSoon: { go: () => dispatchEvent(new CustomEvent("kos-soon-go")), plus: () => dispatchEvent(new CustomEvent("kos-soon-plus")), newLive: () => applyConfig({ ...cfg, liveId: `demo${Date.now()}`, startAt: Date.now() + 15_000 }) } });
} else {
  watchBarre(actorId, (s) => (program = { now: s.current.name, next: s.next[0]?.name ?? "" }));
  watchSoon(actorId, applyConfig);
  get(ref(db, `registry/users/${actorId}/twitch`))
    .then((snap) => {
      const channel = snap.val();
      if (typeof channel === "string" && channel) connectChat(channel, { onMessage: (m) => join(m.user, m.login, m.broadcaster) });
    })
    .catch(() => {});
}
