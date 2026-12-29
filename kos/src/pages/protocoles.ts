import "../theme.css";
import { ref, onValue, set, update, remove, push } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { inCockpit } from "../ui/shell";
import { watchActors } from "../registry";
import { noterManuel, watchCoupe } from "../app/coupeLive";
import { ObsLien, type Reglages as ReglagesObs } from "../app/obsLien";
import { appUrl } from "../appUrl";
import { dansProgramme } from "../app/programme";
import { quandJePilote } from "../app/moteurLive";
import type { ResultatTest } from "../app/tests";
import { connectChat, type ChatConnection } from "../twitch/chat";
import { ProtocolEngine, type EngineLog } from "../protocols/engine";
import { normalizeTimeline } from "../protocols/timeline";
import { elementsWithMoves, missing, phraseName, phraseOf, usesState, type PhraseBlock, type PhraseNames } from "../protocols/phrase";
import { mountPhrase, phraseLine, type PhraseContext, type PhraseDraft } from "../protocols/phraseView";
import type { NewElementContext } from "../protocols/newElementForm";
import { listRewards } from "../twitch/rewards";
import { cleanVarName, migrateProtocol, sceneIdsUsed, toNumber, type Scene, type VarDef } from "../protocols/recipe";
import { mountRecipe } from "../protocols/recipeView";
import { deleteScene, deleteVar, newSceneId, saveScene, saveVar, watchScenes, watchVars } from "../protocols/scenes";
import { openStudio } from "../protocols/studio";
import { checkClub, ensureClub, vtuberChoices } from "../obs/club";
import { EV_INPUT_VOLUME_METERS, ObsClient } from "../obs/obsClient";
import { forgetObsLogin, loadObsLogin, saveObsLogin } from "../obs/obsRemember";
import { DEFAULT_DETECT, TempoTracker, levelOf } from "../protocols/beats";
import { normalizeSpamRule } from "../protocols/emoteSpam";
import { serverNow } from "../relog/serverTime";
import { normalizeEventRule } from "../protocols/eventTrigger";
import { moveStateId } from "../protocols/moves";
import { mountTabs } from "../protocols/protoTabs";
import { newElement, resetMove, type LivingElement } from "../protocols/elements";
import { deleteElement, newElementId, saveElement, watchElements, watchLive } from "../protocols/elementStore";
import { mountScreenMap } from "../protocols/screenMap";
import { mountElements } from "../protocols/elementsView";
import type { FieldContext } from "../protocols/actionFields";
import { exporterSons, importerSons } from "../protocols/soundsTransfer";
import { chaufferVoix, choisirVoix, voixDisponibles, voixPreferee, type Voix } from "../protocols/voix";
import { addSound, deleteSound, listSounds, playSound, type SoundMeta } from "../protocols/sounds";
import { deleteMedia, mediaUrl, uploadMedia, watchMedia, type MediaMeta } from "../protocols/media";
import { RAIN_DEFAULTS } from "../protocols/rain";
import { AVATARS, avatarUrl, DEFAULT_VOICE, tirTemplate, type Protocol, type Trigger } from "../protocols/model";
import { BAN_SCOPE, killSettingsToDb, parseKillSettings } from "../protocols/kill";
import { current, onTwitchChange } from "../twitch/auth";
import { onEventSubStatus, onRedemption, type EventSubStatus } from "../twitch/eventsub";

const member = await requireMember();
const me = member.actorId as string;
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const listRef = ref(db, `relog/protocols/${me}/list`);
const settingsRef = ref(db, `relog/protocols/${me}/settings`);
const engine = new ProtocolEngine(me);
/** Dans le programme K-OS, cette page lit la voix et suit sa liaison OBS. */
const programme = dansProgramme();
engine.onManuel = (pseudo, recompense) => noterManuel(me, pseudo, recompense);
const obs = new ObsClient();
// Niveaux audio (carte Musique) : seulement cette page les demande à OBS.
obs.events = EV_INPUT_VOLUME_METERS;
engine.obs = obs;
if (import.meta.env.DEV) Object.assign(window, { __moteur: engine });
/** Sons importés (dans ce navigateur) et images en ligne du membre. */
let sounds: SoundMeta[] = [];
let media: MediaMeta[] = [];

function fb(id: string, kind: "ok" | "err", text: string) {
  const el = $(id);
  el.className = `feedback ${kind}${id === "e-fb" ? " push" : ""}`;
  el.textContent = text;
  setTimeout(() => el.textContent === text && (el.textContent = ""), 3500);
}

// ---------- Voix ----------

let voices: Voix[] = [];
/** Protocole ouvert dans l'éditeur (copie de travail). */
let editing: Protocol | null = null;
/** Déjà enregistré à l'ouverture : supprimé entre-temps, il n'est pas recréé. */
let editingExisted = false;
/** Scènes pas encore enregistrées (ancien protocole converti, modèle, phrase) : elles le sont avec la recette. */
let pendingScenes: Record<string, Scene> = {};
let recipeView: { refresh(): void } | null = null;
let phraseView: { refresh(): void; destroy(): void } | null = null;
/** Bibliothèque de scènes et noms des variables du membre. */
let scenes: Record<string, Scene> = {};
let varNames: string[] = [];
function loadVoices() {
  voices = voixDisponibles();
  const natural = voices.some((v) => /Online \(Natural\)/.test(v.name));
  $("voix-aide").hidden = programme || natural || !voices.length;
  const henri = voices.some((v) => v.name === DEFAULT_VOICE);
  const pill = $("voice-pill");
  pill.className = `pill ${voices.length ? "ok" : ""}`;
  pill.textContent = henri ? "Voix : Henri" : natural ? "Voix : naturelle" : voices.length ? "Voix : celle de ce navigateur" : "Voix : chargement…";
  if (programme && voices.length) {
    const v = choisirVoix(voices, DEFAULT_VOICE, voixPreferee());
    pill.className = `pill ${v ? "ok" : "bad"}`;
    pill.textContent = v ? `Voix : ${v.name.replace(/^Microsoft |^K-OS | - .*$| \(naturelle\)$| Online \(Natural\)/g, "")}` : "Aucune voix française sur ce PC";
  }
  recipeView?.refresh();
  phraseView?.refresh();
}
if (programme) addEventListener("storage", (e) => e.key === "kos.voix" && loadVoices());
speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
loadVoices();
setTimeout(loadVoices, 1500);

// ---------- Chat Twitch ----------

let chat: ChatConnection | null = null;
function connect(channel: string) {
  engine.channel = channel.toLowerCase();
  chat?.close();
  chat = null;
  const pill = $("chat-pill");
  if (!channel) {
    pill.className = "pill";
    pill.textContent = "Chat : non connecté";
    return;
  }
  chat = connectChat(channel, {
    onMessage: (m) => engine.handleChat(m),
    onEvent: (e) => engine.handleEvent(e),
    onStatus: (s) => {
      if (s === "connected") {
        engineStarted = true;
        maybeResetVars();
      }
      pill.className = `pill ${s === "connected" ? "ok" : s === "closed" ? "bad" : ""}`;
      pill.textContent = s === "connected" ? `Chat : ${channel}` : s === "connecting" ? "Chat : connexion…" : "Chat : coupé, reconnexion…";
    },
  });
}

let channelLoaded = false;
/** Une seule fenêtre lit la voix et joue les protocoles. */
let pilote = false;
let chaine: string | null = null;
let demandee = false;
function lire(c: string) {
  chaine = c;
  if (pilote) return connect(c);
  if (demandee) return;
  demandee = true;
  quandJePilote(me, "voix", () => {
    pilote = true;
    void chaufferVoix();
    watchCoupe(me, (on) => engine.setCoupe(on));
    connect(chaine!);
    onRedemption((r) => engine.handleRedemption(r));
  });
}
watchActors((actors) => {
  if (channelLoaded) return;
  channelLoaded = true;
  const c = actors[me]?.twitch ?? "";
  $<HTMLInputElement>("chan").value = c;
  // Dans l'ancien Cockpit (dock OBS), le moteur tourne dans une fenêtre à part (Edge).
  // On ne le lance ici que sur demande, sinon chaque message serait lu deux fois.
  if (inCockpit() && !programme) {
    const pill = $("chat-pill");
    pill.className = "pill";
    pill.textContent = "Chat : lu par l'autre fenêtre";
    const run = $<HTMLButtonElement>("run-here");
    run.hidden = false;
    run.addEventListener("click", () => {
      run.hidden = true;
      lire($<HTMLInputElement>("chan").value.trim());
    });
    return;
  }
  lire(c);
});
$("chan-save").addEventListener("click", async () => {
  const c = $<HTMLInputElement>("chan").value.trim().toLowerCase().replace(/^https?:\/\/(www\.)?twitch\.tv\//, "").replace(/[^a-z0-9_]/g, "");
  $<HTMLInputElement>("chan").value = c;
  if (!/^[a-z0-9_]{3,25}$/.test(c)) return log({ at: Date.now(), kind: "error", text: "Nom de chaîne invalide." });
  await set(ref(db, `registry/users/${me}/twitch`), c).catch(() => log({ at: Date.now(), kind: "error", text: "Chaîne non enregistrée sur ton profil." }));
  if (demandee || programme || !inCockpit()) lire(c);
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
    d.textContent = `En cours : ${running.protocol.name}, pour ${running.user}`;
    q.appendChild(d);
  }
  waiting.forEach((j, i) => {
    const d = document.createElement("div");
    d.textContent = `${i + 1}. ${j.protocol.name}, pour ${j.user}`;
    q.appendChild(d);
  });
};
log({ at: Date.now(), kind: "info", text: "Prêt." });

$("pause").addEventListener("click", () => {
  engine.setPaused(!engine.settings.paused);
  $("pause").textContent = engine.settings.paused ? "Reprendre" : "Mettre en pause";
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
  const kill = parseKillSettings(s.kill);
  engine.settings.kill = kill;
  if (document.activeElement !== $("kill-window")) $<HTMLInputElement>("kill-window").value = String(kill.windowMin);
  if (document.activeElement !== $("kill-protected")) $<HTMLTextAreaElement>("kill-protected").value = kill.protected.join("\n");
  applyMusicSettings(s.music);
});
$("kill-save").addEventListener("click", () => {
  const kill = killSettingsToDb($<HTMLInputElement>("kill-window").value, $<HTMLTextAreaElement>("kill-protected").value);
  update(settingsRef, { kill }).then(() => fb("kill-fb", "ok", "Réglages du tir enregistrés ✓")).catch(() => fb("kill-fb", "err", "Réglages non enregistrés."));
});
const showKillScope = () => {
  const s = current();
  $("kill-scope").hidden = !s || s.scopes.includes(BAN_SCOPE);
};
showKillScope();
onTwitchChange(showKillScope);
// Demandes de récompense en direct : le Tir les prend là (avec leur numéro, pour rembourser).
const ES_TEXT: Record<EventSubStatus, [string, string]> = {
  on: ["ok", "Demandes reçues en direct, remboursables"],
  connecting: ["", "Demandes : connexion à Twitch…"],
  error: ["bad", "Demandes : Twitch refuse, lues dans le chat"],
  off: ["", "Demandes lues dans le chat, à rembourser à la main"],
};
onEventSubStatus((s) => {
  engine.eventSubOn = s === "on";
  $("kill-es").className = `pill ${ES_TEXT[s][0]}`.trim();
  $("kill-es").textContent = ES_TEXT[s][1];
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
function obsStatus(text: string, kind: "" | "ok" | "bad" | "warn") {
  const pill = $("obs-pill");
  pill.className = `pill ${kind}`.trim();
  pill.textContent = text;
}
const remember = $<HTMLInputElement>("obs-remember");
const keyStore = (() => {
  try {
    return localStorage;
  } catch {
    return null;
  }
})();
remember.addEventListener("change", () => {
  // Décochée : le mot de passe gardé est effacé tout de suite.
  if (!remember.checked && keyStore) forgetObsLogin(keyStore);
});
$("obs-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (obs.connected) {
    obs.close();
    $("obs-connect").textContent = "Connecter OBS";
    return obsStatus("OBS : pas relié", "");
  }
  const port = Number($<HTMLInputElement>("obs-port").value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return obsStatus("Port invalide", "bad");
  await connectObs(port, $<HTMLInputElement>("obs-pass").value, remember.checked);
});
async function connectObs(port: number, password: string, keep: boolean) {
  const btn = $<HTMLButtonElement>("obs-connect");
  btn.disabled = true;
  obsStatus("OBS : connexion…", "");
  try {
    await obs.connect(port, password);
    $<HTMLInputElement>("obs-pass").value = "";
    if (keyStore) {
      if (keep) saveObsLogin(keyStore, port, password);
      else forgetObsLogin(keyStore);
    }
    try {
      localStorage.setItem(OBS_PORT_KEY, String(port));
    } catch {}
    btn.textContent = "Déconnecter";
    obsStatus("OBS : relié", "ok");
    log({ at: Date.now(), kind: "info", text: "OBS connecté : les actions OBS sont actives." });
    // Sources restées déplacées (page fermée ou OBS coupé en pleine scène) : remises à leur place.
    void engine.restorePendingObs();
    void fillClubSources();
  } catch (err) {
    obsStatus("OBS : échec", "bad");
    log({ at: Date.now(), kind: "error", text: (err as Error).message });
  } finally {
    btn.disabled = false;
  }
}
engine.onSlow = () => obsStatus("OBS : moteur ralenti", "warn");
// « Se souvenir sur ce PC » : reconnexion automatique au chargement de la page.
{
  const saved = keyStore ? loadObsLogin(keyStore) : null;
  if (saved && !programme) {
    remember.checked = true;
    $<HTMLInputElement>("obs-port").value = String(saved.port);
    void connectObs(saved.port, saved.password, true);
  }
}

// ---------- Onglets ----------
const tabs = mountTabs(document, keyStore);
$("chat-pill").addEventListener("click", () => tabs.open("reglages", "chan"));
$("voice-pill").addEventListener("click", () => tabs.open("reglages", "vol"));
$("obs-pill").addEventListener("click", () => {
  // Dans le programme, OBS se relie dans ses Réglages.
  if (programme) window.top!.postMessage({ kos: "cockpit-open", href: appUrl("app.html#reglages") }, location.origin);
  else tabs.open("reglages", "obs-port");
});

// ---------- Scène « K-OS Club » ----------
const CLUB_VTUBER_KEY = "kos.club.vtuber";
function clubFb(kind: "ok" | "err", text: string) {
  fb("club-fb", kind, text);
}
async function fillClubSources() {
  const sel = $<HTMLSelectElement>("club-vtuber");
  if (!obs.connected) return;
  try {
    const { inputs } = await obs.request<{ inputs: { inputName: string }[] }>("GetInputList");
    let saved = "";
    try {
      saved = localStorage.getItem(CLUB_VTUBER_KEY) ?? "";
    } catch {}
    const { scenes: obsScenes } = await obs.request<{ scenes: { sceneName: string }[] }>("GetSceneList");
    const c = vtuberChoices(
      inputs.map((i) => i.inputName),
      obsScenes.map((s) => s.sceneName).reverse(),
    );
    const group = (label: string, names: string[]) => {
      const g = document.createElement("optgroup");
      g.label = label;
      g.append(...names.map((n) => new Option(n, n)));
      return g;
    };
    sel.replaceChildren(new Option("— choisis ta scène ou source vtuber —", ""), group("Scènes (conseillé : tes cosmétiques suivent)", c.scenes), group("Sources", c.sources));
    if ([...c.scenes, ...c.sources].includes(saved)) sel.value = saved;
    await showClubState();
  } catch {
    /* OBS occupé : on réessaiera au prochain clic */
  }
}
async function showClubState() {
  const c = await checkClub(obs, me, $<HTMLSelectElement>("club-vtuber").value);
  const mark = (ok: boolean, label: string) => `${ok ? "✓" : "✗"} ${label}`;
  $("club-state").textContent = c.scene
    ? `Club : ${[mark(c.fond, "fond"), mark(c.vtuber, "vtuber"), mark(c.devant, "devant")].join(" · ")}. Ajoute la scène « K-OS Club » en plein écran dans ta scène de stream.`
    : "Pas encore de scène « K-OS Club » dans OBS.";
}
$("club-vtuber").addEventListener("change", () => {
  try {
    localStorage.setItem(CLUB_VTUBER_KEY, $<HTMLSelectElement>("club-vtuber").value);
  } catch {}
  if (obs.connected) void showClubState().catch(() => {});
});
$("club-check").addEventListener("click", async () => {
  if (!obs.connected) return clubFb("err", "Connecte OBS d'abord.");
  await fillClubSources();
});
$("club-create").addEventListener("click", async () => {
  if (!obs.connected) return clubFb("err", "Connecte OBS d'abord.");
  const vtuber = $<HTMLSelectElement>("club-vtuber").value;
  if (!vtuber) return clubFb("err", "Choisis d'abord la source de ton vtuber.");
  const btn = $<HTMLButtonElement>("club-create");
  btn.disabled = true;
  try {
    const steps = await ensureClub(obs, me, vtuber);
    clubFb("ok", steps.length ? steps.join(" ") : "Le Club était déjà complet.");
    await showClubState();
  } catch (e) {
    clubFb("err", `OBS a refusé : ${(e as Error).message}`);
  } finally {
    btn.disabled = false;
  }
});
obs.onClose = () => {
  $("obs-connect").textContent = "Connecter OBS";
  obsStatus("OBS : coupé", "bad");
  log({ at: Date.now(), kind: "error", text: "Liaison OBS perdue (OBS fermé ?)." });
};
if (programme) {
  // OBS se relie une seule fois, dans les Réglages du programme.
  const coupee = obs.onClose;
  const lien = new ObsLien(obs, () => (window.top as Window & { kosObs?: () => Promise<ReglagesObs | null> }).kosObs?.() ?? Promise.resolve(null));
  const fermee = obs.onClose;
  obs.onClose = () => (fermee?.(), coupee?.());
  $("part-obs").hidden = $("note-dock").hidden = true;
  lien.onEtat((e) => {
    if (e !== "ok") return obsStatus(e === "absent" ? "OBS : pas relié" : "OBS : pas relié", "");
    obsStatus("OBS : relié", "ok");
    void engine.restorePendingObs();
    void fillClubSources();
  });
  lien.demarrer();
}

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
  renderList();
  phraseView?.refresh();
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

$("sounds-export").addEventListener("click", async () => {
  if (!sounds.length) return mediaFb("err", "Aucun son à exporter.");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await exporterSons());
  a.download = "mes-sons.kossons";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
});
$("sounds-restore").addEventListener("click", () => $("sounds-pack").click());
$("sounds-pack").addEventListener("change", async () => {
  const input = $<HTMLInputElement>("sounds-pack");
  const f = input.files?.[0];
  input.value = "";
  if (!f) return;
  try {
    const { ajoutes, refuses } = await importerSons(f);
    mediaFb(refuses.length ? "err" : "ok", [`${ajoutes} son${ajoutes > 1 ? "s" : ""} repris ✓`, ...refuses].join(" · "));
  } catch (e) {
    mediaFb("err", (e as Error).message);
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

/** Champs des blocs son / Terminal / OBS de la recette. */
const stepFieldCtx: FieldContext = {
  sounds: () => sounds,
  onSoundAdded: () => refreshSounds(),
  obs: () => obs,
  onChange: () => {},
  feedback: (text) => fb("e-fb", "ok", text),
};

// ---------- Liste des protocoles ----------

let protocols: Record<string, Protocol> = {};
const names = (): PhraseNames => ({ scenes, elements, sounds });

function renderList() {
  const box = $("plist");
  box.replaceChildren();
  const list = Object.values(protocols).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) box.innerHTML = `<p class="empty">Aucune réaction : crée la première avec « Nouvelle réaction ».</p>`;
  for (const p of list) {
    const row = document.createElement("div");
    row.className = `proto${p.enabled ? "" : " off"}`;
    row.innerHTML = `<input type="checkbox" class="sw" title="Activer / désactiver" /><span class="nm"></span><span class="acts"></span><span class="tr"></span>`;
    const sw = row.querySelector<HTMLInputElement>(".sw")!;
    sw.checked = p.enabled;
    sw.setAttribute("aria-label", `Activer ${p.name}`);
    sw.addEventListener("change", () => update(ref(db, `relog/protocols/${me}/list/${p.id}`), { enabled: sw.checked }));
    const { recipe, scene } = migrateProtocol(p);
    const n = names();
    if (scene && !scenes[scene.id]) n.scenes = { ...scenes, [scene.id]: scene };
    const phrase = phraseOf(recipe);
    row.querySelector(".nm")!.textContent = phraseLine(p.trigger, phrase, n, recipe.length);
    const tr = row.querySelector<HTMLElement>(".tr")!;
    const wrong = missing(p.trigger, phrase ?? [{ type: "emote-rain", ...RAIN_DEFAULTS }], n, true);
    // Le nom proposé répète la phrase : seul un nom choisi s'affiche.
    const own = phrase && p.name === phraseName(p.trigger, phrase, n) ? "" : p.name;
    tr.textContent = [own, wrong?.text].filter(Boolean).join(" · ");
    tr.classList.toggle("missing", !!wrong);
    const away = [...new Set((phrase ?? []).flatMap((b) => (b.type === "element-react" && elements[b.element] && !engine.elements.live[b.element] ? [b.element] : [])))];
    for (const id of away) {
      const d = document.createElement("div");
      d.className = "off-air";
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn-sm";
      b.textContent = "Mettre à l'écran";
      b.addEventListener("click", () => {
        if (engine.elements.show(id) === "full") fb("list-fb", "err", FULL_SCREEN);
      });
      d.append(`« ${elements[id].name} » n'est pas à l'écran.`, b);
      row.appendChild(d);
    }
    const acts = row.querySelector(".acts")!;
    const mk = (label: string, cls = "") => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn-sm ${cls}`.trim();
      b.textContent = label;
      acts.appendChild(b);
      return b;
    };
    const play = mk("Essayer");
    play.title = "Essayer avec le texte de test";
    play.setAttribute("aria-label", `Essayer ${p.name}`);
    play.addEventListener("click", () => {
      const t = essayer(p);
      fb("list-fb", t.ok ? "ok" : "err", t.texte);
    });
    mk("Modifier").addEventListener("click", () => openReaction(p));
    let armed = false;
    const del = mk("✕", "danger");
    del.title = "Supprimer (cliquer deux fois)";
    del.setAttribute("aria-label", `Supprimer ${p.name}`);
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
  renderScenes();
}

onValue(listRef, (snap) => {
  const raw = (snap.val() ?? {}) as Record<string, Protocol>;
  protocols = {};
  for (const [id, p] of Object.entries(raw)) protocols[id] = {
    ...p,
    id,
    steps: Array.isArray(p.steps) ? p.steps : [],
    // Firebase n'enregistre pas une liste vide.
    ...(p.trigger?.kind === "users" ? { trigger: { kind: "users", users: Object.values(p.trigger.users ?? {}) } } : {}),
  };
  engine.protocols = Object.values(protocols);
  renderList();
  phraseView?.refresh();
});

const FULL_SCREEN = "6 éléments sont déjà à l'écran : retires-en un dans l'onglet « À l'écran ».";
const REFUSED = "Transmission refusée : rien n'est enregistré.";

/** Joue une réaction enregistrée, pour le bouton « Essayer » et la page « Tester ». */
function essayer(p: Protocol): ResultatTest {
  const { recipe, scene } = migrateProtocol(p);
  const phrase = phraseOf(recipe);
  if (phrase) {
    const extra: Record<string, Scene> = scene ? { [scene.id]: scenes[scene.id] ?? scene } : {};
    const t = tryPhrase(p, phrase, extra);
    return { ok: t.ok, texte: t.text };
  }
  // Un essai n'attend pas le délai entre deux déclenchements.
  engine.trigger({ ...p, cooldown: 0 }, "Test", $<HTMLInputElement>("test-text").value);
  return { ok: true, texte: engine.settings.paused ? "La file est en pause : l'essai partira quand tu la relances." : "Essai lancé." };
}
window.kosTests = {
  liste: () =>
    Object.values(protocols)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const { recipe, scene } = migrateProtocol(p);
        const n = names();
        if (scene && !scenes[scene.id]) n.scenes = { ...scenes, [scene.id]: scene };
        const ligne = phraseLine(p.trigger, phraseOf(recipe), n, recipe.length);
        return { id: p.id, nom: p.name, dit: `${ligne === p.name ? "" : ligne}${p.enabled ? "" : `${ligne === p.name ? "" : " · "}éteinte pour les viewers`}`, groupe: "reaction" as const };
      }),
  async lancer(id) {
    const p = protocols[id];
    return p ? essayer(p) : { ok: false, texte: "Cette réaction n'existe plus." };
  },
};

/** Joue une phrase, enregistrée ou non ; renvoie ce qu'il faut dire. */
function tryPhrase(p: Protocol, blocks: PhraseBlock[], extra: Record<string, Scene>): { ok: boolean; text: string } {
  const moves = elementsWithMoves(blocks, elements);
  if ("full" in moves) return { ok: false, text: fullElement(moves.full) };
  const used = [...new Set(blocks.flatMap((b) => (b.type === "element-react" ? [b.element] : [])))].flatMap((id) => elements[id] ?? []);
  const away = used.filter((e) => !engine.elements.live[e.id]);
  const show = used.map((e) => moves.changed.find((c) => c.id === e.id) ?? e).filter((e) => moves.changed.includes(e) || away.some((a) => a.id === e.id));
  if (engine.tryProtocol(p, $<HTMLInputElement>("test-text").value, extra, show) === "full") return { ok: false, text: FULL_SCREEN };
  if (engine.settings.paused) return { ok: true, text: "La file est en pause : l'essai partira quand tu la relances." };
  return { ok: true, text: away.length ? `Essai lancé. ${away.map((e) => `« ${e.name} »`).join(" et ")} : mis à l'écran, et y reste.` : "Essai lancé." };
}
const fullElement = (name: string) => `« ${name} » a déjà 10 états : retires-en un dans l'onglet « À l'écran ».`;

/** Enregistre les mouvements et les scènes utilisés, puis le protocole au format recette. */
async function writeProtocol(p: Protocol, newScenes: Record<string, Scene>, existed: boolean) {
  const cur = protocols[p.id];
  if (existed && !cur) throw new Error("Cette réaction a été supprimée entre-temps : annule, puis crée-en une nouvelle.");
  const recipe = p.recipe ?? [];
  const moves = elementsWithMoves(recipe, elements);
  if ("full" in moves) throw new Error(fullElement(moves.full));
  // L'ancienne liste d'étapes et l'ancienne timeline ne servent plus (leur scène est enregistrée juste avant).
  const clean: Record<string, unknown> = { ...p, steps: [], format: 2, enabled: cur?.enabled ?? p.enabled }; // l'interrupteur de la liste a pu changer
  delete clean.timeline;
  delete clean.mode;
  const used = sceneIdsUsed(recipe);
  try {
    for (const e of moves.changed) await storeElement(e);
    for (const s of Object.values(newScenes)) if (used.includes(s.id)) await saveScene(me, s);
    await set(ref(db, `relog/protocols/${me}/list/${p.id}`), JSON.parse(JSON.stringify(clean)));
  } catch {
    throw new Error(REFUSED);
  }
}

const blank = (): Protocol => ({ id: push(listRef).key!, name: "", enabled: true, trigger: { kind: "command", command: "", who: "all" }, steps: [], cooldown: 5, maxChars: 250, format: 2 });

$("new-proto").addEventListener("click", () => {
  const all = Object.keys(elements);
  openPhrase(blank(), [{ type: "element-react", element: all.length === 1 ? all[0] : "", state: all.length === 1 ? moveStateId("saute") : "", wait: false }], true);
});
$("new-other").addEventListener("click", () => {
  const tpl = $<HTMLSelectElement>("new-tpl").value;
  const p = blank();
  if (tpl === "empty") return openEditor({ ...p, name: "Nouvelle réaction", trigger: { kind: "command", command: "!", who: "all" }, recipe: [] });
  const { protocol, scene } = tirTemplate(p.id, tpl === "tir" ? "feed" : "surcharge");
  openEditor(protocol, { [scene.id]: scene });
  $("tir-help").hidden = false;
});

/** Ouvre une réaction : en phrase si sa recette le permet, sinon en recette détaillée. */
function openReaction(p: Protocol) {
  const { recipe, scene } = migrateProtocol(p);
  const phrase = phraseOf(recipe);
  if (phrase) openPhrase(p, phrase, false, scene && !scenes[scene.id] ? { [scene.id]: scene } : {});
  else openEditor(p);
}

const stateUsage = (id: string, state: string) => Object.values(protocols).filter((q) => usesState(migrateProtocol(q).recipe, id, state)).length;

// ---------- Phrase ----------

/** Pendant qu'on modifie une réaction, elle prend la place de la liste. */
function montrerListe() {
  const edite = !$("phrase").hidden || !$("editor").hidden;
  const revient = !edite && $("liste-zone").hidden;
  $("liste-zone").hidden = edite;
  $("edition").hidden = !edite;
  if (revient) $("new-proto").focus({ preventScroll: true });
}
const titreEdition = (existe: boolean, nom: string) => ($("titre-edition").textContent = existe ? `Modifier « ${nom} »` : "Nouvelle réaction");

function closePhrase() {
  phraseView?.destroy();
  phraseView = null;
  $("phrase").hidden = true;
  montrerListe();
}
function openPhrase(p: Protocol, blocks: PhraseBlock[], fresh: boolean, extra: Record<string, Scene> = {}) {
  closeEditor();
  closePhrase();
  $("phrase").hidden = false;
  montrerListe();
  const existed = !!protocols[p.id];
  titreEdition(existed, p.name);
  const ctx: PhraseContext = {
    names,
    voices: () => voices,
    rewards: async () => (current() ? (await listRewards()).all.map((r) => ({ id: r.id, title: r.title, unseen: !r.is_user_input_required && r.should_redemptions_skip_request_queue })) : null),
    capture: (on) => {
      if (!chat) return null;
      engine.captureReward = (rewardId) => (stopCapture(), on(rewardId, ""));
      engine.captureRedemption = (r) => (stopCapture(), on(r.rewardId, r.rewardTitle));
      return stopCapture;
    },
    importSound: async (f) => {
      const s = await addSound(f);
      await refreshSounds();
      return s;
    },
    newSceneId: () => newSceneId(me),
    sceneShared: (id) => Object.values(protocols).some((q) => q.id !== p.id && sceneIdsUsed(migrateProtocol(q).recipe).includes(id)),
    openScene: openSceneStudio,
    newElement: newElementCtx,
    customize: async (id, state) => {
      const r = elementsWithMoves([{ type: "element-react", element: id, state, wait: false }], elements);
      if ("full" in r) throw new Error(fullElement(r.full));
      for (const e of r.changed) await storeElement(e);
      openElementState(id, state);
    },
    resetMove: (id, state) => (elements[id] ? storeElement(resetMove(elements[id], state)) : Promise.resolve()),
    usage: stateUsage,
    save: async (d: PhraseDraft) => {
      await writeProtocol(d.protocol, d.scenes, existed);
      fb("list-fb", "ok", "Réaction enregistrée ✓");
    },
    tryOut: (d) => tryPhrase(d.protocol, phraseOf(d.protocol.recipe ?? []) ?? [], d.scenes),
    openRecipe: (d) => openEditor(d.protocol, d.scenes),
    close: closePhrase,
  };
  phraseView = mountPhrase($("phrase"), p, blocks, fresh, extra, ctx);
  $("edition").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// ---------- Éditeur ----------

const form = $<HTMLFormElement>("editor");

function openEditor(p: Protocol, extra: Record<string, Scene> = {}) {
  closePhrase();
  closeEditor();
  editing = structuredClone(p);
  editingExisted = !!protocols[p.id];
  const { recipe, scene } = migrateProtocol(editing);
  editing.recipe = recipe;
  pendingScenes = { ...extra, ...(scene && !scenes[scene.id] ? { [scene.id]: scene } : {}) };
  form.hidden = false;
  montrerListe();
  titreEdition(editingExisted, editing.name);
  $<HTMLInputElement>("e-name").value = editing.name;
  $<HTMLSelectElement>("e-trigger").value = editing.trigger.kind;
  $<HTMLInputElement>("e-cooldown").value = String(editing.cooldown);
  $<HTMLInputElement>("e-max").value = String(editing.maxChars);
  const t = editing.trigger;
  $<HTMLInputElement>("e-cmd").value = t.kind === "command" ? t.command : "!tts";
  $<HTMLSelectElement>("e-who").value = t.kind === "command" ? t.who : "broadcaster";
  $<HTMLInputElement>("e-users").value = t.kind === "users" ? t.users.join(", ") : "";
  const rule = normalizeSpamRule(t.kind === "emote-spam" ? t : null);
  $<HTMLInputElement>("e-emote").value = rule.emote;
  $<HTMLInputElement>("e-people").value = String(rule.people);
  $<HTMLInputElement>("e-seconds").value = String(rule.seconds);
  const ev = normalizeEventRule(t.kind === "event" ? t : null);
  for (const k of ["sub", "gift", "raid"] as const) $<HTMLInputElement>(`e-ev-${k}`).checked = ev[k];
  showTrigger();
  recipeView = mountRecipe($("steps"), editing.recipe, recipeCtx);
  $("edition").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/** Ferme l'éditeur de recette sans enregistrer. */
function closeEditor() {
  editing = null;
  pendingScenes = {};
  recipeView = null;
  stopCapture();
  form.hidden = true;
  $("tir-help").hidden = true;
  montrerListe();
}

/** Scènes visibles dans l'éditeur : la bibliothèque + celles en attente. */
const allScenes = () => ({ ...scenes, ...pendingScenes });

/** Ouvre le studio sur une scène (une scène en attente est enregistrée au premier « Enregistrer »). */
function openSceneStudio(id: string) {
  const scene = allScenes()[id];
  if (!scene) return;
  openStudio({
    title: scene.name,
    timeline: normalizeTimeline(scene.timeline),
    voices: () => voices,
    testText: () => $<HTMLInputElement>("test-text").value,
    actor: me,
    media: () => media,
    sounds: () => sounds,
    onSoundAdded: () => refreshSounds(),
    obs: () => obs,
    loop: scene.loop === true,
    onTest: (t, loop) => {
      if (!loop) return engine.testScene({ ...scene, timeline: t }, $<HTMLInputElement>("test-text").value);
      return engine.testMode({ ...scene, timeline: t }) === "on" ? "Mode allumé ◉ (reclique pour l'éteindre)" : "Mode éteint ○";
    },
    onSave: async (t, loop) => {
      const { loop: _old, ...cur } = allScenes()[id] ?? scene;
      await saveScene(me, { ...cur, timeline: t, ...(loop ? { loop: true } : {}) });
      delete pendingScenes[id];
    },
  });
}

async function createScene(name: string) {
  const s: Scene = { id: newSceneId(me), name: name.slice(0, 60), timeline: normalizeTimeline({}) };
  await saveScene(me, s);
  scenes = { ...scenes, [s.id]: s };
  return s.id;
}

const recipeCtx = {
  ...stepFieldCtx,
  voices: () => voices,
  scenes: allScenes,
  // Un mouvement tout prêt choisi dans une phrase n'est ajouté à l'élément qu'à l'enregistrement.
  elements: () => {
    const m = elementsWithMoves(editing?.recipe ?? [], elements);
    return "full" in m ? elements : { ...elements, ...Object.fromEntries(m.changed.map((e) => [e.id, e])) };
  },
  varNames: () => varNames,
  openScene: openSceneStudio,
  createScene,
};

watchScenes(me, (s) => {
  scenes = s;
  engine.scenes = s;
  recipeView?.refresh();
  phraseView?.refresh();
  renderList();
  renderModes();
});

// ---------- Éléments vivants ----------
let elements: Record<string, LivingElement> = {};
/** Enregistre, puis met à jour l'écran si l'élément y est. */
async function storeElement(e: LivingElement) {
  await saveElement(me, e);
  engine.elements.refresh(e.id);
}
/** Crée un élément et le met à l'écran. */
const newElementCtx: NewElementContext = {
  media: () => media,
  upload: (f) => uploadMedia(me, f),
  create: async (name, look) => {
    const e = newElement(newElementId(me), name, "media" in look ? { src: look.media.id, ratio: look.media.h / look.media.w } : look);
    await saveElement(me, e).catch(() => {
      throw new Error("Transmission refusée : élément non créé.");
    });
    elements = { ...elements, [e.id]: e };
    engine.elements.library = elements;
    engine.elements.show(e.id);
    return e.id;
  },
};
/** Ouvre un repos ou un mouvement dans le studio. */
function openElementState(id: string, state: string) {
  const e = elements[id];
  const st = e?.states.find((s) => s.id === state);
  if (!st) return;
  openStudio({
    title: `${e.name} · ${st.name}`,
    timeline: normalizeTimeline(st.timeline),
    voices: () => voices,
    testText: () => $<HTMLInputElement>("test-text").value,
    actor: me,
    media: () => media,
    sounds: () => sounds,
    onSoundAdded: () => refreshSounds(),
    obs: () => obs,
    onTest: () => {
      if (st.kind === "idle") return "L'état au repos se joue tout seul : enregistre et regarde l'écran";
      const r = engine.testReaction(id, state, $<HTMLInputElement>("test-text").value);
      return r === "ok" ? "Mouvement joué (version enregistrée)" : r === "off" ? "Mets l'élément à l'écran pour l'essayer" : "Mouvement pas joué : regarde le journal";
    },
    onSave: async (t) => {
      const cur = elements[id];
      if (!cur?.states.some((s) => s.id === state)) throw new Error("État supprimé");
      // Modifié à la main : il ne suit plus le premier repos (« move » enlevé).
      await storeElement({
        ...cur,
        states: cur.states.map((s) => {
          if (s.id !== state) return s;
          const { move: _base, ...own } = s;
          return { ...own, timeline: t };
        }),
      });
    },
  });
}
const elementsView = mountElements($("elements"), {
  elements: () => elements,
  live: () => engine.elements.live,
  save: storeElement,
  remove: async (id) => {
    engine.elements.hide(id);
    await deleteElement(me, id);
  },
  newElement: newElementCtx,
  show: (id) => engine.elements.show(id),
  hide: (id) => engine.elements.hide(id),
  rest: (id) => engine.elements.rest(id),
  play: (id, state) => engine.testReaction(id, state, $<HTMLInputElement>("test-text").value),
  openState: openElementState,
  usage: stateUsage,
});
const screenMap = mountScreenMap($("screen-map"), {
  elements: () => elements,
  live: () => engine.elements.live,
  image: async (e) => {
    const l = (e.states.find((s) => s.kind === "idle") ?? e.states[0]).timeline.layers.find((x) => x.keys.length);
    if (l?.kind === "avatar" && l.src && AVATARS[l.src]) return avatarUrl(AVATARS[l.src].idle);
    return l?.kind === "image" && l.src ? mediaUrl(me, l.src) : "";
  },
  save: storeElement,
});
watchElements(me, (e) => {
  elements = e;
  engine.elements.library = e;
  elementsView.refresh();
  screenMap.refresh();
  recipeView?.refresh();
  phraseView?.refresh();
  renderList();
});
let shownIds = "";
watchLive(me, (live) => {
  const ids = (o: object) => Object.keys(o).sort().join();
  engine.elements.setLive(live);
  // Une réaction ne redessine pas la carte (menu ouvert, « Sûr ? » en cours).
  if (ids(live) === shownIds) return;
  shownIds = ids(live);
  elementsView.refresh();
  screenMap.refresh();
  renderList();
});

// ---------- Mode (scène en boucle) ----------
function renderModes() {
  const box = $("mode-list");
  const loops = Object.values(scenes).filter((s) => s.loop).sort((a, b) => a.name.localeCompare(b.name));
  // Mode allumé par « Tester » (scène pas encore enregistrée en boucle) : affiché aussi, pour pouvoir l'éteindre.
  const live = engine.modeScene;
  if (live && !loops.some((s) => s.id === live)) loops.unshift({ ...(allScenes()[live] ?? { id: live, timeline: normalizeTimeline({}) }), name: `${engine.modeName ?? allScenes()[live]?.name ?? "Scène"} (test)` } as Scene);
  if (!loops.length) {
    box.innerHTML = `<span class="hint">Aucune scène en boucle.</span>`;
    return;
  }
  const cur = engine.modeScene;
  box.replaceChildren(
    ...loops.map((s) => {
      const row = document.createElement("div");
      row.className = `mode-row${cur === s.id ? " on" : ""}`;
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = `${s.name}${cur === s.id ? " : allumée" : ""}`;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn-sm";
      b.textContent = cur === s.id ? "Éteindre" : "Allumer";
      b.addEventListener("click", () => (cur === s.id ? engine.stopMode() : engine.startMode(s.id)));
      row.append(name, b);
      return row;
    }),
  );
}
engine.onMode = () => renderModes();

// ---------- Musique (tempo tiré des niveaux audio d'OBS) ----------
const tracker = new TempoTracker();
let musicSource = "";
const musicInputs = new Set<string>();
let lastSound = 0;
let beatTimer: ReturnType<typeof setTimeout> | undefined;
function applyMusicSettings(raw: unknown) {
  const m = (raw && typeof raw === "object" ? raw : {}) as { source?: unknown; sensitivity?: unknown; minGapMs?: unknown };
  musicSource = typeof m.source === "string" ? m.source : "";
  const sens = typeof m.sensitivity === "number" ? Math.max(0, Math.min(1, m.sensitivity)) : DEFAULT_DETECT.sensitivity;
  const gap = typeof m.minGapMs === "number" ? Math.max(150, Math.min(600, Math.round(m.minGapMs))) : DEFAULT_DETECT.minGapMs;
  tracker.setOpts({ sensitivity: sens, minGapMs: gap });
  if (document.activeElement !== $("music-sens")) $<HTMLInputElement>("music-sens").value = String(sens);
  if (document.activeElement !== $("music-gap")) $<HTMLInputElement>("music-gap").value = String(gap);
  fillMusicSources();
}
function fillMusicSources() {
  const sel = $<HTMLSelectElement>("music-source");
  const names = [...new Set([...musicInputs, ...(musicSource ? [musicSource] : [])])].sort((a, b) => a.localeCompare(b));
  const opts = [new Option(names.length ? "— choisir —" : "— connecte OBS —", ""), ...names.map((n) => new Option(n, n))];
  if (sel.options.length === opts.length && [...sel.options].every((o, i) => o.value === opts[i].value)) {
    sel.value = musicSource;
    return;
  }
  sel.replaceChildren(...opts);
  sel.value = musicSource;
}
const saveMusic = () =>
  update(settingsRef, { music: { source: musicSource, sensitivity: Number($<HTMLInputElement>("music-sens").value), minGapMs: Number($<HTMLInputElement>("music-gap").value) } }).catch(() => {});
$("music-source").addEventListener("change", () => {
  musicSource = $<HTMLSelectElement>("music-source").value;
  lastSound = performance.now();
  saveMusic();
});
$("music-sens").addEventListener("change", saveMusic);
$("music-gap").addEventListener("change", saveMusic);
function showTempo() {
  const t = engine.tempo;
  $("music-bpm").textContent = t ? `${Math.round(t.bpm)} BPM` : "Pas de tempo.";
}
function flashBeat() {
  $("music-beat").classList.add("on");
  clearTimeout(beatTimer);
  beatTimer = setTimeout(() => $("music-beat").classList.remove("on"), 90);
}
$("music-tap").addEventListener("click", () => {
  flashBeat();
  const t = tracker.tap(serverNow());
  if (t) {
    engine.setTempo(t);
    showTempo();
  }
});
obs.onEvent = (type, data) => {
  if (type !== "InputVolumeMeters" || !Array.isArray(data?.inputs)) return;
  let fresh = false;
  for (const i of data.inputs) if (typeof i?.inputName === "string" && !musicInputs.has(i.inputName)) (musicInputs.add(i.inputName), (fresh = true));
  if (fresh) fillMusicSources();
  if (!musicSource) return;
  const input = data.inputs.find((i: { inputName?: string }) => i?.inputName === musicSource);
  const level = input ? levelOf(input.inputLevelsMul) : 0;
  $("music-level").style.width = `${Math.min(100, Math.round(Math.sqrt(level) * 100))}%`;
  const now = performance.now();
  if (level > 0.001) lastSound = now;
  $("music-help").textContent =
    now - lastSound > 3000 ? "Aucun son sur cette source (coupée, ou pas la bonne ?)." : "Si ta voix fait clignoter le voyant, capture seulement l'appli musique dans une source à part. Les scènes en rythme « musique » suivent ce tempo.";
  const r = tracker.push(level, serverNow());
  if (r.beat) flashBeat();
  if (r.tempo) {
    engine.setTempo(r.tempo);
    showTempo();
  }
};
watchVars(me, (v) => {
  engine.vars = v;
  varNames = Object.keys(v).sort();
  varsLoaded = true;
  maybeResetVars();
  renderVars(v);
});

// ---------- Variables ----------

let varsLoaded = false;
let engineStarted = false;
let varsReset = false;
/** Une seule fois, quand le moteur tourne vraiment (chat connecté) et que les variables sont lues. */
function maybeResetVars() {
  if (!varsLoaded || !engineStarted || varsReset) return;
  varsReset = true;
  engine.resetSessionVars();
}

const asValue = (raw: string): number | string => toNumber(raw) ?? raw;

function renderVars(v: Record<string, VarDef>) {
  const box = $("vlist");
  box.replaceChildren();
  const names = Object.keys(v).sort();
  if (!names.length) {
    box.innerHTML = `<span class="hint">Aucune variable. Un bloc « Variable » en crée une automatiquement.</span>`;
    return;
  }
  const head = document.createElement("div");
  head.className = "vrow vhead";
  head.innerHTML = "<span>Nom</span><span>Valeur</span><span>Départ</span><span>Gardée</span>";
  box.appendChild(head);
  for (const name of names) {
    const d = v[name];
    const row = document.createElement("div");
    row.className = "vrow";
    const nm = document.createElement("span");
    nm.className = "nm";
    nm.textContent = name;
    nm.title = `{var:${name}}`;
    const val = document.createElement("input");
    val.value = String(d.value);
    val.setAttribute("aria-label", `Valeur de ${name}`);
    val.addEventListener("change", () => saveVar(me, name, { ...d, value: asValue(val.value) }));
    const ini = document.createElement("input");
    ini.value = String(d.initial);
    ini.setAttribute("aria-label", `Valeur de départ de ${name}`);
    ini.addEventListener("change", () => saveVar(me, name, { ...d, initial: asValue(ini.value) }));
    const keep = document.createElement("input");
    keep.type = "checkbox";
    keep.checked = d.persist;
    keep.title = "Gardée entre les lives";
    keep.setAttribute("aria-label", `Garder ${name} entre les lives`);
    keep.addEventListener("change", () => saveVar(me, name, { ...d, persist: keep.checked }));
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "btn-sm";
    reset.textContent = "↺";
    reset.title = "Remettre à la valeur de départ";
    reset.addEventListener("click", () => saveVar(me, name, { ...d, value: d.initial }));
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn-sm danger";
    del.textContent = "✕";
    del.title = "Supprimer (cliquer deux fois)";
    let armed = false;
    del.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        del.textContent = "Sûr ?";
        setTimeout(() => ((armed = false), (del.textContent = "✕")), 2500);
        return;
      }
      deleteVar(me, name);
    });
    row.append(nm, val, ini, keep, reset, del);
    box.appendChild(row);
  }
}

$("new-var").addEventListener("click", async () => {
  const input = $<HTMLInputElement>("new-var-name");
  const name = cleanVarName(input.value);
  if (!name) return fb("var-fb", "err", "Nom vide : lettres, chiffres ou _.");
  if (engine.vars[name]) return fb("var-fb", "err", `« ${name} » existe déjà.`);
  await saveVar(me, name, { initial: 0, value: 0, persist: false });
  input.value = "";
  fb("var-fb", "ok", `Variable « ${name} » créée ✓`);
});

// ---------- Scènes ----------

function sceneUsage(id: string) {
  return Object.values(protocols).filter((p) => sceneIdsUsed(migrateProtocol(p).recipe).includes(id)).length;
}

function renderScenes() {
  const box = $("slist");
  box.replaceChildren();
  const list = Object.values(scenes).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) {
    box.innerHTML = `<p class="empty">Aucune scène enregistrée. Donne un nom ci-dessous pour créer la première.</p>`;
    return;
  }
  for (const sc of list) {
    const used = sceneUsage(sc.id);
    const row = document.createElement("div");
    row.className = "proto";
    row.innerHTML = `<span></span><span class="nm"></span><span class="acts"></span><span class="tr"></span>`;
    const nm = row.querySelector<HTMLElement>(".nm")!;
    nm.textContent = sc.name;
    nm.title = "Cliquer pour renommer";
    nm.style.cursor = "text";
    nm.addEventListener("click", () => {
      const inp = document.createElement("input");
      inp.value = sc.name;
      inp.maxLength = 60;
      inp.setAttribute("aria-label", "Nom de la scène");
      nm.replaceChildren(inp);
      inp.focus();
      inp.select();
      const done = () => {
        const n = inp.value.trim().slice(0, 60);
        if (n && n !== sc.name) saveScene(me, { ...sc, name: n });
        else nm.textContent = sc.name;
      };
      inp.addEventListener("blur", done, { once: true });
      inp.addEventListener("keydown", (e) => e.key === "Enter" && inp.blur());
    });
    row.querySelector(".tr")!.textContent = used ? `utilisée par ${used} réaction${used > 1 ? "s" : ""}` : "utilisée par aucune réaction";
    const acts = row.querySelector(".acts")!;
    const mk = (label: string, title: string, cls = "") => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn-sm ${cls}`.trim();
      b.textContent = label;
      b.title = title;
      acts.appendChild(b);
      return b;
    };
    mk("Essayer", sc.loop ? "Allumer ou éteindre ce mode (scène en boucle)" : "Jouer cette scène sur ton overlay").addEventListener("click", () => (sc.loop ? engine.testMode(sc) : engine.testScene(sc, $<HTMLInputElement>("test-text").value)));
    mk("Modifier", "Modifier dans le studio").addEventListener("click", () => openSceneStudio(sc.id));
    mk("Dupliquer", "Copier cette scène").addEventListener("click", () => saveScene(me, { ...structuredClone(sc), id: newSceneId(me), name: `${sc.name} (copie)`.slice(0, 60) }));
    const del = mk("✕", "Supprimer", "danger");
    let clicks = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    del.addEventListener("click", () => {
      clicks++;
      clearTimeout(timer);
      timer = setTimeout(() => ((clicks = 0), (del.textContent = "✕")), 3000);
      const needed = used ? 3 : 2;
      if (clicks >= needed) {
        deleteScene(me, sc.id);
        return;
      }
      del.textContent = used && clicks === 2 ? `Utilisée par ${used} : vraiment ?` : "Sûr ?";
    });
    box.appendChild(row);
  }
}

$("new-scene").addEventListener("click", async () => {
  const input = $<HTMLInputElement>("new-scene-name");
  const name = input.value.trim();
  if (!name) return fb("scene-fb", "err", "Donne un nom à la scène.");
  const id = await createScene(name);
  input.value = "";
  fb("scene-fb", "ok", "Scène créée ✓");
  openSceneStudio(id);
});

function showTrigger() {
  const kind = $<HTMLSelectElement>("e-trigger").value;
  $("t-reward").hidden = kind !== "reward";
  $("t-command").hidden = kind !== "command";
  $("t-users").hidden = kind !== "users";
  $("t-emote").hidden = kind !== "emote-spam";
  $("t-event").hidden = kind !== "event";
  const t = editing?.trigger;
  $("reward-state").textContent = t?.kind === "reward" && t.rewardId ? `Liée à « ${t.label} » ✓` : "Pas encore liée à une récompense.";
}
$("e-trigger").addEventListener("change", () => {
  // Emote spammée : 60 s entre deux pluies par défaut (sinon le chat la relance sans arrêt).
  if ($<HTMLSelectElement>("e-trigger").value === "emote-spam" && !Number($<HTMLInputElement>("e-cooldown").value)) $<HTMLInputElement>("e-cooldown").value = "60";
  showTrigger();
});

$("reward-link").addEventListener("click", () => {
  if (!chat) return fb("e-fb", "err", "Connecte d'abord ta chaîne Twitch (onglet Réglages).");
  $("capture").hidden = false;
  const link = (rewardId: string, user: string, title = "") => {
    stopCapture();
    if (!editing) return;
    editing.trigger = { kind: "reward", rewardId, label: $<HTMLInputElement>("e-name").value.trim() || "Récompense" };
    showTrigger();
    log({ at: Date.now(), kind: "info", text: `Récompense ${title && `« ${title} » `}reconnue (envoyée par ${user}). Pense à enregistrer.` });
  };
  engine.captureReward = (rewardId, sample) => link(rewardId, sample.user);
  engine.captureRedemption = (r) => link(r.rewardId, r.user, r.rewardTitle);
});
function stopCapture() {
  engine.captureReward = null;
  engine.captureRedemption = null;
  $("capture").hidden = true;
}
$("capture-cancel").addEventListener("click", stopCapture);

$("e-cancel").addEventListener("click", closeEditor);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!editing) return;
  const kind = $<HTMLSelectElement>("e-trigger").value as Trigger["kind"];
  const name = $<HTMLInputElement>("e-name").value.trim().slice(0, 40) || "Réaction";
  let trigger: Trigger;
  if (kind === "reward") trigger = editing.trigger.kind === "reward" ? { ...editing.trigger, label: editing.trigger.label || name } : { kind: "reward", rewardId: "", label: name };
  else if (kind === "command") trigger = { kind: "command", command: $<HTMLInputElement>("e-cmd").value.trim().split(/\s+/)[0] || "!", who: $<HTMLSelectElement>("e-who").value as any };
  else if (kind === "emote-spam")
    trigger = { kind: "emote-spam", ...normalizeSpamRule({ emote: $<HTMLInputElement>("e-emote").value, people: Number($<HTMLInputElement>("e-people").value), seconds: Number($<HTMLInputElement>("e-seconds").value) }) };
  else if (kind === "event") trigger = { kind: "event", sub: $<HTMLInputElement>("e-ev-sub").checked, gift: $<HTMLInputElement>("e-ev-gift").checked, raid: $<HTMLInputElement>("e-ev-raid").checked };
  else trigger = { kind: "users", users: $<HTMLInputElement>("e-users").value.split(",").map((u) => u.trim().toLowerCase().replace(/^@/, "")).filter(Boolean) };
  const p: Protocol = {
    ...editing,
    format: 2,
    name,
    trigger,
    cooldown: Math.max(0, Math.min(3600, Number($<HTMLInputElement>("e-cooldown").value) || 0)),
    maxChars: Math.max(10, Math.min(500, Number($<HTMLInputElement>("e-max").value) || 250)),
  };
  try {
    await writeProtocol(p, pendingScenes, editingExisted);
    fb("list-fb", "ok", "Réaction enregistrée ✓");
    closeEditor();
  } catch (err) {
    fb("e-fb", "err", (err as Error).message);
  }
});
