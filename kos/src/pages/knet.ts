import "../theme.css";
import { ref, set } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { siteUrl } from "../app/siteUrl";
import { watchCoupe } from "../app/coupeLive";
import { quandJePilote } from "../app/moteurLive";
import { watchActors } from "../registry";
import type { Actor } from "../types";
import {
  KnetReader,
  approve,
  cleanText,
  pin,
  pinnedOf,
  publish,
  removePost,
  saveSettings,
  unpin,
  watchPosts,
  watchSettings,
  DEFAULT_SETTINGS,
  MAX_TEXT,
  type KnetPost,
  type PostMap,
  type ReaderLog,
} from "../knet/knet";
import { esc, hexRgb, richText } from "../knet/knetDisplay";

const member = await requireMember();
const me = member.actorId;
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const reader = new KnetReader(me);
let actors: Record<string, Actor> = {};
let posts: PostMap = {};
let settings = DEFAULT_SETTINGS;

// ---------- Journal ----------

function log(l: ReaderLog) {
  const box = $("log");
  const line = document.createElement("div");
  line.className = l.kind;
  line.textContent = `${new Date(l.at).toLocaleTimeString("fr-FR")}  ${l.text}`;
  box.prepend(line);
  while (box.children.length > 120) box.lastChild?.remove();
}
reader.onLog = log;
reader.onStatus = (s) => {
  const pill = $("chat-pill");
  pill.textContent = s === "connected" ? `chat : ${$<HTMLInputElement>("chan").value} ✓` : s === "connecting" ? "chat : connexion…" : "chat : déconnecté";
  pill.className = `pill${s === "connected" ? " ok" : s === "closed" ? " bad" : ""}`;
};

// ---------- Chaîne ----------

let channelLoaded = false;
/** Le chat n'est lu que par la page (ou le programme) qui pilote. */
let pilote = false;
let chaine = "";
watchCoupe(me, (on) => (reader.coupe = on));
const lireChat = (c: string) => {
  chaine = c;
  if (pilote) reader.connect(c);
};
quandJePilote(me, "live", () => {
  pilote = true;
  if (chaine) reader.connect(chaine);
});
watchActors((a) => {
  actors = a;
  renderLists();
  if (channelLoaded) return;
  channelLoaded = true;
  const c = a[me]?.twitch ?? "";
  $<HTMLInputElement>("chan").value = c;
  if (c) lireChat(c);
  else log({ at: Date.now(), kind: "info", text: "Indique ta chaîne Twitch pour que ton chat puisse poster." });
});
$("chan-save").addEventListener("click", async () => {
  const c = $<HTMLInputElement>("chan").value.trim().toLowerCase().replace(/^https?:\/\/(www\.)?twitch\.tv\//, "").replace(/[^a-z0-9_]/g, "");
  $<HTMLInputElement>("chan").value = c;
  if (!/^[a-z0-9_]{3,25}$/.test(c)) return log({ at: Date.now(), kind: "error", text: "Nom de chaîne invalide." });
  await set(ref(db, `registry/users/${me}/twitch`), c).catch(() => log({ at: Date.now(), kind: "error", text: "Chaîne non enregistrée sur ton profil." }));
  lireChat(c);
});

// ---------- Réglages ----------

function seg(id: string, value: string, onPick: (v: string) => void) {
  $(id).querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
    b.classList.toggle("on", b.dataset.v === value);
    b.onclick = () => onPick(b.dataset.v!);
  });
}

function renderSettings() {
  seg("seg-validation", settings.validation ? "1" : "0", (v) => saveSettings(me!, { validation: v === "1" }));
  seg("seg-overlay", settings.overlay ? "1" : "0", (v) => saveSettings(me!, { overlay: v === "1" }));
  seg("seg-scope", settings.scope, (v) => saveSettings(me!, { scope: v as "all" | "mine" }));
  const cmd = $<HTMLInputElement>("cmd");
  if (document.activeElement !== cmd) cmd.value = settings.command;
  $("help").innerHTML = `
    <li><code>${esc(settings.command)} ton message</code> : poster sur le K-NET (30 s entre deux posts)</li>
    <li><code>!spoil ton message</code> : poster flouté, lisible sur la page publique</li>
    <li><code>!up 12</code> : soutenir le post n° 12 (une fois par post)</li>
    <li><code>#tag</code> dans un message : les tags les plus cités passent en tendance</li>`;
}
$<HTMLInputElement>("cmd").addEventListener("change", (e) => {
  const input = e.target as HTMLInputElement;
  let v = input.value.trim().toLowerCase().replace(/[^a-z0-9_!]/g, "");
  if (!v.startsWith("!")) v = `!${v}`;
  if (!/^![a-z0-9_]{1,15}$/.test(v) || v === "!up" || v === "!spoil") {
    input.value = settings.command;
    return log({ at: Date.now(), kind: "error", text: "Commande invalide (ex. !knet, !k, !virus)." });
  }
  input.value = v;
  saveSettings(me, { command: v });
});
watchSettings(me, (s) => {
  settings = s;
  reader.settings = s;
  renderSettings();
});

// ---------- Listes ----------

const canModerate = (p: KnetPost) => p.ch === me || member.isOwner;

function rowHtml(id: string, p: KnetPost, pinnedId?: string) {
  const a = actors[p.ch];
  const c = a?.color ?? "#00d4ff";
  const when = new Date(p.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const who =
    p.kind === "transmission"
      ? `<span class="tag pin">transmission</span><span class="u">${esc(a?.name ?? p.user)}</span>`
      : `<span class="u">${esc(p.user)}</span><span class="souche">${esc(a?.name ?? p.ch)}</span>`;
  const tags = `${p.spoiler ? `<span class="tag sp">spoiler</span>` : ""}${id === pinnedId ? `<span class="tag pin">📌 épinglé</span>` : ""}`;
  let acts = "";
  if (canModerate(p)) {
    if (p.state === "pending") acts += `<button class="btn-sm primary" data-ok="${id}">✓ Valider</button>`;
    else acts += id === pinnedId ? `<button class="btn-sm" data-unpin="${id}">Désépingler</button>` : `<button class="btn-sm" data-pin="${id}">📌</button>`;
    acts += `<button class="btn-sm" data-del="${id}" title="Supprimer">×</button>`;
  }
  return `<div class="row${p.kind === "transmission" ? " tx" : ""}" style="--c:${c};--crgb:${hexRgb(c)};--uc:${p.color ?? "#fff"}">
    <div><div class="meta">${who}<span class="n">#${p.n}</span>${p.up ? `<span class="up">▲ ${p.up}</span>` : ""}${tags}<span>${when}</span></div><div class="txt">${richText(p.text)}</div></div>
    <div class="acts">${acts}</div></div>`;
}

function bind(box: HTMLElement) {
  box.querySelectorAll<HTMLButtonElement>("[data-ok]").forEach((b) => (b.onclick = () => approve(b.dataset.ok!)));
  box.querySelectorAll<HTMLButtonElement>("[data-pin]").forEach((b) => (b.onclick = () => pin(b.dataset.pin!)));
  box.querySelectorAll<HTMLButtonElement>("[data-unpin]").forEach((b) => (b.onclick = () => unpin(b.dataset.unpin!)));
  box.querySelectorAll<HTMLButtonElement>("[data-del]").forEach((b) => (b.onclick = () => removePost(b.dataset.del!)));
}

function renderLists() {
  const all = Object.entries(posts).sort((a, b) => b[1].at - a[1].at);
  const pending = all.filter(([, p]) => p.state === "pending" && canModerate(p));
  const live = all.filter(([, p]) => p.state === "live");
  const pinnedId = pinnedOf(live)?.[0];
  $("pending-count").textContent = pending.length ? `${pending.length} en attente` : "";
  const pbox = $("pending");
  pbox.innerHTML = pending.length
    ? pending.map(([id, p]) => rowHtml(id, p)).join("")
    : `<p class="empty">${settings.validation ? "Rien à valider. Les messages de ton chat arriveront ici." : "Validation désactivée : les messages de ton chat passent directement."}</p>`;
  bind(pbox);
  const fbox = $("feed");
  fbox.innerHTML = live.length ? live.slice(0, 40).map(([id, p]) => rowHtml(id, p, pinnedId)).join("") : `<p class="empty">Le réseau est silencieux.</p>`;
  bind(fbox);
}

watchPosts((p) => {
  posts = p;
  reader.posts = p;
  renderLists();
}, 100);

// ---------- Transmission ----------

const tx = $<HTMLTextAreaElement>("tx");
const left = () => ($("tx-left").textContent = `${MAX_TEXT - tx.value.length} car.`);
tx.addEventListener("input", left);
left();
$("tx-send").addEventListener("click", async () => {
  const fb = $("tx-fb");
  const text = cleanText(tx.value);
  if (!text) return;
  const btn = $<HTMLButtonElement>("tx-send");
  btn.disabled = true;
  try {
    const a = actors[me];
    const n = await publish({ ch: me, user: (a?.name ?? me).slice(0, 40), text, kind: "transmission", state: "live", spoiler: $<HTMLInputElement>("tx-spoil").checked || undefined });
    tx.value = "";
    $<HTMLInputElement>("tx-spoil").checked = false;
    left();
    fb.className = "feedback ok";
    fb.textContent = `Transmission #${n} envoyée à tout le réseau.`;
  } catch {
    fb.className = "feedback err";
    fb.textContent = "Envoi impossible.";
  } finally {
    btn.disabled = false;
  }
});

// ---------- Lien public ----------

const publicUrl = siteUrl("net.html");
$<HTMLInputElement>("public-link").value = publicUrl;
$("public-copy").addEventListener("click", async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  await navigator.clipboard.writeText(publicUrl);
  b.textContent = "✓";
  setTimeout(() => (b.textContent = "Copier"), 1500);
});
