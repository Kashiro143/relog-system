import "../theme.css";
import { watchActors } from "../registry";
import type { Actor } from "../types";
import { watchRooms, watchMyRoom, type RoomMeta } from "../relog/room";
import { watchParties, watchMyParty, type PartyMeta } from "../relog/watch";
import { watchPosts, type PostMap } from "../knet/knet";
import { esc, richText } from "../knet/knetDisplay";
import { connectChat, type ChatConnection } from "../twitch/chat";
import { mountPlayer, type LivePlayer } from "../controle/player";
import { renderMap, type MapHub, type MapMember } from "../controle/map";

// Salle de contrôle : page publique, sans compte. Tous les streams du collectif
// Re:log dans une seule interface : lecteurs Twitch (le son sur un seul), carte
// du réseau, chat fusionné et fil des événements K-OS. Lecture seule.

const $ = (id: string) => document.getElementById(id)!;
const loadedAt = Date.now();
const GRID = 4;
const mobileMq = matchMedia("(max-width: 760px)");

let actors: Record<string, Actor> = {};
let rooms: Record<string, RoomMeta> = {};
let parties: Record<string, PartyMeta> = {};
const roomOf = new Map<string, string | null>();
const partyOf = new Map<string, string | null>();
const memberWatch = new Map<string, () => void>();

interface Tile {
  id: string;
  channel: string;
  el: HTMLElement;
  player: LivePlayer;
  /** null tant que Twitch n'a pas répondu. */
  live: boolean | null;
  error: boolean;
}
const tiles = new Map<string, Tile>();
let audio: string | null = null;
/** Les navigateurs bloquent le son tant que le visiteur n'a pas cliqué : tout reste muet avant. */
let soundUnlocked = false;
/** Membres remontés à la main (clic sur une vignette), le plus récent d'abord. */
let promoted: string[] = [];
const raids: [string, string][] = [];

const nameOf = (id: string) => actors[id]?.name ?? id;
/** Couleur du membre, filtrée car elle est injectée dans des attributs style. */
const colorOf = (id: string) => {
  const c = actors[id]?.color ?? "";
  return /^#[0-9a-f]{3,8}$/i.test(c) ? c : "#00d4ff";
};
const channelOf = (a: Actor | undefined) => (a?.twitch ?? "").trim().toLowerCase().replace(/^@/, "");

// ---------- Fil des événements ----------

interface FeedEvent {
  at: number;
  icon: string;
  html: string;
  c: string;
}
const events: FeedEvent[] = [];

function push(icon: string, html: string, c = "#00d4ff", at = Date.now()) {
  events.push({ at, icon, html, c });
  events.sort((a, b) => b.at - a.at);
  events.length = Math.min(events.length, 60);
  renderEvents();
}

function renderEvents() {
  const time = (t: number) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const item = (e: FeedEvent) => `<li style="--c:${e.c}"><span class="t">${time(e.at)}</span><span class="i">${e.icon}</span><span class="x">${e.html}</span></li>`;
  const empty = `<li class="none">En attente d'un signal du réseau…</li>`;
  $("ticker").innerHTML = events.length ? events.slice(0, 24).map(item).join("") : empty;
  $("feed").innerHTML = events.length ? events.map(item).join("") : empty;
}

const who = (id: string) => `<b style="color:${colorOf(id)}">${esc(nameOf(id))}</b>`;

// ---------- Lecteurs ----------

function ensureTiles() {
  for (const [id, a] of Object.entries(actors)) {
    const channel = channelOf(a);
    const t = tiles.get(id);
    if (t && t.channel === channel) continue;
    if (t) {
      t.el.remove();
      tiles.delete(id);
      closeChat(id);
    }
    if (!channel) continue;
    const el = document.createElement("article");
    el.className = "tile parked";
    el.dataset.id = id;
    el.innerHTML = `<div class="slot"></div><div class="veil"><b></b><span>HORS LIGNE</span></div>
      <button class="bar" type="button"><span class="nm"></span><span class="st"></span><span class="snd" aria-hidden="true"></span></button>`;
    $("grid").appendChild(el);
    const tile: Tile = { id, channel, el, live: null, error: false, player: null! };
    tile.player = mountPlayer(
      el.querySelector<HTMLElement>(".slot")!,
      channel,
      (live) => onLive(tile, live),
      () => {
        tile.error = true;
        layout();
      },
    );
    tiles.set(id, tile);
    // Chaîne introuvable : Twitch ne répond jamais. On l'affiche hors ligne après un délai.
    setTimeout(() => {
      if (tile.live !== null || tiles.get(id) !== tile) return;
      tile.live = false;
      layout();
    }, 20000);
  }
  for (const id of [...tiles.keys()]) {
    if (actors[id]) continue;
    tiles.get(id)!.el.remove();
    tiles.delete(id);
    closeChat(id);
  }
}

function onLive(tile: Tile, live: boolean) {
  const before = tile.live;
  tile.live = live;
  if (before !== null) push(live ? "🔴" : "⏹", `${who(tile.id)} ${live ? "passe en direct" : "termine son live"}`, colorOf(tile.id));
  if (live) openChat(tile.id);
  else closeChat(tile.id);
  if (!live && audio === tile.id) audio = null;
  layout();
}

/** Ordre d'affichage : en direct d'abord, puis les membres remontés à la main, puis le nom. */
function ordered(): Tile[] {
  const rank = (t: Tile) => (promoted.includes(t.id) ? promoted.indexOf(t.id) : 99);
  return [...tiles.values()].sort(
    (a, b) => Number(!!b.live) - Number(!!a.live) || rank(a) - rank(b) || nameOf(a.id).localeCompare(nameOf(b.id), "fr"),
  );
}

function layout() {
  const list = ordered();
  const live = list.filter((t) => t.live);
  if (!audio || !tiles.get(audio)?.live) audio = live[0]?.id ?? null;
  const mobile = mobileMq.matches;
  // Mobile : un seul grand lecteur (celui qui a le son). Ordinateur : grille 2 × 2.
  const mainId = mobile ? (audio ?? list[0]?.id) : null;
  const shown = new Set(mobile ? (mainId ? [mainId] : []) : list.slice(0, GRID).map((t) => t.id));

  list.forEach((t, i) => {
    const on = shown.has(t.id);
    const a = actors[t.id];
    t.el.classList.toggle("parked", !on);
    t.el.classList.toggle("off", t.live === false || t.error);
    t.el.classList.toggle("wait", t.live === null && !t.error);
    t.el.classList.toggle("audio", audio === t.id);
    t.el.style.order = String(i);
    t.el.style.setProperty("--c", colorOf(t.id));
    t.el.querySelector(".veil b")!.textContent = a?.name ?? t.id;
    t.el.querySelector(".veil span")!.textContent = t.error ? "LECTEUR TWITCH INDISPONIBLE" : t.live === null ? "CONNEXION…" : "HORS LIGNE";
    t.el.querySelector(".nm")!.textContent = a?.name ?? t.id;
    t.el.querySelector(".st")!.innerHTML =
      (t.live ? `<i class="lv">● LIVE</i>` : "") + (a?.status === "online" ? `<i class="kos" title="K-OS ouvert">K-OS</i>` : "");
    const hasSound = audio === t.id && soundUnlocked;
    t.el.querySelector(".snd")!.textContent = hasSound ? "🔊" : audio === t.id ? "🔇 Activer le son" : t.live ? "🔇" : "";
    t.el.querySelector(".bar")!.setAttribute("title", t.live ? (hasSound ? "Son actif" : `Écouter ${a?.name ?? t.id}`) : "Hors ligne");
    t.player.setMuted(!hasSound);
    t.player.setActive(on);
  });
  $("grid").dataset.count = String(Math.min(shown.size, GRID));

  // Vignettes : les membres hors de la grille (ordinateur), ou tous les autres (mobile).
  const extra = list.filter((t) => !shown.has(t.id));
  const thumbs = $("thumbs");
  thumbs.hidden = extra.length === 0;
  thumbs.innerHTML = extra
    .map((t) => {
      const img = t.live ? `<img alt="" loading="lazy" src="https://static-cdn.jtvnw.net/previews-ttv/live_user_${encodeURIComponent(t.channel)}-320x180.jpg?t=${Math.floor(Date.now() / 60000)}">` : "";
      return `<button type="button" class="thumb${t.live ? " live" : ""}" data-pick="${esc(t.id)}" style="--c:${colorOf(t.id)}">${img}<span>${esc(nameOf(t.id))}</span>${t.live ? `<i>● LIVE</i>` : `<i class="o">hors ligne</i>`}</button>`;
    })
    .join("");

  const total = tiles.size;
  $("count").innerHTML = `<b>${live.length}</b> / ${total} en direct`;
  $("count").classList.toggle("hot", live.length > 0);
  $("empty").hidden = total > 0;
  drawMap();
}

document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const bar = t.closest<HTMLElement>(".tile .bar, .tile .veil");
  if (bar) {
    const id = bar.closest<HTMLElement>(".tile")!.dataset.id!;
    if (tiles.get(id)?.live) {
      audio = id;
      soundUnlocked = true;
    }
    return layout();
  }
  const pick = t.closest<HTMLElement>("[data-pick]");
  if (pick) {
    const id = pick.dataset.pick!;
    promoted = [id, ...promoted.filter((x) => x !== id)];
    if (tiles.get(id)?.live) {
      audio = id;
      soundUnlocked = true;
    }
    return layout();
  }
  const tab = t.closest<HTMLElement>("[data-tab]");
  if (tab) {
    document.body.dataset.tab = tab.dataset.tab!;
    for (const b of document.querySelectorAll<HTMLElement>("[data-tab]")) b.setAttribute("aria-selected", String(b === tab));
  }
});
mobileMq.addEventListener("change", layout);

// ---------- Chat fusionné ----------

const chats = new Map<string, ChatConnection>();
const MAX_LINES = 200;

function openChat(id: string) {
  const t = tiles.get(id);
  if (!t || chats.has(id)) return;
  chats.set(
    id,
    connectChat(t.channel, {
      onMessage(m) {
        addLine(
          `<span class="src" style="--c:${colorOf(id)}">${esc(nameOf(id))}</span><b style="color:${esc(m.color || "#c4cdf3")}">${esc(m.user)}</b> ${esc(m.text)}`,
        );
      },
      onEvent(ev) {
        if (ev.kind !== "raid") return;
        const from = Object.keys(actors).find((k) => channelOf(actors[k]) === ev.user.toLowerCase() || nameOf(k).toLowerCase() === ev.user.toLowerCase());
        if (from) {
          raids.push([from, id]);
          if (raids.length > 12) raids.shift();
          drawMap();
        }
        const src = from ? `${who(from)} (contamination interne !)` : `<b>${esc(ev.user)}</b>`;
        push("⚡", `RAID : ${src} arrive sur ${who(id)} avec ${ev.viewers} viewer${ev.viewers > 1 ? "s" : ""}`, "#ffcc33");
        addLine(`<span class="src" style="--c:${colorOf(id)}">${esc(nameOf(id))}</span><i class="sys">⚡ Raid de ${esc(ev.user)} (${ev.viewers})</i>`);
      },
    }),
  );
}

function closeChat(id: string) {
  chats.get(id)?.close();
  chats.delete(id);
}

function addLine(html: string) {
  const box = $("chat");
  box.querySelector(".none")?.remove();
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  const li = document.createElement("li");
  li.innerHTML = html;
  box.appendChild(li);
  while (box.childElementCount > MAX_LINES) box.firstElementChild!.remove();
  if (stick) box.scrollTop = box.scrollHeight;
}

// ---------- Carte du réseau ----------

function drawMap() {
  const members: MapMember[] = Object.entries(actors)
    .sort((a, b) => a[1].name.localeCompare(b[1].name, "fr"))
    .map(([id, a]) => ({
      id,
      name: a.name,
      color: colorOf(id),
      live: !!tiles.get(id)?.live,
      kos: a.status === "online",
      room: roomOf.get(id) ?? undefined,
      party: partyOf.get(id) ?? undefined,
    }));
  const hubs: MapHub[] = [
    ...Object.entries(rooms).map(([id, r]) => ({ id, kind: "room" as const, name: r.name })),
    ...Object.entries(parties).map(([id, p]) => ({ id, kind: "party" as const, name: p.name })),
  ];
  renderMap($("map") as unknown as SVGSVGElement, members, hubs, raids);
}

function watchMembers() {
  for (const id of Object.keys(actors)) {
    if (memberWatch.has(id)) continue;
    let seededRoom = false;
    let seededParty = false;
    const u1 = watchMyRoom(id, (r) => {
      const prev = roomOf.get(id);
      roomOf.set(id, r);
      if (seededRoom && r && r !== prev) push("🎨", `${who(id)} entre dans le salon <b>${esc(rooms[r]?.name ?? "?")}</b>`, colorOf(id));
      seededRoom = true;
      drawMap();
    });
    const u2 = watchMyParty(id, (p) => {
      const prev = partyOf.get(id);
      partyOf.set(id, p);
      if (seededParty && p && p !== prev) push("📺", `${who(id)} rejoint la watch-party <b>${esc(parties[p]?.name ?? "?")}</b>`, colorOf(id));
      seededParty = true;
      drawMap();
    });
    memberWatch.set(id, () => {
      u1();
      u2();
    });
  }
  for (const [id, stop] of memberWatch) {
    if (actors[id]) continue;
    stop();
    memberWatch.delete(id);
    roomOf.delete(id);
    partyOf.delete(id);
  }
}

// ---------- Données ----------

// Aperçu : « ?test=chaine1,chaine2 » ajoute des chaînes Twitch quelconques comme
// membres virtuels, pour voir la page avec des lives (rien n'est écrit).
const testChannels = (new URLSearchParams(location.search).get("test") ?? "")
  .split(",")
  .map((c) => c.trim().toLowerCase())
  .filter((c) => /^[a-z0-9_]{3,25}$/.test(c))
  .slice(0, 8);
const TEST_COLORS = ["#ff4fd8", "#3dffb0", "#ffcc33", "#ff5470", "#9b7bff", "#4fc3ff", "#ff9f43", "#b8ff4f"];

watchActors((a) => {
  actors = { ...a };
  testChannels.forEach((c, i) => {
    actors[`test-${c}`] = { id: `test-${c}`, name: c, color: TEST_COLORS[i], twitch: c, status: "offline", currentMode: "" };
  });
  ensureTiles();
  watchMembers();
  layout();
});

watchRooms((r) => {
  rooms = r;
  drawMap();
});

let partiesSeeded = false;
watchParties((p) => {
  for (const [id, party] of Object.entries(p)) {
    if (parties[id]) continue;
    if (partiesSeeded || (party.createdAt ?? 0) > loadedAt) {
      const by = actors[party.by] ? who(party.by) : `<b>${esc(party.by ?? "?")}</b>`;
      push("📺", `Watch-party <b>${esc(party.name)}</b> lancée par ${by}`, colorOf(party.by));
    }
  }
  parties = p;
  partiesSeeded = true;
  drawMap();
});

// K-NET : transmissions et posts épinglés. Au chargement, on reprend les derniers.
const seenPosts = new Set<string>();
const seenPins = new Map<string, number>();
let postsSeeded = false;
watchPosts((posts: PostMap) => {
  const entries = Object.entries(posts).filter(([, p]) => p.state === "live");
  const label = (text: string) => richText(text.length > 110 ? `${text.slice(0, 109)}…` : text);
  if (!postsSeeded) {
    const tx = entries.filter(([, p]) => p.kind === "transmission").sort((a, b) => b[1].at - a[1].at).slice(0, 3);
    for (const [, p] of tx) push("📡", `TRANSMISSION de ${who(p.ch)} : ${label(p.text)}`, colorOf(p.ch), p.at);
    const pin = entries.filter(([, p]) => p.pinned).sort((a, b) => (b[1].pinned ?? 0) - (a[1].pinned ?? 0))[0];
    if (pin) push("📌", `Épinglé sur le K-NET (${esc(nameOf(pin[1].ch))}) : ${label(pin[1].text)}`, colorOf(pin[1].ch), pin[1].pinned);
  }
  for (const [id, p] of entries) {
    if (postsSeeded && !seenPosts.has(id) && p.kind === "transmission") push("📡", `TRANSMISSION de ${who(p.ch)} : ${label(p.text)}`, colorOf(p.ch));
    if (postsSeeded && p.pinned && seenPins.get(id) !== p.pinned) push("📌", `Épinglé sur le K-NET (${esc(nameOf(p.ch))}) : ${label(p.text)}`, colorOf(p.ch));
    seenPosts.add(id);
    if (p.pinned) seenPins.set(id, p.pinned);
  }
  postsSeeded = true;
}, 40);

renderEvents();
