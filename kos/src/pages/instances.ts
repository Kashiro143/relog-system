import "../theme.css";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import { watchActors } from "../registry";
import { serverNow } from "../relog/serverTime";
import { qrSvg } from "../console/qr";
import { closeInst, killAll, saveSettings, setBan, watchAllInst, type InstAll } from "../instances/data";
import { addClipFile, addClipLink, clipSrc, removeClip, saveClipVolume, watchClips, type ClipItem } from "../instances/clips";
import { startGuard, type Guard, type GuardLog } from "../instances/guard";
import { current as twitchSession } from "../twitch/auth";
import { onEventSubStatus, type EventSubStatus } from "../twitch/eventsub";
import { createReward, listRewards } from "../twitch/rewards";
import { EMPTY_FORM, toBody } from "../twitch/rewardsModel";
import { GUARD_STALE, cleanSettings, type InstSettings } from "../instances/model";

// Dock des Instances viewer : réglages, « Tout couper », instances ouvertes,
// file, refus à rembourser, bibliothèque de clips. Ce dock fait aussi office
// de gardien (voir instances/guard.ts) : il doit rester ouvert pendant le live.

const member = await requireMember();
if (!member.actorId) {
  blockPage("Compte non relié", "Ton compte n'est lié à aucun membre Re:log.");
  throw new Error("no actor");
}
const actor: string = member.actorId;

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const link = `${appUrl("instance.html")}?u=${encodeURIComponent(actor)}`;

const dock = document.getElementById("dock")!;
dock.innerHTML = `
<div class="ins-layout">
  <div class="ins-stack">
    <section class="panel ins-kill">
      <div class="ins-state"><span class="status-dot" id="dot"></span><b id="state">…</b><span class="pill" id="chat">chat : …</span><span class="pill" id="es">achats : …</span></div>
      <div class="btn-row">
        <button class="btn btn-sm" id="toggle">…</button>
        <button class="btn btn-danger" id="kill">⛔ Tout couper</button>
      </div>
      <p class="hint" id="kill-hint">« Tout couper » ferme toutes les instances, vide l'écran et éteint l'outil.</p>
    </section>

    <section class="panel">
      <h4>Ouvertes</h4>
      <div id="open"><p class="empty">Aucune instance ouverte.</p></div>
      <h4 style="margin-top:14px">En attente</h4>
      <div id="queue"><p class="empty">Personne.</p></div>
    </section>

    <section class="panel">
      <h4>Journal</h4>
      <p class="hint">Une ligne rouge = quelqu'un a payé mais rien ne s'est ouvert : rembourse-le à la main sur Twitch. Avec une récompense créée par K-OS et Twitch connecté, K-OS rembourse tout seul.</p>
      <div id="log" class="ins-log"><p class="empty">Rien pour l'instant.</p></div>
    </section>

    <section class="panel">
      <h4>Mes clips</h4>
      <p class="hint">MP4 ou WebM, 10 s et 3 Mo au plus. <b>Tu es responsable des droits.</b> La musique déclenche souvent des alertes DMCA sur Twitch.</p>
      <div class="ins-add">
        <div class="field"><label for="c-name">Nom</label><input id="c-name" maxlength="40" placeholder="Vine boom" /></div>
        <div class="field"><label for="c-vol">Volume</label><input id="c-vol" type="range" min="0" max="1" step="0.05" value="0.8" /></div>
        <div class="field"><label for="c-file">Fichier</label><input id="c-file" type="file" accept="video/mp4,video/webm" /></div>
        <div class="field"><label for="c-link">… ou lien MP4 (GIPHY, Imgur)</label><input id="c-link" placeholder="https://i.imgur.com/….mp4" /></div>
        <div class="btn-row"><button class="btn btn-primary btn-sm" id="c-add">Ajouter</button><span class="feedback" id="c-fb"></span></div>
      </div>
      <div id="clips"><p class="empty">Aucun clip.</p></div>
      <video id="c-preview" class="ins-preview" controls hidden></video>
    </section>
  </div>

  <div class="ins-stack">
    <section class="panel">
      <h4>Récompense</h4>
      <p id="reward" class="hint"></p>
      <div class="btn-row"><button class="btn btn-sm" id="capture">Capturer la récompense</button></div>
      <p class="hint" id="capture-hint" hidden>Achète maintenant la récompense toi-même sur ta chaîne (avec n'importe quel texte) : K-OS la reconnaîtra.</p>
      <div class="ins-create" id="create-box">
        <p class="hint">Pour que K-OS valide et rembourse tout seul, la récompense doit être créée par K-OS (Twitch connecté dans Mon compte).</p>
        <div class="btn-row">
          <div class="field"><label for="r-cost">Prix (points)</label><input id="r-cost" type="number" min="1" value="500" /></div>
          <button class="btn btn-primary btn-sm" id="r-create">Créer « Instance » dans K-OS</button>
        </div>
        <span class="feedback" id="r-fb"></span>
      </div>
    </section>

    <section class="panel">
      <h4>Réglages</h4>
      <div class="field"><label for="s-seconds">Durée d'une instance (secondes, 20 à 300)</label><input id="s-seconds" type="number" min="20" max="300" /></div>
      <div class="field"><label for="s-slots">Instances en même temps (1 à 3)</label><input id="s-slots" type="number" min="1" max="3" /></div>
      <div class="field"><label for="s-gap">Secondes entre deux projectiles (1 à 10)</label><input id="s-gap" type="number" min="1" max="10" /></div>
      <div class="field"><label for="s-volume">Volume maximum des clips</label><input id="s-volume" type="range" min="0" max="1" step="0.05" /></div>
      <label class="check"><input type="checkbox" id="s-aim" /> Le viewer peut viser ailleurs que l'avatar</label>
      <label class="check"><input type="checkbox" id="s-qr" /> QR code affiché sur le stream</label>
      <p class="hint">Place les blocs « Instances » et « Cible avatar » dans <a href="${appUrl("disposition.html")}">Disposition</a>.</p>
    </section>

    <section class="panel">
      <h4>Lien viewer</h4>
      <div class="ins-qr">${qrSvg(link)}</div>
      <div class="share"><input id="link" readonly value="${esc(link)}" aria-label="Lien de la page viewer" /><button class="btn btn-sm" id="copy">Copier</button></div>
      <p class="hint">Mets ce lien dans la description de la récompense : « Ouvre ce lien, puis tape le code affiché ».</p>
    </section>
  </div>
</div>`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let all: InstAll = {};
let settings: InstSettings = cleanSettings(null);
let clips: ClipItem[] = [];
const logLines: GuardLog[] = [];
/** La récompense liée a-t-elle été créée par K-OS ? (null = on ne sait pas : Twitch pas connecté) */
let manageable: boolean | null = null;
let checked = "";
let esStatus: EventSubStatus = "off";

// ---------- Gardien ----------

let guard: Guard | null = null;
let channel = "";
watchActors((actors) => {
  const next = (actors[actor] as { twitch?: string } | undefined)?.twitch ?? "";
  if (next === channel && guard) return;
  channel = next;
  guard?.stop();
  guard = startGuard(actor, channel, addLog, (s) => setChat(s === "connected" ? "ok" : "", s === "connected" ? `chat : #${channel} lu` : "chat : connexion…"));
  if (!channel) setChat("bad", "chat : aucune chaîne Twitch sur ta fiche");
  if (import.meta.env.DEV) (window as unknown as { __instGuard: Guard }).__instGuard = guard;
});

function setChat(cls: string, text: string) {
  $("chat").className = `pill ${cls}`;
  $("chat").textContent = text;
}

const LOG_TEXT: Record<GuardLog["kind"], [string, string]> = {
  opened: ["ok", "instance ouverte"],
  queued: ["", "en file d'attente"],
  closed: ["", "instance finie"],
  captured: ["ok", "récompense reconnue"],
  nocode: ["bad", "a payé, code introuvable : à rembourser"],
  banned: ["bad", "a payé mais est banni : à rembourser"],
  dup: ["bad", "a payé une 2e fois pendant son instance : à rembourser"],
  cut: ["", "coupé par « Tout couper »"],
  cutQueue: ["bad", "retiré de la file par « Tout couper » : à rembourser"],
  refunded: ["ok", "remboursé tout seul"],
};

const WHY: Record<NonNullable<GuardLog["why"]>, string> = {
  nocode: "code introuvable",
  banned: "banni",
  dup: "2e achat pendant son instance",
  paused: "Instances en pause",
  dropped: "retiré de la file",
};

function logText(x: GuardLog): [string, string] {
  if (x.kind !== "refunded") return LOG_TEXT[x.kind];
  const why = x.why ? ` (${WHY[x.why]})` : "";
  return x.refund === true ? ["ok", `remboursé tout seul${why}`] : ["bad", `a payé${why} : à rembourser à la main — ${esc(x.refund ?? "")}`];
}

function addLog(l: GuardLog) {
  logLines.unshift(l);
  logLines.length = Math.min(logLines.length, 40);
  if (l.kind === "captured") {
    $("capture-hint").hidden = true;
    $("capture").textContent = "Capturer la récompense";
  }
  $("log").innerHTML = logLines
    .map((x) => {
      const [cls, text] = logText(x);
      const t = new Date(x.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
      return `<div class="ins-line ${cls}"><span>${t}</span> <b>${esc(x.name)}</b> ${text}</div>`;
    })
    .join("");
}

// ---------- État ----------

watchAllInst(actor, (a) => {
  all = a;
  settings = cleanSettings(a.settings ?? null);
  render();
});
setInterval(render, 1000);

function render() {
  const now = serverNow();
  const alive = settings.on && (all.guard ?? 0) > now - GUARD_STALE;
  $("dot").className = `status-dot ${settings.on ? (alive ? "online" : "") : "offline"}`;
  $("state").textContent = settings.on ? (alive ? "Instances : actives" : "Instances : démarrage…") : "Instances : éteintes";
  $("toggle").textContent = settings.on ? "Mettre en pause" : "Allumer";
  $("reward").textContent = settings.rewardId
    ? `Récompense : reconnue ✔${manageable === null ? "" : manageable ? " · créée par K-OS : validée et remboursée toute seule" : " · créée sur Twitch : rembourse à la main"}`
    : "Aucune récompense reconnue. Crée-la ci-dessous (conseillé), ou crée sur Twitch une récompense AVEC texte obligatoire puis capture-la ici.";
  $("create-box").hidden = manageable === true;
  checkManageable();

  const open = Object.entries(all.open ?? {}).sort((x, y) => x[1].startedAt - y[1].startedAt);
  $("open").innerHTML = open.length
    ? open
        .map(([uid, o]) => {
          const left = Math.max(0, Math.ceil((o.until - now) / 1000));
          const u = all.used?.[uid] ?? {};
          return `<div class="list-item"><span><b>${esc(o.name)}</b> · ${left} s · GIF ${u.gif ?? 0}/${o.gifs} · clip ${u.clip ?? 0}/${o.clips}</span><span class="btn-row"><button class="btn btn-sm" data-close="${uid}">Fermer</button><button class="btn btn-sm btn-danger" data-ban="${uid}" data-login="${esc(o.login)}">Bannir</button></span></div>`;
        })
        .join("")
    : `<p class="empty">Aucune instance ouverte.</p>`;
  const queue = Object.entries(all.queue ?? {}).sort((x, y) => x[1].at - y[1].at);
  $("queue").innerHTML = queue.length
    ? queue.map(([uid, q], i) => `<div class="list-item"><span>${i + 1}. <b>${esc(q.name)}</b></span><span class="btn-row"><button class="btn btn-sm" data-close="${uid}">Retirer</button><button class="btn btn-sm btn-danger" data-ban="${uid}" data-login="${esc(q.login)}">Bannir</button></span></div>`).join("")
    : `<p class="empty">Personne.</p>`;
  fillSettings();
}

let filled = "";
function fillSettings() {
  const key = JSON.stringify(settings);
  const typing = document.activeElement instanceof HTMLInputElement && document.activeElement.id.startsWith("s-");
  if (key === filled || typing) return;
  filled = key;
  $<HTMLInputElement>("s-seconds").value = String(settings.seconds);
  $<HTMLInputElement>("s-slots").value = String(settings.slots);
  $<HTMLInputElement>("s-gap").value = String(settings.gap);
  $<HTMLInputElement>("s-volume").value = String(settings.volume);
  $<HTMLInputElement>("s-aim").checked = settings.aim;
  $<HTMLInputElement>("s-qr").checked = settings.qr;
}

// ---------- Achats Twitch ----------

const ES_TEXT: Record<EventSubStatus, [string, string]> = {
  on: ["ok", "achats : en direct (remboursables)"],
  connecting: ["", "achats : connexion à Twitch…"],
  error: ["bad", "achats : Twitch refuse, lus dans le chat"],
  off: ["", "achats : lus dans le chat"],
};
onEventSubStatus((s) => {
  esStatus = s;
  $("es").className = `pill ${ES_TEXT[s][0]}`.trim();
  $("es").textContent = ES_TEXT[s][1];
  checked = "";
});

function checkManageable() {
  const key = `${settings.rewardId}|${esStatus}`;
  if (key === checked) return;
  checked = key;
  if (!settings.rewardId || !twitchSession()) {
    manageable = null;
    return;
  }
  listRewards()
    .then((r) => (manageable = r.manageable.has(settings.rewardId)))
    .catch(() => (manageable = null))
    .finally(render);
}

$("r-create").addEventListener("click", async () => {
  const fb = $("r-fb");
  if (!twitchSession()) {
    fb.className = "feedback err";
    fb.textContent = "Connecte d'abord Twitch dans Mon compte.";
    return;
  }
  const cost = Math.max(1, Math.round(Number($<HTMLInputElement>("r-cost").value) || 500));
  const form = { ...EMPTY_FORM, title: "Instance", cost, input: true, prompt: "Écris le code affiché sur la page Instance de ton téléphone.", color: "#3df0a0" };
  $<HTMLButtonElement>("r-create").disabled = true;
  try {
    const r = await createReward(toBody(form, "create"));
    await saveSettings(actor, { rewardId: r.id });
    fb.className = "feedback ok";
    fb.textContent = `Récompense « ${r.title} » créée (${r.cost} points) et liée.`;
    checked = "";
  } catch (e) {
    fb.className = "feedback err";
    fb.textContent = (e as Error).message;
  } finally {
    $<HTMLButtonElement>("r-create").disabled = false;
  }
});

// ---------- Actions ----------

$("toggle").addEventListener("click", () => saveSettings(actor, { on: !settings.on }));
$("kill").addEventListener("click", () => {
  const at = serverNow();
  for (const o of Object.values(all.open ?? {})) addLog({ at, kind: "cut", name: o.name });
  // En file : remboursé tout seul par le gardien quand c'est un achat Twitch, sinon à la main.
  for (const [uid, q] of Object.entries(all.queue ?? {})) if (!guard?.refundable(uid)) addLog({ at, kind: "cutQueue", name: q.name });
  killAll(actor);
});
$("capture").addEventListener("click", () => {
  const on = !guard?.capturing;
  guard?.capture(on);
  $("capture-hint").hidden = !on;
  $("capture").textContent = on ? "Annuler la capture" : "Capturer la récompense";
});

const bindNum = (id: string, key: "seconds" | "slots" | "gap", lo: number, hi: number) =>
  $(id).addEventListener("change", () => {
    const v = Math.max(lo, Math.min(hi, Math.round(Number($<HTMLInputElement>(id).value) || lo)));
    $<HTMLInputElement>(id).value = String(v);
    saveSettings(actor, { [key]: v });
  });
bindNum("s-seconds", "seconds", 20, 300);
bindNum("s-slots", "slots", 1, 3);
bindNum("s-gap", "gap", 1, 10);
$("s-volume").addEventListener("change", () => saveSettings(actor, { volume: Number($<HTMLInputElement>("s-volume").value) }));
$("s-aim").addEventListener("change", () => saveSettings(actor, { aim: $<HTMLInputElement>("s-aim").checked }));
$("s-qr").addEventListener("change", () => saveSettings(actor, { qr: $<HTMLInputElement>("s-qr").checked }));

dock.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button");
  if (!b) return;
  if (b.dataset.close) closeInst(actor, b.dataset.close);
  if (b.dataset.ban) {
    setBan(actor, b.dataset.ban, b.dataset.login || null, true).then(() => closeInst(actor, b.dataset.ban!));
  }
  if (b.dataset.play) playClip(b.dataset.play);
  if (b.dataset.del) removeClip(actor, b.dataset.del);
});

$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(link);
    $("copy").textContent = "Copié ✔";
  } catch {
    $<HTMLInputElement>("link").select();
  }
});

// ---------- Clips ----------

watchClips(actor, (list) => {
  clips = list;
  $("clips").innerHTML = list.length
    ? list
        .map(
          (c) =>
            `<div class="list-item"><span><b>${esc(c.name)}</b> · ${c.dur.toFixed(1)} s · ${c.kind === "file" ? `${(c.size / 1048576).toFixed(1)} Mo` : "lien"}</span><span class="btn-row"><input type="range" min="0" max="1" step="0.05" value="${c.vol}" data-vol="${c.id}" aria-label="Volume de ${esc(c.name)}" /><button class="btn btn-sm" data-play="${c.id}">▶</button><button class="btn btn-sm btn-danger" data-del="${c.id}">Supprimer</button></span></div>`,
        )
        .join("")
    : `<p class="empty">Aucun clip.</p>`;
});
$("clips").addEventListener("change", (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.vol) saveClipVolume(actor, el.dataset.vol, Number(el.value));
});

async function playClip(id: string) {
  const c = clips.find((x) => x.id === id);
  if (!c) return;
  const v = $<HTMLVideoElement>("c-preview");
  v.hidden = false;
  v.src = await clipSrc(actor, c);
  v.volume = c.vol * settings.volume;
  v.play().catch(() => {});
}

$("c-add").addEventListener("click", async () => {
  const fb = $("c-fb");
  const file = $<HTMLInputElement>("c-file").files?.[0];
  const url = $<HTMLInputElement>("c-link").value.trim();
  const name = $<HTMLInputElement>("c-name").value.trim();
  const vol = Number($<HTMLInputElement>("c-vol").value);
  if (!file && !url) return void ((fb.className = "feedback err"), (fb.textContent = "Choisis un fichier ou colle un lien."));
  fb.className = "feedback";
  fb.textContent = "Ajout…";
  try {
    if (file) await addClipFile(actor, file, name, vol);
    else await addClipLink(actor, url, name || "clip", vol);
    fb.className = "feedback ok";
    fb.textContent = "Clip ajouté.";
    $<HTMLInputElement>("c-file").value = "";
    $<HTMLInputElement>("c-link").value = "";
    $<HTMLInputElement>("c-name").value = "";
  } catch (e) {
    fb.className = "feedback err";
    fb.textContent = (e as Error).message;
  }
});
