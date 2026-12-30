import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { connectChat } from "../twitch/chat";
import { serverNow } from "../relog/serverTime";
import { watchBarre } from "../barre/data";
import { watchSoon } from "../soon/data";
import { DEFAULT_SOON, isJoinVisible, playlist, type SoonConfig } from "../soon/model";
import { heureDe, remplir } from "../soon/messages";
import { cleanName } from "../barre/model";
import { PLUS_MS, formatLeft, freshLocal, markSeen, screenPhase, syncLocal, viewOf, type LocalLive, type ScreenPhase } from "../soon/clock";
import { TERMINAL_STYLE, mountTerminal } from "../soon/terminal";
import { INTRO_STYLE, startIntro, switchScene } from "../soon/intro";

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
.st-term.skin-classic .box { top: auto; bottom: 60px; left: 60px; width: 62%; }
.st-count { position: absolute; right: 70px; bottom: 60px; font-family: "Inter", "Segoe UI", sans-serif; color: #fff; }
.st-count .plate { position: relative; background: rgba(4,8,20,.86); clip-path: polygon(22px 0, 100% 0, calc(100% - 22px) 100%, 0 100%); padding: 14px 46px 16px 40px; display: flex; align-items: center; gap: 22px; }
.st-count .plate::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 64px; background: repeating-linear-gradient(115deg, rgba(0,255,255,.22) 0 4px, transparent 4px 10px); }
.st-count .tag { position: relative; font-family: "Michroma", sans-serif; font-size: 13px; letter-spacing: 3px; color: #0ff; writing-mode: vertical-rl; transform: rotate(180deg); opacity: .9; }
.st-count .l { font-size: 15px; font-weight: 700; letter-spacing: 5px; color: #8ff; }
.st-count .t { font-size: 54px; line-height: 1.05; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: 2px; text-shadow: 0 0 14px rgba(0,255,255,.55); }
.st-count .line { height: 3px; background: #0ff; box-shadow: 0 0 10px #0ff; margin: 6px 22px 0 34px; transform: translateX(14px); }
.st-count.wait .t { font-size: 26px; padding: 8px 0; animation: st-blink 1.4s steps(1) infinite; }
.st-joins { position: absolute; left: 60px; top: 60px; display: flex; flex-direction: column; gap: 6px; font-family: "Courier New", monospace; font-size: 24px; font-weight: bold; color: #bff; text-shadow: 0 0 10px #00ffff; }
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
count.innerHTML = `<div class="plate"><div class="tag">K-OS</div><div><div class="l"></div><div class="t"></div></div></div><div class="line"></div>`;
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

const lines = () => playlist(cfg, program.now, program.next, cfg.guest, heureDe(cfg.startAt));
function startLoop() {
  if (running || phase !== "attente") return;
  running = true;
  term.run(lines, () => cfg.holdSeconds * 1000);
}


/** L'intro, puis le passage à la scène de jeu. */
async function afterLaunch(jeu: string, scene: string): Promise<void> {
  await startIntro(root, jeu);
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
  count.querySelector(".l")!.textContent = v.mode === "compte" ? "LIVE DANS" : "PRÊT";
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
    if (!first && phase === "attente") void term.typeNow(remplir(c.cmd.text, { jeu: cleanName(program.now), ensuite: cleanName(program.next), invite: cleanName(cfg.guest), heure: heureDe(cfg.startAt) }) || c.cmd.text, c.cmd.raid);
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
