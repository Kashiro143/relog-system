import "../theme.css";
import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import { serverNow } from "../relog/serverTime";
import { watchBarre } from "../barre/data";
import { saveSoon, sendNow, profilesToDb, watchSoon } from "../soon/data";
import { DEFAULT_SOON, importLegacy, type Profile, type ProfileKind, type SoonConfig } from "../soon/model";
import { sameName } from "../barre/model";
import { formatLeft, goPatch, plusPatch } from "../soon/clock";

// Page de réglage du Starting soon : l'invité, le compte à rebours, les profils
// de textes et l'adresse de l'écran OBS (soon-ecran.html?u={membre}).

const member = await requireMember();
const me: string = member.actorId ?? "";
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const newId = () => Math.random().toString(36).slice(2, 10);
const newLive = () => Date.now().toString(36);
const KIND_LABEL: Record<ProfileKind, string> = { general: "Général", jeu: "Jeu", invite: "Invité", event: "Événement" };

let cfg: SoonConfig = DEFAULT_SOON;
let program = { now: "", next: "" };
let loaded = false;

const save = (patch: Record<string, unknown>) => saveSoon(me, patch).catch((e) => alert(`Pas enregistré : ${e.message}`));
const saveProfiles = (p: Profile[]) => save({ profiles: profilesToDb(p) });

// ---------- Live ----------
$<HTMLInputElement>("url").value = `${appUrl("soon-ecran.html")}?u=${encodeURIComponent(me)}`;
$("copy").onclick = () => void navigator.clipboard.writeText($<HTMLInputElement>("url").value);

$("guest-save").onclick = () => void save({ guest: $<HTMLInputElement>("guest").value.trim().slice(0, 40) });

$("set").onclick = () => {
  const hour = $<HTMLInputElement>("hour").value;
  let at: number;
  if (hour) {
    const [h, m] = hour.split(":").map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
    at = serverNow() + (d.getTime() - Date.now());
  } else {
    const min = Math.min(180, Math.max(1, Number($<HTMLInputElement>("minutes").value) || 5));
    at = serverNow() + min * 60_000;
  }
  void save({ startAt: Math.round(at), liveId: newLive() });
};
$("go").onclick = () => void save(goPatch(cfg, serverNow(), newLive));
$("plus").onclick = () => void save(plusPatch(cfg, serverNow(), newLive));
$("new").onclick = () => void save({ startAt: null, liveId: newLive() });

setInterval(() => {
  if (!loaded) return;
  const left = cfg.startAt === null ? null : cfg.startAt - serverNow();
  $("left").textContent = left === null ? "En attente de toi" : left > 0 ? `Démarrage dans ${formatLeft(left)}` : "Lancé";
}, 500);

// Membres Re:Log proposés pour l'invité.
get(ref(db, "registry/users"))
  .then((snap) => {
    const list = $("members");
    for (const [id, u] of Object.entries((snap.val() ?? {}) as Record<string, { name?: string }>)) {
      if (id === me) continue;
      const o = document.createElement("option");
      o.value = u?.name || id;
      list.append(o);
    }
  })
  .catch(() => {});

// ---------- Profils ----------
function lit(p: Profile): boolean {
  if (p.kind === "general") return true;
  if (p.kind === "jeu") return !!program.now && sameName(p.name, program.now);
  if (p.kind === "invite") return !!cfg.guest && sameName(p.name, cfg.guest);
  return p.on;
}

function el<T extends HTMLElement = HTMLElement>(tag: string, props: Partial<T> = {}, ...kids: (Node | string)[]): T {
  const e = Object.assign(document.createElement(tag) as T, props);
  e.append(...kids);
  return e;
}

function renderProfiles() {
  const root = $("profiles");
  // Ne pas redessiner pendant qu'on écrit : la saisie serait perdue. Un bouton cliqué, lui, ne bloque rien.
  const a = document.activeElement;
  if (a && root.contains(a) && (a instanceof HTMLTextAreaElement || (a instanceof HTMLInputElement && a.type !== "checkbox"))) return;
  root.replaceChildren();
  const profiles = cfg.profiles;
  const commit = () => void saveProfiles(profiles);
  profiles.forEach((p, pi) => {
    const box = el("section", { className: `prof${lit(p) ? " lit" : ""}` });
    const name = el<HTMLInputElement>("input", { value: p.name, maxLength: 40 });
    name.onchange = () => ((p.name = name.value.trim() || p.name), commit());
    const head = el("header", {}, el("span", { className: "kind" }, KIND_LABEL[p.kind]), name);
    if (p.kind === "event") {
      const on = el<HTMLInputElement>("input", { type: "checkbox", checked: p.on });
      on.onchange = () => ((p.on = on.checked), commit());
      head.append(el<HTMLLabelElement>("label", { className: "hint" }, on, " allumé"));
    }
    const del = el<HTMLButtonElement>("button", { className: "btn btn-sm", textContent: "Supprimer" });
    del.onclick = () => confirm(`Supprimer le profil « ${p.name} » et ses messages ?`) && (profiles.splice(pi, 1), commit());
    head.append(del);
    box.append(head);
    p.messages.forEach((m, mi) => {
      const text = el<HTMLTextAreaElement>("textarea", { value: m.text, maxLength: 500 });
      text.onchange = () => ((m.text = text.value), commit());
      const active = el<HTMLInputElement>("input", { type: "checkbox", checked: m.active });
      active.onchange = () => ((m.active = active.checked), commit());
      const raid = el<HTMLInputElement>("input", { type: "checkbox", checked: m.raid });
      raid.onchange = () => ((m.raid = raid.checked), commit());
      const now = el<HTMLButtonElement>("button", { className: "btn btn-sm", textContent: "▶ Maintenant", title: "L'écran tape ce message tout de suite" });
      now.onclick = () => void sendNow(me, cfg.cmd?.seq ?? 0, text.value, raid.checked).catch((e) => alert(e.message));
      const rm = el<HTMLButtonElement>("button", { className: "btn btn-sm", textContent: "Retirer" });
      rm.onclick = () => (p.messages.splice(mi, 1), commit());
      box.append(el("div", { className: "msg" }, text, el("div", { className: "tools" }, el<HTMLLabelElement>("label", {}, active, "actif"), el<HTMLLabelElement>("label", {}, raid, "raid"), now, rm)));
    });
    const add = el<HTMLButtonElement>("button", { className: "btn btn-sm", textContent: "+ Message" });
    add.onclick = () => (p.messages.push({ id: newId(), text: "[INFO] ", active: true, raid: false }), commit());
    box.append(el("div", { className: "add" }, add));
    root.append(box);
  });
}

$("new-prof").onclick = () => {
  const kind = $<HTMLSelectElement>("new-kind").value as ProfileKind;
  const name = $<HTMLInputElement>("new-name").value.trim() || KIND_LABEL[kind];
  void saveProfiles([...cfg.profiles, { id: newId(), name, kind, on: false, messages: [] }]);
  $<HTMLInputElement>("new-name").value = "";
};

$("import").onclick = () => {
  const p = importLegacy($<HTMLTextAreaElement>("legacy").value);
  if (!p) {
    $("import-out").textContent = "Ce n'est pas une sauvegarde de l'ancien panneau.";
    return;
  }
  void saveProfiles([...cfg.profiles, ...p]).then(() => ($("import-out").textContent = `${p.length} profil${p.length > 1 ? "s" : ""} ajouté${p.length > 1 ? "s" : ""}.`));
};

// ---------- OBS ----------
$("obs-save").onclick = () =>
  void save({
    gameScene: $<HTMLInputElement>("scene").value.trim().slice(0, 80) || DEFAULT_SOON.gameScene,
    skin: $<HTMLSelectElement>("skin").value === "techwear" ? "techwear" : "classic",
    holdSeconds: Math.min(30, Math.max(2, Number($<HTMLInputElement>("hold").value) || 6)),
  });

// ---------- Données ----------
watchBarre(me, (s) => {
  program = { now: s.current.name, next: s.next[0]?.name ?? "" };
  $("p-now").textContent = `en cours : ${program.now || "rien"}`;
  $("p-next").textContent = `ensuite : ${program.next || "rien"}`;
  renderProfiles();
});
watchSoon(me, (c) => {
  const first = !loaded;
  // Copie : la page modifie ses profils sur place avant de les enregistrer.
  cfg = structuredClone(c);
  loaded = true;
  if (first || document.activeElement !== $("guest")) $<HTMLInputElement>("guest").value = c.guest;
  if (first) {
    $<HTMLInputElement>("scene").value = c.gameScene;
    $<HTMLSelectElement>("skin").value = c.skin;
    $<HTMLInputElement>("hold").value = String(c.holdSeconds);
  }
  renderProfiles();
});
