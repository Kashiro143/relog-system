import "../theme.css";
import { requireMember, blockPage } from "../auth";
import { watchCoupe } from "../app/coupeLive";
import { quandJePilote } from "../app/moteurLive";
import { ENVOYE, type ResultatTest } from "../app/tests";
import { appUrl } from "../appUrl";
import { ObsClient } from "../obs/obsClient";
import {
  DEFAULT_DESK,
  H,
  LAYOUTS,
  MAX_TITLE,
  TASKBAR_H,
  TEST_ALERTS,
  W,
  chatVisible,
  fireEvent,
  holeOf,
  layoutRects,
  saveDesk,
  watchDesk,
  type DeskEventKind,
  type DeskState,
  type LayoutId,
  type WinId,
} from "../desk/model";
import { DESK_SCENE, animateLayout, animateSlide, createDeskScene, listVideoInputs, manualPositions, placeSources, sceneExists } from "../desk/obsDesk";

const member = await requireMember();
const me: string = member.actorId ?? "";
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const PORT_KEY = "kos.obs.port";
const SRC_KEY = "kos.desk.sources";
let state: DeskState = DEFAULT_DESK;
let loaded = false;

function feedback(el: HTMLElement, kind: "ok" | "err" | "", text: string) {
  el.className = `feedback ${kind}`.trim();
  el.textContent = text;
}
const fail = (el: HTMLElement) => (err: unknown) => feedback(el, "err", `Enregistrement impossible : ${(err as Error).message}`);

// ---------- Cartes des dispositions ----------

function miniSvg(id: LayoutId): string {
  const r = layoutRects(id);
  const s = 0.1;
  const rect = (x: number, y: number, w: number, h: number, extra: string) => `<rect x="${x * s}" y="${y * s}" width="${w * s}" height="${h * s}" ${extra}/>`;
  const win = (k: WinId) => {
    const w = r[k];
    if (k === "chat") return id === "focus" ? "" : rect(w.x, w.y, w.w, w.h, `fill="#050c4a" stroke="#00d4ff" stroke-width="0.6"`) + rect(w.x, w.y, w.w, 34, `fill="#000"`);
    const h = holeOf(w);
    return rect(w.x, w.y, w.w, w.h, `fill="#000" stroke="#00d4ff" stroke-width="0.6"`) + rect(h.x, h.y, h.w, h.h, `fill="url(#chk)"`) + `<text x="${(h.x + 14) * s}" y="${(h.y + 60) * s}" font-size="5.5" fill="#fff" font-family="monospace">${k === "game" ? "JEU" : "CAM"}</text>`;
  };
  return `<svg viewBox="0 0 ${W * s} ${H * s}" aria-hidden="true">
    <defs><pattern id="chk" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#1a1f45"/><rect width="3" height="3" fill="#2a3170"/><rect x="3" y="3" width="3" height="3" fill="#2a3170"/></pattern></defs>
    ${win("game")}${win("chat")}${win("cam")}
    ${rect(0, H - TASKBAR_H, W, TASKBAR_H, `fill="#000"`)}${rect(0, H - TASKBAR_H, 120, TASKBAR_H, `fill="#00d4ff"`)}
  </svg>`;
}

for (const l of LAYOUTS) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "card";
  b.dataset.v = l.id;
  b.innerHTML = `${miniSvg(l.id)}<b>${l.label}</b><small>${l.hint}</small>`;
  b.addEventListener("click", () => saveDesk(me, { layout: l.id }).catch(fail($("virus-fb"))));
  $("cards").appendChild(b);
}

// ---------- Aperçu ----------

const frame = $<HTMLIFrameElement>("preview-frame");
frame.src = `${appUrl("desk.html")}?u=${encodeURIComponent(me)}`;
const fit = () => (frame.style.transform = `scale(${$("preview").clientWidth / W})`);
new ResizeObserver(fit).observe($("preview"));
fit();

// ---------- Réglages ----------

function seg(id: string, value: string, onPick: (v: string) => void) {
  const el = $(id);
  el.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
    b.classList.toggle("on", b.dataset.v === value);
    b.onclick = () => onPick(b.dataset.v!);
  });
}

const titleInputs: Record<WinId, HTMLInputElement> = { game: $("t-game"), cam: $("t-cam"), chat: $("t-chat") };
for (const [k, input] of Object.entries(titleInputs) as [WinId, HTMLInputElement][]) {
  input.maxLength = MAX_TITLE;
  input.addEventListener("change", () => {
    const v = input.value.trim().toUpperCase().slice(0, MAX_TITLE);
    input.value = v || DEFAULT_DESK.titles[k];
    saveDesk(me, { [`titles/${k}`]: input.value }).catch(fail($("virus-fb")));
  });
}

$<HTMLSelectElement>("test-kind").innerHTML = TEST_ALERTS.map((a) => `<option value="${a.id}">${a.label}</option>`).join("");
$("test-alert").addEventListener("click", () => fire("test", $<HTMLSelectElement>("test-kind").value));

function render(s: DeskState) {
  document.querySelectorAll<HTMLElement>("#cards .card").forEach((c) => c.classList.toggle("on", c.dataset.v === s.layout));
  seg("seg-chat", s.show.chat ? "1" : "0", (v) => saveDesk(me, { "show/chat": v === "1" }).catch(fail($("virus-fb"))));
  seg("seg-taskbar", s.show.taskbar ? "1" : "0", (v) => saveDesk(me, { "show/taskbar": v === "1" }).catch(fail($("virus-fb"))));
  seg("seg-alerts", s.alerts ? "1" : "0", (v) => saveDesk(me, { alerts: v === "1" }).catch(fail($("virus-fb"))));
  seg("seg-intensity", s.intensity, (v) => saveDesk(me, { intensity: v }).catch(fail($("virus-fb"))));
  for (const [k, input] of Object.entries(titleInputs) as [WinId, HTMLInputElement][]) if (document.activeElement !== input) input.value = s.titles[k];
  $<HTMLInputElement>("auto-on").checked = s.auto.on;
  if (document.activeElement !== $("auto-every")) $<HTMLInputElement>("auto-every").value = String(s.auto.every);
  renderPositions();
}

watchDesk(me, (s) => {
  const prev = state;
  state = s;
  render(s);
  if (loaded && prev.layout !== s.layout) syncLayout(prev.layout, s.layout);
  loaded = true;
  scheduleAuto();
});

// ---------- Virus ----------

async function fire(kind: DeskEventKind, text?: string): Promise<ResultatTest> {
  const fb = $("virus-fb");
  let target = text;
  // Le dock choisit la fenêtre visée : l'overlay et OBS bougent la même.
  if ((kind === "glitch" || kind === "slide") && !target) {
    const wins: WinId[] = chatVisible(state) ? ["game", "cam", "chat"] : ["game", "cam"];
    target = wins[Math.floor(Math.random() * wins.length)];
  }
  const seq = (state.event?.seq ?? 0) + 1;
  try {
    await fireEvent(me, seq - 1, kind, target);
    feedback(fb, "ok", kind === "test" ? "Alerte de test envoyée." : `Virus lancé : ${kind}${target ? ` (${target})` : ""}.`);
  } catch (err) {
    const texte = `Envoi impossible : ${(err as Error).message}`;
    feedback(fb, "err", texte);
    return { ok: false, texte };
  }
  if (kind === "slide" && (target === "game" || target === "cam") && obsReady()) {
    animateSlide(obs, sources(), state.layout, target, seq).catch((e) => feedback($("obs-fb"), "err", (e as Error).message));
  }
  return { ok: true, texte: ENVOYE };
}
$("v-bluescreen").addEventListener("click", () => fire("bluescreen"));
$("v-virus").addEventListener("click", () => fire("virus"));
$("v-glitch").addEventListener("click", () => fire("glitch"));
$("v-slide").addEventListener("click", () => fire("slide"));

$("auto-on").addEventListener("change", () => saveDesk(me, { "auto/on": $<HTMLInputElement>("auto-on").checked, "auto/every": state.auto.every }).catch(fail($("virus-fb"))));
$("auto-every").addEventListener("change", () => {
  const n = Math.min(120, Math.max(1, Math.round(Number($<HTMLInputElement>("auto-every").value) || 15)));
  $<HTMLInputElement>("auto-every").value = String(n);
  saveDesk(me, { "auto/every": n, "auto/on": state.auto.on }).catch(fail($("virus-fb")));
});

let autoTimer: ReturnType<typeof setTimeout> | undefined;
let autoAt = 0;
let autoKey = "";
let pilote = false;
let coupe = false;
quandJePilote(me, "live", () => {
  pilote = true;
  watchCoupe(me, (on) => {
    coupe = on;
    scheduleAuto();
  });
  scheduleAuto();
});
function scheduleAuto() {
  if (!pilote) return;
  const key = `${state.auto.on}/${state.auto.every}/${coupe}`;
  if (key === autoKey) return;
  autoKey = key;
  clearTimeout(autoTimer);
  autoAt = 0;
  if (!state.auto.on || coupe) return;
  autoAt = Date.now() + state.auto.every * 60000;
  autoTimer = setTimeout(() => {
    const kinds: DeskEventKind[] = ["bluescreen", "virus", "glitch", "slide", "virus", "glitch"];
    fire(kinds[Math.floor(Math.random() * kinds.length)]);
    autoKey = "";
    scheduleAuto();
  }, state.auto.every * 60000);
}
setInterval(() => {
  const pill = $("auto-next");
  if (!autoAt) {
    pill.textContent = "arrêté";
    pill.className = "pill";
    return;
  }
  const s = Math.max(0, Math.round((autoAt - Date.now()) / 1000));
  pill.textContent = `prochain dans ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}`;
  pill.className = "pill ok";
}, 1000);

// ---------- OBS ----------

const obs = new ObsClient();
const portInput = $<HTMLInputElement>("obs-port");
const passInput = $<HTMLInputElement>("obs-pass");
const connBtn = $<HTMLButtonElement>("obs-connect");
try {
  portInput.value = localStorage.getItem(PORT_KEY) || "4455";
} catch {}

function sources(): { game: string; cam: string } {
  return { game: $<HTMLSelectElement>("src-game").value, cam: $<HTMLSelectElement>("src-cam").value };
}
const obsReady = () => obs.connected && $<HTMLInputElement>("sync-on").checked && !!(sources().game || sources().cam);

function renderPositions() {
  const rows = manualPositions(state.layout);
  $("pos").innerHTML = rows
    .map((r) => `<tr><td>${r.win === "game" ? `Jeu (${state.titles.game})` : `Cam (${state.titles.cam})`}</td><td>${r.x} ; ${r.y}</td><td>${r.w} × ${r.h}</td></tr>`)
    .join("");
}

async function syncLayout(from: LayoutId, to: LayoutId) {
  if (!obsReady()) return;
  try {
    if (!(await sceneExists(obs))) return;
    await animateLayout(obs, sources(), from, to);
    feedback($("obs-fb"), "ok", "Jeu et cam replacés dans OBS.");
  } catch (err) {
    feedback($("obs-fb"), "err", (err as Error).message);
  }
}

$("conn-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fb = $("conn-fb");
  if (obs.connected) {
    obs.close();
    return onDisconnected();
  }
  const port = Number(portInput.value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return feedback(fb, "err", "Port invalide (par défaut : 4455).");
  connBtn.disabled = true;
  feedback(fb, "", "Liaison avec OBS…");
  try {
    await obs.connect(port, passInput.value);
    try {
      localStorage.setItem(PORT_KEY, String(port));
    } catch {}
    passInput.value = "";
    feedback(fb, "ok", "Connecté à OBS ✓");
    connBtn.textContent = "Se déconnecter";
    await loadInputs();
    $("obs-on").hidden = false;
    $("obs-off").hidden = true;
  } catch (err) {
    feedback(fb, "err", (err as Error).message);
  } finally {
    connBtn.disabled = false;
  }
});

obs.onClose = () => {
  onDisconnected();
  feedback($("conn-fb"), "err", "Liaison OBS perdue (OBS fermé ?). Relance la connexion.");
};

function onDisconnected() {
  connBtn.textContent = "Se connecter";
  $("obs-on").hidden = true;
  $("obs-off").hidden = false;
}

async function loadInputs() {
  const inputs = await listVideoInputs(obs);
  let saved: { game?: string; cam?: string } = {};
  try {
    saved = JSON.parse(localStorage.getItem(SRC_KEY) || "{}");
  } catch {}
  const guess = (re: RegExp) => inputs.find((i) => re.test(i.kind) || re.test(i.name))?.name ?? "";
  const fill = (id: string, pick: string) => {
    const sel = $<HTMLSelectElement>(id);
    sel.innerHTML = `<option value="">— choisir —</option>` + inputs.map(() => `<option></option>`).join("");
    inputs.forEach((i, n) => {
      const o = sel.options[n + 1];
      o.value = i.name;
      o.textContent = `${i.name} (${i.kind})`;
    });
    sel.value = inputs.some((i) => i.name === pick) ? pick : "";
  };
  fill("src-game", saved.game ?? guess(/game_capture|window_capture|pokemmo/i));
  fill("src-cam", saved.cam ?? guess(/dshow_input|av_capture|v4l2|cam/i));
}
for (const id of ["src-game", "src-cam"]) {
  $(id).addEventListener("change", () => {
    try {
      localStorage.setItem(SRC_KEY, JSON.stringify(sources()));
    } catch {}
  });
}

$("obs-create").addEventListener("click", async () => {
  const fb = $("obs-fb");
  const src = sources();
  if (!src.game || !src.cam) return feedback(fb, "err", "Choisis d'abord la source du jeu et celle de la cam.");
  if (src.game === src.cam) return feedback(fb, "err", "Le jeu et la cam doivent être deux sources différentes.");
  if (!confirm(`Créer la scène « ${DESK_SCENE} » dans OBS avec « ${src.game} », « ${src.cam} », le fond du bureau et l'overlay Re:log ? Tes autres scènes ne sont pas modifiées.`)) return;
  const btn = $<HTMLButtonElement>("obs-create");
  btn.disabled = true;
  try {
    await createDeskScene(obs, me, { ...src, layout: state.layout, onStep: (t) => feedback(fb, "", t) });
    feedback(fb, "ok", `Scène « ${DESK_SCENE} » créée ✓`);
  } catch (err) {
    feedback(fb, "err", (err as Error).message);
  } finally {
    btn.disabled = false;
  }
});

$("obs-place").addEventListener("click", async () => {
  const fb = $("obs-fb");
  try {
    await placeSources(obs, sources(), layoutRects(state.layout));
    feedback(fb, "ok", "Jeu et cam placés dans les trous ✓");
  } catch (err) {
    feedback(fb, "err", (err as Error).message);
  }
});
