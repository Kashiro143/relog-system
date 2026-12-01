import "../theme.css";
import { ref, onValue, set, update, remove, push } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { inCockpit } from "../ui/shell";
import { watchActors } from "../registry";
import { connectChat, type ChatConnection } from "../twitch/chat";
import { ProtocolEngine, type EngineLog } from "../protocols/engine";
import { normalizeTimeline, stepsToTimeline } from "../protocols/timeline";
import { openStudio } from "../protocols/studio";
import { ObsClient } from "../obs/obsClient";
import { actionFields, isExtraAction, type FieldContext } from "../protocols/actionFields";
import { addSound, deleteSound, listSounds, playSound, type SoundMeta } from "../protocols/sounds";
import { deleteMedia, mediaUrl, uploadMedia, watchMedia, type MediaMeta } from "../protocols/media";
import {
  AVATARS,
  DEFAULT_VOICE,
  STEP_LABELS,
  cookieTtsProtocol,
  newStep,
  ttsCommandProtocol,
  type Protocol,
  type Step,
  type Trigger,
} from "../protocols/model";

const member = await requireMember();
const me = member.actorId;
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const listRef = ref(db, `relog/protocols/${me}/list`);
const settingsRef = ref(db, `relog/protocols/${me}/settings`);
const engine = new ProtocolEngine(me);
const obs = new ObsClient();
engine.obs = obs;
/** Sons importés (dans ce navigateur) et images en ligne du membre. */
let sounds: SoundMeta[] = [];
let media: MediaMeta[] = [];

function fb(id: string, kind: "ok" | "err", text: string) {
  const el = $(id);
  el.className = `feedback ${kind}${id === "e-fb" ? " push" : ""}`;
  el.textContent = text;
  setTimeout(() => el.textContent === text && (el.textContent = ""), 3500);
}

// ---------- Voix (Edge : voix naturelles) ----------

let voices: SpeechSynthesisVoice[] = [];
/** Protocole ouvert dans l'éditeur (copie de travail). */
let editing: Protocol | null = null;
function loadVoices() {
  voices = speechSynthesis.getVoices();
  const natural = voices.some((v) => /Online \(Natural\)/.test(v.name));
  $("edge-warn").hidden = natural || !voices.length;
  const henri = voices.some((v) => v.name === DEFAULT_VOICE);
  const pill = $("voice-pill");
  pill.className = `pill ${henri ? "ok" : natural ? "" : "bad"}`;
  pill.textContent = henri ? "voix : Henri prête" : natural ? "voix naturelles (sans Henri)" : voices.length ? "voix : système" : "voix : chargement…";
  if (editing) renderSteps();
}
speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
loadVoices();
setTimeout(loadVoices, 1500);

// ---------- Chat Twitch ----------

let chat: ChatConnection | null = null;
function connect(channel: string) {
  chat?.close();
  chat = null;
  const pill = $("chat-pill");
  if (!channel) {
    pill.className = "pill";
    pill.textContent = "chat : non connecté";
    return;
  }
  chat = connectChat(channel, {
    onMessage: (m) => engine.handleChat(m),
    onStatus: (s) => {
      pill.className = `pill ${s === "connected" ? "ok" : s === "closed" ? "bad" : ""}`;
      pill.textContent = s === "connected" ? `chat : #${channel} ✓` : s === "connecting" ? "chat : connexion…" : "chat : coupé, reconnexion…";
    },
  });
}

let channelLoaded = false;
watchActors((actors) => {
  if (channelLoaded) return;
  channelLoaded = true;
  const c = actors[me]?.twitch ?? "";
  $<HTMLInputElement>("chan").value = c;
  // Dans le Cockpit (dock OBS), pas de voix naturelles : le moteur tourne dans la fenêtre Edge.
  // On ne le lance ici que sur demande, sinon chaque message serait lu deux fois.
  if (inCockpit()) {
    const pill = $("chat-pill");
    pill.className = "pill";
    pill.textContent = "chat : lu par la fenêtre Edge";
    const run = $<HTMLButtonElement>("run-here");
    run.hidden = false;
    run.addEventListener("click", () => {
      run.hidden = true;
      connect($<HTMLInputElement>("chan").value.trim());
    });
    return;
  }
  connect(c);
});
$("chan-save").addEventListener("click", async () => {
  const c = $<HTMLInputElement>("chan").value.trim().toLowerCase().replace(/^https?:\/\/(www\.)?twitch\.tv\//, "").replace(/[^a-z0-9_]/g, "");
  $<HTMLInputElement>("chan").value = c;
  if (!/^[a-z0-9_]{3,25}$/.test(c)) return log({ at: Date.now(), kind: "error", text: "Nom de chaîne invalide." });
  await set(ref(db, `registry/users/${me}/twitch`), c).catch(() => log({ at: Date.now(), kind: "error", text: "Chaîne non enregistrée sur ton profil." }));
  connect(c);
});

// ---------- Journal et file ----------

function log(l: EngineLog) {
  const box = $("log");
  const line = document.createElement("div");
  line.className = l.kind;
  line.textContent = `${new Date(l.at).toLocaleTimeString("fr-FR")}  ${l.text}`;
  box.prepend(line);
  while (box.children.length > 120) box.lastChild?.remove();
}
engine.onLog = log;
engine.onQueue = (running, waiting) => {
  const q = $("queue");
  q.replaceChildren();
  if (!running && !waiting.length) {
    q.innerHTML = `<span class="hint">Vide.</span>`;
    return;
  }
  if (running) {
    const d = document.createElement("div");
    d.className = "now";
    d.textContent = `▶ ${running.protocol.name} · ${running.user}`;
    q.appendChild(d);
  }
  waiting.forEach((j, i) => {
    const d = document.createElement("div");
    d.textContent = `${i + 1}. ${j.protocol.name} · ${j.user}`;
    q.appendChild(d);
  });
};
log({ at: Date.now(), kind: "info", text: "Moteur prêt." });

$("pause").addEventListener("click", () => {
  engine.setPaused(!engine.settings.paused);
  $("pause").textContent = engine.settings.paused ? "▶ Reprendre" : "⏸ Mettre en pause";
  $("pause").classList.toggle("on", engine.settings.paused);
  log({ at: Date.now(), kind: "info", text: engine.settings.paused ? "File en pause." : "File relancée." });
});
$("stop").addEventListener("click", () => engine.stopAll());

const vol = $<HTMLInputElement>("vol");
vol.addEventListener("input", () => {
  $("vol-out").textContent = `${vol.value} %`;
  engine.settings.volume = Number(vol.value) / 100;
});
vol.addEventListener("change", () => update(settingsRef, { volume: Number(vol.value) }).catch(() => {}));

// ---------- Réglages enregistrés ----------

onValue(settingsRef, (snap) => {
  const s = snap.val() ?? {};
  engine.settings.banned = Array.isArray(s.banned) ? s.banned : [];
  if (document.activeElement !== $("banned")) $<HTMLTextAreaElement>("banned").value = engine.settings.banned.join("\n");
  const v = typeof s.volume === "number" ? s.volume : 100;
  vol.value = String(v);
  $("vol-out").textContent = `${v} %`;
  engine.settings.volume = v / 100;
});
$("banned-save").addEventListener("click", () => {
  const words = $<HTMLTextAreaElement>("banned").value.split("\n").map((w) => w.trim()).filter(Boolean).slice(0, 200);
  update(settingsRef, { banned: words }).then(() => fb("banned-fb", "ok", "Filtre enregistré ✓")).catch(() => fb("banned-fb", "err", "Filtre non enregistré."));
});

// ---------- OBS ----------

const OBS_PORT_KEY = "kos.obs.port";
try {
  $<HTMLInputElement>("obs-port").value = localStorage.getItem(OBS_PORT_KEY) || "4455";
} catch {}
function obsStatus(text: string, kind: "" | "ok" | "bad") {
  const pill = $("obs-pill");
  pill.className = `pill ${kind}`.trim();
  pill.textContent = text;
}
$("obs-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $<HTMLButtonElement>("obs-connect");
  if (obs.connected) {
    obs.close();
    btn.textContent = "Connecter OBS";
    return obsStatus("OBS : non connecté", "");
  }
  const port = Number($<HTMLInputElement>("obs-port").value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return obsStatus("port invalide", "bad");
  btn.disabled = true;
  obsStatus("OBS : connexion…", "");
  try {
    await obs.connect(port, $<HTMLInputElement>("obs-pass").value);
    $<HTMLInputElement>("obs-pass").value = "";
    try {
      localStorage.setItem(OBS_PORT_KEY, String(port));
    } catch {}
    btn.textContent = "Déconnecter";
    obsStatus("OBS : connecté ✓", "ok");
    log({ at: Date.now(), kind: "info", text: "OBS connecté : les actions OBS sont actives." });
  } catch (err) {
    obsStatus("OBS : échec", "bad");
    log({ at: Date.now(), kind: "error", text: (err as Error).message });
  } finally {
    btn.disabled = false;
  }
});
obs.onClose = () => {
  $("obs-connect").textContent = "Connecter OBS";
  obsStatus("OBS : coupé", "bad");
  log({ at: Date.now(), kind: "error", text: "Liaison OBS perdue (OBS fermé ?)." });
};

// ---------- Médiathèque ----------

function mediaFb(kind: "ok" | "err", text: string) {
  fb("media-fb", kind, text);
}
function mediaRow(name: string, info: string, actions: [string, string, () => void][], thumb?: string) {
  const row = document.createElement("div");
  row.className = "m";
  if (thumb !== undefined) {
    const img = document.createElement("img");
    img.alt = "";
    if (thumb) img.src = thumb;
    row.appendChild(img);
  }
  const n = document.createElement("span");
  n.textContent = name;
  n.title = name;
  const i = document.createElement("small");
  i.textContent = info;
  row.append(n, i);
  for (const [label, title, fn] of actions) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `btn-sm${label === "✕" ? " danger" : ""}`;
    b.textContent = label;
    b.title = title;
    let armed = false;
    b.addEventListener("click", () => {
      if (label === "✕" && !armed) {
        armed = true;
        b.textContent = "Sûr ?";
        setTimeout(() => ((armed = false), (b.textContent = "✕")), 2500);
        return;
      }
      fn();
    });
    row.appendChild(b);
  }
  return row;
}
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} Mo` : `${Math.round(n / 1024)} ko`);

async function refreshSounds() {
  sounds = await listSounds().catch(() => []);
  const box = $("sound-list");
  box.replaceChildren(...sounds.map((s) => mediaRow(s.name, kb(s.size), [["▶", "Écouter", () => playSound(s.id, engine.settings.volume)], ["✕", "Supprimer (cliquer deux fois)", () => deleteSound(s.id).then(refreshSounds)]])));
  if (!sounds.length) box.innerHTML = `<span class="hint">Aucun son.</span>`;
}
refreshSounds();
$("sound-import").addEventListener("click", () => $("sound-file").click());
$("sound-file").addEventListener("change", async () => {
  const input = $<HTMLInputElement>("sound-file");
  const files = [...(input.files ?? [])];
  input.value = "";
  for (const f of files) {
    try {
      const s = await addSound(f);
      mediaFb("ok", `Son « ${s.name} » importé ✓`);
    } catch (e) {
      mediaFb("err", (e as Error).message);
    }
  }
  refreshSounds();
});

watchMedia(me, (list) => {
  media = list;
  const box = $("image-list");
  box.replaceChildren();
  for (const m of list) {
    const row = mediaRow(m.name, `${m.w}×${m.h} · ${kb(m.size)}`, [["✕", "Supprimer (cliquer deux fois)", () => deleteMedia(me, m.id).catch(() => mediaFb("err", "Suppression refusée."))]], "");
    mediaUrl(me, m.id).then((u) => u && (row.querySelector("img")!.src = u));
    box.appendChild(row);
  }
  if (!list.length) box.innerHTML = `<span class="hint">Aucune image.</span>`;
});
$("image-import").addEventListener("click", () => $("image-file").click());
$("image-file").addEventListener("change", async () => {
  const input = $<HTMLInputElement>("image-file");
  const files = [...(input.files ?? [])];
  input.value = "";
  for (const f of files) {
    mediaFb("ok", `Envoi de « ${f.name} »…`);
    try {
      const m = await uploadMedia(me, f);
      mediaFb("ok", `Image « ${m.name} » importée ✓`);
    } catch (e) {
      mediaFb("err", (e as Error).message);
    }
  }
});

/** Champs des étapes son / Terminal / OBS du mode simple. */
const stepFieldCtx: FieldContext = {
  sounds: () => sounds,
  onSoundAdded: () => refreshSounds(),
  obs: () => obs,
  onChange: () => {},
  feedback: (text) => fb("e-fb", "ok", text),
};

// ---------- Liste des protocoles ----------

let protocols: Record<string, Protocol> = {};

function triggerText(t: Trigger) {
  if (t.kind === "reward") return t.rewardId ? `🎯 récompense « ${t.label || "liée"} »` : "🎯 récompense pas encore liée";
  if (t.kind === "command") return `⌨ ${t.command || "(commande vide)"} · ${({ all: "tout le monde", subs: "abonnés+", vip: "VIP+", mods: "modos", broadcaster: "toi seul" } as const)[t.who]}`;
  return `👤 messages de ${t.users.join(", ") || "personne"}`;
}

function renderList() {
  const box = $("plist");
  box.replaceChildren();
  const list = Object.values(protocols).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) box.innerHTML = `<p class="empty">Aucun protocole : crée ton Cookie TTS avec le bouton ci-dessous.</p>`;
  for (const p of list) {
    const row = document.createElement("div");
    row.className = `proto${p.enabled ? "" : " off"}`;
    row.innerHTML = `<input type="checkbox" class="sw" title="Activer / désactiver" /><span class="nm"></span><span class="acts"></span><span class="tr"></span>`;
    const sw = row.querySelector<HTMLInputElement>(".sw")!;
    sw.checked = p.enabled;
    sw.setAttribute("aria-label", `Activer ${p.name}`);
    sw.addEventListener("change", () => update(ref(db, `relog/protocols/${me}/list/${p.id}`), { enabled: sw.checked }));
    row.querySelector(".nm")!.textContent = p.name;
    const tr = row.querySelector<HTMLElement>(".tr")!;
    tr.textContent = `${triggerText(p.trigger)} · ${p.steps.length} étape${p.steps.length > 1 ? "s" : ""}`;
    if (p.trigger.kind === "reward" && !p.trigger.rewardId) tr.classList.add("missing");
    const acts = row.querySelector(".acts")!;
    const mk = (label: string, cls = "") => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn-sm ${cls}`.trim();
      b.textContent = label;
      acts.appendChild(b);
      return b;
    };
    mk("▶ Tester").addEventListener("click", () => engine.trigger(p, "Test", $<HTMLInputElement>("test-text").value));
    mk("✎ Modifier").addEventListener("click", () => openEditor(p));
    let armed = false;
    const del = mk("✕", "danger");
    del.title = "Supprimer (cliquer deux fois)";
    del.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        del.textContent = "Sûr ?";
        setTimeout(() => ((armed = false), (del.textContent = "✕")), 2500);
        return;
      }
      remove(ref(db, `relog/protocols/${me}/list/${p.id}`));
    });
    box.appendChild(row);
  }
  const sel = $<HTMLSelectElement>("test-proto");
  const prev = sel.value;
  sel.replaceChildren(...list.map((p) => new Option(p.name, p.id)));
  if (protocols[prev]) sel.value = prev;
}

onValue(listRef, (snap) => {
  const raw = (snap.val() ?? {}) as Record<string, Protocol>;
  protocols = {};
  for (const [id, p] of Object.entries(raw)) protocols[id] = { ...p, id, steps: Array.isArray(p.steps) ? p.steps : [] };
  engine.protocols = Object.values(protocols);
  renderList();
});

$("new-proto").addEventListener("click", async () => {
  const id = push(listRef).key!;
  const tpl = $<HTMLSelectElement>("new-tpl").value;
  const p =
    tpl === "cookie"
      ? cookieTtsProtocol(id)
      : tpl === "tts"
        ? ttsCommandProtocol(id)
        : ({ id, name: "Nouveau protocole", enabled: true, trigger: { kind: "command", command: "!", who: "broadcaster" }, steps: [], cooldown: 0, maxChars: 250 } as Protocol);
  await set(ref(db, `relog/protocols/${me}/list/${id}`), p);
  openEditor(p);
});

$("test-go").addEventListener("click", () => {
  const p = protocols[$<HTMLSelectElement>("test-proto").value];
  if (p) engine.trigger(p, "Test", $<HTMLInputElement>("test-text").value);
});

// ---------- Éditeur ----------

const form = $<HTMLFormElement>("editor");

for (const [type, label] of Object.entries(STEP_LABELS)) $<HTMLSelectElement>("add-step").appendChild(new Option(label, type));

function openEditor(p: Protocol) {
  editing = structuredClone(p);
  form.hidden = false;
  $<HTMLInputElement>("e-name").value = editing.name;
  $<HTMLSelectElement>("e-trigger").value = editing.trigger.kind;
  $<HTMLInputElement>("e-cooldown").value = String(editing.cooldown);
  $<HTMLInputElement>("e-max").value = String(editing.maxChars);
  const t = editing.trigger;
  $<HTMLInputElement>("e-cmd").value = t.kind === "command" ? t.command : "!tts";
  $<HTMLSelectElement>("e-who").value = t.kind === "command" ? t.who : "broadcaster";
  $<HTMLInputElement>("e-users").value = t.kind === "users" ? t.users.join(", ") : "";
  showTrigger();
  renderSteps();
  showMode();
  form.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/** Mode simple (liste d'étapes) ou timeline (studio). */
function showMode() {
  const tlMode = editing?.mode === "timeline";
  $("steps-zone").hidden = tlMode;
  $("mode-simple").hidden = !tlMode;
  $("mode-state").textContent = tlMode
    ? "Mode timeline : la mise en scène se règle dans le studio. La liste d'étapes est gardée de côté."
    : "Mode simple : une liste d'étapes. Le studio permet d'aller plus loin (placement à la souris, images clés).";
}

$("mode-simple").addEventListener("click", () => {
  if (!editing) return;
  editing.mode = "steps";
  showMode();
  fb("e-fb", "ok", "Mode simple : pense à enregistrer.");
});

$("studio-open").addEventListener("click", () => {
  if (!editing) return;
  const p = editing;
  const tl = p.mode === "timeline" && p.timeline ? normalizeTimeline(p.timeline) : stepsToTimeline(p.steps);
  openStudio({
    title: $<HTMLInputElement>("e-name").value.trim() || p.name,
    timeline: tl,
    voices: () => voices,
    testText: () => $<HTMLInputElement>("test-text").value,
    actor: me,
    media: () => media,
    sounds: () => sounds,
    onSoundAdded: () => refreshSounds(),
    obs: () => obs,
    onTest: (t) => engine.trigger({ ...p, mode: "timeline", timeline: t, cooldown: 0 }, "Test", $<HTMLInputElement>("test-text").value),
    onSave: async (t) => {
      p.mode = "timeline";
      p.timeline = t;
      const saved = protocols[p.id] ?? p;
      await set(ref(db, `relog/protocols/${me}/list/${p.id}`), JSON.parse(JSON.stringify({ ...saved, mode: "timeline", timeline: t })));
      if (editing === p) showMode();
    },
  });
});

function showTrigger() {
  const kind = $<HTMLSelectElement>("e-trigger").value;
  $("t-reward").hidden = kind !== "reward";
  $("t-command").hidden = kind !== "command";
  $("t-users").hidden = kind !== "users";
  const t = editing?.trigger;
  $("reward-state").textContent = t?.kind === "reward" && t.rewardId ? `Liée à « ${t.label} » ✓` : "Pas encore liée à une récompense.";
}
$("e-trigger").addEventListener("change", showTrigger);

$("reward-link").addEventListener("click", () => {
  if (!chat) return fb("e-fb", "err", "Connecte d'abord ta chaîne Twitch (à droite).");
  $("capture").hidden = false;
  engine.captureReward = (rewardId, sample) => {
    $("capture").hidden = true;
    if (!editing) return;
    editing.trigger = { kind: "reward", rewardId, label: $<HTMLInputElement>("e-name").value.trim() || "Récompense" };
    showTrigger();
    log({ at: Date.now(), kind: "info", text: `Récompense reconnue (envoyée par ${sample.user}). Pense à enregistrer.` });
  };
});
$("capture-cancel").addEventListener("click", () => {
  engine.captureReward = null;
  $("capture").hidden = true;
});

function renderSteps() {
  if (!editing) return;
  const box = $("steps");
  box.replaceChildren();
  editing.steps.forEach((s, i) => {
    const row = document.createElement("div");
    row.className = "step";
    const body = document.createElement("div");
    body.className = "body";
    const title = document.createElement("b");
    title.textContent = STEP_LABELS[s.type];
    const fields = document.createElement("div");
    fields.className = "fields";
    body.append(title, fields);

    const num = (label: string, key: string, min: number, max: number, step = 1) => {
      const l = document.createElement("label");
      l.textContent = label;
      const inp = document.createElement("input");
      inp.type = "number";
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String((s as any)[key]);
      inp.addEventListener("input", () => ((s as any)[key] = Number(inp.value)));
      l.appendChild(inp);
      fields.appendChild(l);
    };
    const check = (label: string, key: string) => {
      const l = document.createElement("label");
      const inp = document.createElement("input");
      inp.type = "checkbox";
      inp.checked = !!(s as any)[key];
      inp.addEventListener("change", () => ((s as any)[key] = inp.checked));
      l.append(inp, label);
      fields.appendChild(l);
    };

    if (s.type === "avatar-in") {
      const l = document.createElement("label");
      l.textContent = "Avatar";
      const sel = document.createElement("select");
      for (const [id, a] of Object.entries(AVATARS)) sel.appendChild(new Option(a.label, id));
      sel.value = s.avatar;
      sel.addEventListener("change", () => (s.avatar = sel.value));
      l.appendChild(sel);
      fields.appendChild(l);
      num("x", "x", -500, 2420);
      num("y", "y", -500, 1580);
      num("taille", "scale", 0.1, 3, 0.05);
      check("fumigène", "smoke");
      if (s.flip === undefined) s.flip = true;
      check("miroir", "flip");
    } else if (s.type === "speak") {
      const t = document.createElement("input");
      t.className = "wide";
      t.value = s.text;
      t.placeholder = "{pseudo} dit : {message}";
      t.setAttribute("aria-label", "Texte à lire");
      t.addEventListener("input", () => (s.text = t.value));
      fields.appendChild(t);
      const l = document.createElement("label");
      l.textContent = "Voix";
      const sel = document.createElement("select");
      const list = voices.length ? voices : [{ name: s.voice } as SpeechSynthesisVoice];
      for (const v of list) sel.appendChild(new Option(v.name.replace(/^Microsoft /, ""), v.name));
      if (![...sel.options].some((o) => o.value === s.voice)) sel.appendChild(new Option(`${s.voice} (absente ici)`, s.voice));
      sel.value = s.voice;
      sel.addEventListener("change", () => (s.voice = sel.value));
      l.appendChild(sel);
      fields.appendChild(l);
      num("vitesse", "rate", 0.5, 2, 0.1);
      num("hauteur", "pitch", 0, 2, 0.1);
      check("bulle de texte", "caption");
    } else if (s.type === "avatar-out") {
      check("fumigène", "smoke");
    } else if (s.type === "wait") {
      num("ms", "ms", 0, 60000, 100);
    } else if (isExtraAction(s)) {
      for (const el of actionFields(s, stepFieldCtx)) fields.appendChild(el);
    }

    const ctl = document.createElement("div");
    ctl.className = "ctl";
    const mkb = (label: string, title: string, fn: () => void, dis = false) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn-sm";
      b.textContent = label;
      b.title = title;
      b.disabled = dis;
      b.addEventListener("click", () => {
        fn();
        renderSteps();
      });
      ctl.appendChild(b);
    };
    const steps = editing!.steps;
    mkb("↑", "Monter", () => ([steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]), i === 0);
    mkb("↓", "Descendre", () => ([steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]), i === steps.length - 1);
    mkb("✕", "Retirer", () => steps.splice(i, 1));
    row.append(body, ctl);
    box.appendChild(row);
  });
  if (!editing.steps.length) box.innerHTML = `<p class="empty">Aucune étape : ajoute « Faire apparaître un avatar », puis « Parler ».</p>`;
}

$("add-step-btn").addEventListener("click", () => {
  if (!editing) return;
  editing.steps.push(newStep($<HTMLSelectElement>("add-step").value as Step["type"]));
  renderSteps();
});
$("e-cancel").addEventListener("click", () => {
  editing = null;
  engine.captureReward = null;
  form.hidden = true;
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!editing) return;
  const kind = $<HTMLSelectElement>("e-trigger").value as Trigger["kind"];
  const name = $<HTMLInputElement>("e-name").value.trim().slice(0, 40) || "Protocole";
  let trigger: Trigger;
  if (kind === "reward") trigger = editing.trigger.kind === "reward" ? { ...editing.trigger, label: editing.trigger.label || name } : { kind: "reward", rewardId: "", label: name };
  else if (kind === "command") trigger = { kind: "command", command: $<HTMLInputElement>("e-cmd").value.trim().split(/\s+/)[0] || "!", who: $<HTMLSelectElement>("e-who").value as any };
  else trigger = { kind: "users", users: $<HTMLInputElement>("e-users").value.split(",").map((u) => u.trim().toLowerCase().replace(/^@/, "")).filter(Boolean) };
  const p: Protocol = {
    ...editing,
    name,
    trigger,
    cooldown: Math.max(0, Math.min(3600, Number($<HTMLInputElement>("e-cooldown").value) || 0)),
    maxChars: Math.max(10, Math.min(500, Number($<HTMLInputElement>("e-max").value) || 250)),
  };
  try {
    await set(ref(db, `relog/protocols/${me}/list/${p.id}`), JSON.parse(JSON.stringify(p)));
    fb("e-fb", "ok", "Protocole enregistré ✓");
    editing = null;
    form.hidden = true;
  } catch {
    fb("e-fb", "err", "Transmission refusée : protocole non enregistré.");
  }
});
