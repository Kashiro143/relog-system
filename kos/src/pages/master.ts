import "../theme.css";
import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { watchActors, watchModes, setActorMode } from "../registry";
import type { Actor, ModuleDefinition } from "../types";
import { renderMasterSignalPanel } from "../modules/terminal/masterSignal";
import { renderPokemmoMasterPanel } from "../modules/pokemmo/masterPanel";
import { requireMember } from "../auth";
import { IDLE_MODE } from "../kernel";
import { dansProgramme } from "../app/programme";
import { panic, unmute } from "../relog/overlayControl";
import { watchRooms, type RoomMeta } from "../relog/room";
import { SOURCE_LABELS, sourceOf, watchParties, watchVideo, type PartyMeta, type RoomVideo } from "../relog/watch";
import type { Unsubscribe } from "firebase/database";
import { CATALOG } from "../tools";
import { watchMyTools, type MyTools } from "../toolsLive";
import { TOOLS, allowed, groupAllows, memberOverride, setGroupAccess, setMemberAccess, watchAccess, type AccessKind, type AccessMap } from "../access";
import { appUrl } from "../appUrl";
import { REACTIONS, saveReactionSettings, testReaction, watchReactionSettings, type ReactionSettings } from "../reactions/reactions";

// Tableau de bord : chaque membre y pilote son stream (module, équipe, panique,
// signaux). Le propriétaire voit en plus le groupe entier et règle les accès.
const member = await requireMember();
const me = member.actorId;
const owner = member.isOwner;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let actors: Record<string, Actor> = {};
let modes: Record<string, ModuleDefinition> = {};
let overlays: Record<string, { room?: string; party?: string; muted?: boolean }> = {};
let parties: Record<string, PartyMeta> = {};
let rooms: Record<string, RoomMeta> = {};
const videos = new Map<string, RoomVideo>();
const videoWatches = new Map<string, Unsubscribe>();
let connected = true;
let access: AccessMap = {};

/**
 * Modules montrés dans les sélecteurs : « Aucun » puis ceux définis dans Membres.
 * Un membre ne voit que les modules qui lui sont ouverts ; le propriétaire voit tout.
 */
function modeOptions(): { id: string; label: string }[] {
  const list = Object.values(modes).filter((m) => owner || allowed(access, me, "modules", m.id));
  return [{ id: IDLE_MODE, label: "Aucun" }, ...list.map((m) => ({ id: m.id, label: m.label || m.id }))];
}
const modeOf = (a?: Actor) => a?.currentMode || IDLE_MODE;
const roomOf = (id: string) => overlays[id]?.room ?? null;
const sortedActors = () => Object.values(actors).sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : a.name.localeCompare(b.name)));

function modeSeg(current: string, onPick: (mode: string) => void, label: string): HTMLElement {
  const seg = document.createElement("div");
  seg.className = "seg";
  seg.setAttribute("role", "group");
  seg.setAttribute("aria-label", label);
  for (const o of modeOptions()) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = o.id === IDLE_MODE ? "⏹ Aucun" : o.label;
    b.className = `${current === o.id ? "on" : ""}${o.id === IDLE_MODE ? " idle" : ""}`.trim();
    b.setAttribute("aria-pressed", String(current === o.id));
    b.addEventListener("click", () => current !== o.id && onPick(o.id));
    seg.appendChild(b);
  }
  return seg;
}

// ---------- Voyants ----------

function tile(id: string, kind: "ok" | "warn" | "bad" | "", value: string, hint?: string) {
  const t = $(id);
  t.className = `tile ${kind}`.trim();
  t.querySelector("b")!.textContent = value;
  if (hint) t.title = hint;
}

function renderStatus() {
  tile("t-net", connected ? "ok" : "bad", connected ? "En ligne" : "Coupée", connected ? "Connecté à Firebase" : "Connexion perdue : les changements partiront au retour du réseau.");
  const list = Object.values(actors);
  const on = list.filter((a) => a.status === "online");
  tile("t-overlays", on.length ? "ok" : "warn", `${on.length} / ${list.length}`, on.map((a) => a.name).join(", ") || "Aucun overlay ouvert");
  const busy = Object.keys(rooms).filter((r) => list.some((a) => roomOf(a.id) === r));
  tile("t-rooms", busy.length ? "ok" : "", String(busy.length), busy.map((r) => rooms[r].name).join(", ") || "Personne dans un salon");
  const playing = [...videos.entries()].filter(([p]) => parties[p]);
  tile("t-videos", playing.length ? "ok" : "", String(playing.length), playing.map(([p, v]) => `${parties[p].name} : ${v.title || SOURCE_LABELS[sourceOf(v)]}`).join("\n") || "Aucune vidéo");
}

// ---------- Mon stream ----------

function renderMe() {
  const card = $("me-card");
  if (!me) {
    card.hidden = true;
    return;
  }
  const a = actors[me];
  const state = $("me-state");
  state.className = `tag push${a?.status === "online" ? " on" : ""}`;
  state.textContent = a?.status === "online" ? "● overlay ouvert" : "overlay fermé";
  $("me-mode").replaceChildren(modeSeg(modeOf(a), (m) => setActorMode(me, m), "Mon module"));
  const room = roomOf(me);
  const roomEl = $("me-room");
  roomEl.replaceChildren();
  if (room && rooms[room]) {
    const link = document.createElement("a");
    link.href = "room.html";
    link.textContent = rooms[room].name;
    roomEl.appendChild(link);
  } else roomEl.textContent = "aucun";
  const party = overlays[me]?.party;
  const v = party ? videos.get(party) : undefined;
  const pName = party ? parties[party]?.name : undefined;
  $("me-video").textContent = v
    ? `${pName ? `${pName} · ` : ""}${v.state === "playing" ? "▶" : "❚❚"} ${v.title || SOURCE_LABELS[sourceOf(v)]}`
    : pName
      ? `${pName} · aucune vidéo`
      : "—";
  const muted = !!overlays[me]?.muted;
  const btn = $<HTMLButtonElement>("me-panic");
  btn.classList.toggle("muted", muted);
  btn.textContent = muted ? "▶ Réactiver mon overlay Re:log" : "🛑 Couper mon overlay Re:log";
  btn.title = muted ? "Les GIF, salons et signaux s'affichent de nouveau chez toi." : "Coupe d'un coup tout ce que les autres affichent chez toi.";
  renderMyTeam();
  renderQuick();
}

/** Équipe PokeMMO du membre connecté, directement dans « Mon stream ». */
let myTeam: { cleanup: () => void } | null = null;
function renderMyTeam() {
  const box = $("me-team");
  const show = !!me && modeOf(actors[me]) === "pokemmo";
  if (show && !myTeam) myTeam = { cleanup: renderPokemmoMasterPanel(box, me!) };
  else if (!show && myTeam) {
    myTeam.cleanup();
    myTeam = null;
    box.replaceChildren();
  }
}

/** Outils allumés de la personne connectée (tout tant que ce n'est pas chargé). */
let tools: MyTools = { state: () => "on", active: () => true };

/** Raccourcis vers les outils allumés (Réactions se règle ici même, plus bas). */
function renderQuick() {
  const box = $("quick");
  const links: [string, string][] = CATALOG.filter((t) => t.id !== "reactions" && tools.active(t.id)).map((t) => [t.href, `${t.icon} ${t.label}`]);
  links.push(["obs.html", "🧩 Installer OBS"]);
  const key = links.map((l) => l[0]).join("|");
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.innerHTML = links.map(([href, label]) => `<a href="${appUrl(href)}">${label}</a>`).join("");
}
$("me-panic").addEventListener("click", () => {
  if (!me) return;
  (overlays[me]?.muted ? unmute(me) : panic(me)).catch(() => {});
});

// ---------- Modules du groupe ----------

function renderGroupRow() {
  const row = $("group-row");
  $("group-title").textContent = owner ? "🧩 Modules du groupe" : "👥 Le groupe";
  row.hidden = !owner;
  if (!owner) return;
  row.replaceChildren();
  const list = Object.values(actors);
  const lbl = document.createElement("span");
  lbl.className = "lbl";
  lbl.textContent = "Pour tout le groupe :";
  row.appendChild(lbl);
  const common = list.length && list.every((a) => modeOf(a) === modeOf(list[0])) ? modeOf(list[0]) : "";
  row.appendChild(modeSeg(common, (m) => void Promise.all(list.map((a) => setActorMode(a.id, m))).catch(() => {}), "Module pour tout le groupe"));
  if (!common && list.length) {
    const t = document.createElement("span");
    t.className = "tag";
    t.textContent = "réglages différents selon les membres";
    row.appendChild(t);
  }
}

/** Panneau de détail ouvert (un seul à la fois) : équipe PokeMMO d'un membre. */
let openDetail: { id: string; cleanup: () => void } | null = null;
const rows = new Map<string, HTMLElement>();

function closeDetail() {
  if (!openDetail) return;
  openDetail.cleanup();
  rows.get(openDetail.id)?.querySelector(".more")?.replaceChildren();
  openDetail = null;
}

function renderMembers() {
  const box = $("members");
  const list = sortedActors();
  if (!list.length) {
    box.innerHTML = `<p class="empty-note">Aucun membre : ajoute-en dans la page Membres.</p>`;
    return;
  }
  box.querySelector(".empty-note")?.remove();
  for (const [id, el] of rows)
    if (!actors[id]) {
      el.remove();
      rows.delete(id);
    }
  if (openDetail && (!actors[openDetail.id] || modeOf(actors[openDetail.id]) !== "pokemmo")) closeDetail();

  for (const a of list) {
    let el = rows.get(a.id);
    if (!el) {
      el = document.createElement("article");
      el.className = "member";
      el.innerHTML = `<div class="row"><div class="who"><span class="dot"></span><span class="nm"></span><span class="tags"></span></div><div class="ctl"></div><span class="extra"></span></div><div class="more"></div>`;
      rows.set(a.id, el);
    }
    box.appendChild(el); // garde l'ordre
    el.classList.toggle("online", a.status === "online");
    el.style.setProperty("--c", a.color || "#00d4ff");
    el.querySelector(".nm")!.textContent = a.id === me ? `${a.name} (toi)` : a.name;
    const tags = el.querySelector(".tags")!;
    tags.replaceChildren();
    const addTag = (text: string, cls = "") => {
      const t = document.createElement("span");
      t.className = `tag ${cls}`.trim();
      t.textContent = text;
      tags.appendChild(t);
    };
    addTag(a.status === "online" ? "en ligne" : "hors ligne", a.status === "online" ? "on" : "");
    const room = roomOf(a.id);
    if (room && rooms[room]) addTag(`🎨 ${rooms[room].name}`);
    if (overlays[a.id]?.muted) addTag("🛑 overlay coupé", "warn");
    // Un membre ne pilote que son propre stream (déjà dans « Mon stream ») : il voit les autres sans les commander.
    const mine = a.id === me;
    const ctl = el.querySelector(".ctl")!;
    if (owner && !mine) ctl.replaceChildren(modeSeg(modeOf(a), (m) => setActorMode(a.id, m), `Module de ${a.name}`));
    else {
      const m = modes[modeOf(a)];
      ctl.innerHTML = `<span class="tag">${modeOf(a) === IDLE_MODE ? "aucun module" : `🧩 ${m?.label || modeOf(a)}`}</span>`;
    }

    const extra = el.querySelector(".extra")!;
    extra.replaceChildren();
    if (owner && !mine && modeOf(a) === "pokemmo") {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn-sm";
      const open = openDetail?.id === a.id;
      b.textContent = open ? "▴ Équipe" : "▾ Équipe";
      b.title = "Voir et soigner l'équipe PokeMMO";
      b.setAttribute("aria-expanded", String(open));
      const row = el;
      b.addEventListener("click", () => {
        const wasOpen = openDetail?.id === a.id;
        closeDetail();
        if (!wasOpen) openDetail = { id: a.id, cleanup: renderPokemmoMasterPanel(row.querySelector<HTMLElement>(".more")!, a.id) };
        renderMembers();
      });
      extra.appendChild(b);
    }
  }
}

// ---------- Signaux ----------

let signalTarget = me ?? "";
let signalCleanup: (() => void) | null = null;

function renderSignalTarget() {
  // Signaux du Terminal : pour tous les membres à qui l'outil Terminal est ouvert.
  const canSignal = allowed(access, me, "tools", "terminal", owner);
  $("signal-panel").hidden = !canSignal;
  if (!canSignal) {
    signalCleanup?.();
    signalCleanup = null;
    $<HTMLSelectElement>("signal-target").dataset.mounted = "";
    return;
  }
  const select = $<HTMLSelectElement>("signal-target");
  const list = sortedActors();
  if (!actors[signalTarget]) signalTarget = list[0]?.id ?? "";
  const key = list.map((a) => `${a.id}:${a.name}`).join("|");
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    select.replaceChildren(
      ...list.map((a) => {
        const o = document.createElement("option");
        o.value = a.id;
        o.textContent = a.id === me ? `${a.name} (toi)` : a.name;
        return o;
      }),
    );
  }
  select.value = signalTarget;
  if (signalTarget && select.dataset.mounted !== signalTarget) mountSignal();
}
function mountSignal() {
  signalCleanup?.();
  $<HTMLSelectElement>("signal-target").dataset.mounted = signalTarget;
  // Signé du nom de l'envoyeur quand le signal part chez un autre membre.
  const from = signalTarget !== me && me ? (actors[me]?.name ?? me) : undefined;
  signalCleanup = signalTarget ? renderMasterSignalPanel($("signal-zone"), signalTarget, from) : null;
}
$<HTMLSelectElement>("signal-target").addEventListener("change", (e) => {
  signalTarget = (e.target as HTMLSelectElement).value;
  mountSignal();
});

// ---------- Accès des membres (propriétaire) ----------

/** Cycle d'une case membre : suit le groupe → ouvert → fermé → suit le groupe. */
function nextOverride(v: boolean | undefined): boolean | undefined {
  return v === undefined ? true : v ? false : undefined;
}

function renderAccess() {
  const panel = $("access-panel");
  panel.hidden = !owner;
  if (!owner) return;
  const cols: { kind: AccessKind; id: string; label: string; icon: string }[] = [
    ...Object.values(modes).map((m) => ({ kind: "modules" as const, id: m.id, label: m.label || m.id, icon: "🧩" })),
    ...TOOLS.map((t) => ({ kind: "tools" as const, id: t.id, label: t.label, icon: t.icon })),
  ];
  const firstTool = cols.findIndex((c) => c.kind === "tools");
  const sep = (i: number) => (i === firstTool && firstTool > 0 ? " sep" : "");
  const head = `<tr><th></th>${cols.map((c, i) => `<th class="${sep(i).trim()}" title="${c.kind === "modules" ? "Module" : "Outil"}"><span class="i">${c.icon}</span>${c.label}</th>`).join("")}</tr>`;
  const groupRow = `<tr class="group"><td class="who">Tout le groupe</td>${cols
    .map((c, i) => {
      const on = groupAllows(access, c.kind, c.id);
      return `<td class="${sep(i).trim()}"><button data-g="${c.kind}:${c.id}" class="${on ? "on" : "off"}" title="${c.label} : ${on ? "ouvert" : "fermé"} pour le groupe">${on ? "✓" : "✕"}</button></td>`;
    })
    .join("")}</tr>`;
  const others = sortedActors().filter((a) => a.id !== me);
  const rowsHtml = others
    .map(
      (a) =>
        `<tr><td class="who" style="--c:${a.color || "#00d4ff"}"><i></i>${a.name.replace(/[<>&"]/g, "")}</td>${cols
          .map((c, i) => {
            const o = memberOverride(access, a.id, c.kind, c.id);
            const eff = o === undefined ? groupAllows(access, c.kind, c.id) : o;
            const state = o === undefined ? "suit le groupe" : "réglé pour ce membre";
            return `<td class="${sep(i).trim()}"><button data-m="${a.id}|${c.kind}:${c.id}" class="${eff ? "on" : "off"}${o === undefined ? " inh" : ""}" title="${c.label} pour ${a.name} : ${eff ? "ouvert" : "fermé"} (${state})">${eff ? "✓" : "✕"}</button></td>`;
          })
          .join("")}</tr>`,
    )
    .join("");
  const table = $("access");
  table.innerHTML = head + groupRow + (rowsHtml || `<tr><td class="who" colspan="${cols.length + 1}">Aucun autre membre pour l'instant.</td></tr>`);
  table.querySelectorAll<HTMLButtonElement>("[data-g]").forEach((b) => {
    const [kind, id] = b.dataset.g!.split(":") as [AccessKind, string];
    b.onclick = () => setGroupAccess(kind, id, !groupAllows(access, kind, id)).catch(() => {});
  });
  table.querySelectorAll<HTMLButtonElement>("[data-m]").forEach((b) => {
    const [actor, rest] = b.dataset.m!.split("|");
    const [kind, id] = rest.split(":") as [AccessKind, string];
    b.onclick = () => setMemberAccess(actor, kind, id, nextOverride(memberOverride(access, actor, kind, id))).catch(() => {});
  });
}

// ---------- Réactions du live ----------

const RX_OPTS: { key: keyof Omit<ReactionSettings, "test">; label: string; hint: string }[] = [
  { key: "on", label: "Réactions activées", hint: "Le chat peut lancer des emojis sur ton stream." },
  { key: "notify", label: "Notifications", hint: "Façon sponsor de manhwa : « Pseudo éclate de rire. »" },
  { key: "names", label: "Afficher les pseudos", hint: "Sinon : « Un inconnu »." },
  { key: "emotes", label: "Emotes du chat", hint: "Un message fait seulement d'emotes ou d'emojis les fait monter." },
  { key: "phone", label: "Réactions du téléphone", hint: "Celles de la Console agent (anonymes)." },
];

if (me) {
  // Le panneau Réactions n'apparaît que si l'outil est allumé.
  watchMyTools(member, (t) => {
    tools = t;
    $("rx-panel").hidden = !t.active("reactions");
    renderQuick();
  });
  $("rx-help").innerHTML = REACTIONS.map((r) => `<li>${r.emoji} <code>${r.commands[0]}</code>${r.commands.length > 1 ? ` (ou ${r.commands.slice(1).map((c) => `<code>${c}</code>`).join(", ")})` : ""} · ajoute <code>anon</code> pour rester anonyme</li>`).join("");
  $("rx-test").innerHTML = REACTIONS.map((r) => `<button class="btn-sm" data-rx="${r.id}" title="Tester « ${r.label} » sur ton overlay">${r.emoji}</button>`).join("");
  $("rx-test").querySelectorAll<HTMLButtonElement>("[data-rx]").forEach((b) => (b.onclick = () => testReaction(me, b.dataset.rx!).catch(() => {})));
  watchReactionSettings(me, (s) => {
    const box = $("rx-opts");
    box.innerHTML = RX_OPTS.map((o) => `<label><input type="checkbox" data-k="${o.key}" ${s[o.key] ? "checked" : ""} ${o.key !== "on" && !s.on ? "disabled" : ""} /><span><b>${o.label}</b><br /><small>${o.hint}</small></span></label>`).join("");
    box.querySelectorAll<HTMLInputElement>("[data-k]").forEach((i) => (i.onchange = () => saveReactionSettings(me, { [i.dataset.k!]: i.checked }).catch(() => {})));
  });
}

// ---------- Données ----------

// Dans le programme, l'état du stream et « Tout couper » sont déjà dans le tableau de bord : ici, c'est la régie du groupe.
if (dansProgramme()) {
  document.querySelector(".page-head h1")!.textContent = "Régie";
  $("dash-intro").textContent = owner ? "Les modules, les signaux et les accès du groupe." : "Ton module, ton équipe et les signaux vers le groupe.";
  for (const id of ["t-net", "quick", "me-panic"]) $(id).style.display = "none";
} else if (!owner) $("dash-intro").textContent = "Ton stream en un coup d'œil : ton module, ton équipe, ton bouton panique et les signaux vers le groupe.";

function renderAll() {
  renderStatus();
  renderMe();
  renderGroupRow();
  renderMembers();
  renderSignalTarget();
  renderAccess();
}

watchAccess((data) => {
  access = data;
  renderAll();
});

watchActors((data) => {
  actors = data;
  renderAll();
});
watchModes((data) => {
  modes = data;
  renderAll();
});
onValue(ref(db, "relog/overlay"), (snap) => {
  overlays = snap.val() ?? {};
  renderAll();
});
watchRooms((data) => {
  rooms = data;
  renderAll();
});
watchParties((data) => {
  parties = data;
  // Une écoute de vidéo par watch-party existante.
  for (const [r, stop] of videoWatches)
    if (!parties[r]) {
      stop();
      videoWatches.delete(r);
      videos.delete(r);
    }
  for (const r of Object.keys(parties)) {
    if (videoWatches.has(r)) continue;
    videoWatches.set(
      r,
      watchVideo(r, (v) => {
        if (v) videos.set(r, v);
        else videos.delete(r);
        renderStatus();
        renderMe();
      }),
    );
  }
  renderAll();
});
onValue(ref(db, ".info/connected"), (snap) => {
  connected = snap.val() === true;
  renderStatus();
});
