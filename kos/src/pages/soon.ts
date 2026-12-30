import "../theme.css";
import { ref, get } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import { serverNow } from "../relog/serverTime";
import { watchBarre } from "../barre/data";
import { lireMemoire } from "../barre/memoire";
import { lireJeux } from "../barre/jeux";
import { saveSoon, sendNow, profilesToDb, watchSoon } from "../soon/data";
import { DEFAULT_SOON, importLegacy, type Profile, type ProfileKind, type SoonConfig, type SoonMsg } from "../soon/model";
import { STALE_MS, formatLeft, goPatch, plusPatch } from "../soon/clock";
import { avecGeneral, choixJeux, etatProfil, heureVers, minutesPatch, nouveauProfil } from "../soon/gestion";
import { IDEES, MOTS, PROFILS_PRETS, TAGS, assembler, decouper, deplacer, heureDe, profilPret, remplir } from "../soon/messages";

// Page de gestion du Starting soon : ce live (compte à rebours en un clic), les
// profils de textes, l'aperçu de l'écran des viewers, et les réglages d'installation.

const member = await requireMember();
const me: string = member.actorId ?? "";
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const newId = () => Math.random().toString(36).slice(2, 10);
const newLive = () => Date.now().toString(36);

let cfg: SoonConfig = DEFAULT_SOON;
let program = { now: "", next: "" };
let loaded = false;
/** Le profil ouvert (un seul à la fois). */
let openId: string | null = null;

const save = (patch: Record<string, unknown>) => saveSoon(me, patch).catch((e) => alert(`Pas enregistré : ${e.message}`));
const saveProfiles = (p: Profile[]) => save({ profiles: profilesToDb(p) });

function el<T extends HTMLElement = HTMLElement>(tag: string, props: Partial<T> = {}, ...kids: (Node | string)[]): T {
  const e = Object.assign(document.createElement(tag) as T, props);
  e.append(...kids);
  return e;
}

// ---------- Ce live ----------
const screenUrl = `${appUrl("soon-ecran.html")}?u=${encodeURIComponent(me)}`;
$<HTMLInputElement>("url").value = screenUrl;
$("copy").onclick = () => void navigator.clipboard.writeText(screenUrl);

const guest = $<HTMLInputElement>("guest");
guest.onchange = () => void save({ guest: guest.value.trim().slice(0, 40) });

document.querySelectorAll<HTMLButtonElement>("[data-min]").forEach((b) => {
  b.onclick = () => void save(minutesPatch(Number(b.dataset.min), serverNow(), newLive));
});
$("set-hour").onclick = () => {
  const at = heureVers($<HTMLInputElement>("hour").value, Date.now());
  if (at === null) return void $("hour").focus();
  void save({ startAt: Math.round(serverNow() + (at - Date.now())), liveId: newLive() });
};
$("go").onclick = () => void save(goPatch(cfg, serverNow(), newLive));
$("plus").onclick = () => void save(plusPatch(cfg, serverNow(), newLive));

setInterval(() => {
  if (!loaded) return;
  const left = cfg.startAt === null || serverNow() - cfg.startAt > STALE_MS ? null : cfg.startAt - serverNow();
  $("left").innerHTML =
    left === null ? `—<small>en attente : choisis quand tu démarres</small>` : left > 0 ? `${formatLeft(left)}<small>avant le live</small>` : `▶<small>live lancé</small>`;
}, 500);

// Membres Re:Log proposés pour l'invité.
get(ref(db, "registry/users"))
  .then((snap) => {
    const list = $("members");
    for (const [id, u] of Object.entries((snap.val() ?? {}) as Record<string, { name?: string }>)) {
      if (id === me) continue;
      list.append(el<HTMLOptionElement>("option", { value: u?.name || id }));
    }
  })
  .catch(() => {});

function renderGames() {
  const connus = lireJeux(lireMemoire(`kos.barre.jeux.${me}`)).map((j) => j.name);
  $("games").replaceChildren(...choixJeux(program.now, program.next, connus).map((n) => el<HTMLOptionElement>("option", { value: n })));
}

// ---------- Textes ----------
const vars = () => ({ jeu: program.now, ensuite: program.next, invite: cfg.guest, heure: heureDe(cfg.startAt) });

let pending = false;
/** Le champ de ligne qui a eu le curseur en dernier (pour y ajouter un mot magique). */
let lastField: HTMLInputElement | null = null;
/** Ligne à remettre sous le curseur après le prochain dessin : « idMessage:numéroLigne ». */
let focusKey: string | null = null;

function renderProfiles(force = false) {
  const root = $("profiles");
  // Ne pas redessiner pendant qu'on écrit : la saisie serait perdue. On redessine en quittant le champ.
  const a = document.activeElement;
  if (!force && a && root.contains(a) && (a instanceof HTMLTextAreaElement || (a instanceof HTMLInputElement && a.type !== "checkbox"))) {
    pending = true;
    return;
  }
  pending = false;
  lastField = null;
  root.replaceChildren();
  const profiles = avecGeneral(cfg.profiles);
  const commit = () => void saveProfiles(profiles);
  for (const [pi, p] of profiles.entries()) {
    const st = etatProfil(p, program.now, cfg.guest);
    const open = openId === p.id;
    const box = el("section", { className: `prof${st.lit ? " lit" : ""}${open ? " open" : ""}` });
    const actifs = p.messages.filter((m) => m.active && m.text.trim()).length;
    const line = el<HTMLButtonElement>(
      "button",
      { className: "line", type: "button", ariaExpanded: String(open) },
      el("span", { className: "dot" }),
      el("span", { className: "pname" }, p.name),
      el("span", { className: "why" }, st.why),
      el("span", { className: "count" }, `${actifs} msg`),
    );
    line.onclick = () => ((openId = open ? null : p.id), renderProfiles(true));
    box.append(line);
    if (open) box.append(profileBody(p, pi, profiles, commit));
    root.append(box);
  }
  if (focusKey) {
    const f = root.querySelector<HTMLInputElement>(`input[data-key="${focusKey}"]`);
    focusKey = null;
    f?.focus();
  }
}
$("profiles").addEventListener("focusout", () => setTimeout(() => pending && renderProfiles(), 0));

function tagSelect(tag: string): HTMLSelectElement {
  const s = el<HTMLSelectElement>("select", { className: "tag", ariaLabel: "Étiquette", title: "Étiquette de la ligne" });
  const opts = ["", ...TAGS, ...(tag && !(TAGS as readonly string[]).includes(tag) ? [tag] : [])];
  for (const t of opts) s.append(el<HTMLOptionElement>("option", { value: t, textContent: t || "—" }));
  s.value = tag;
  s.dataset.tag = tag;
  return s;
}

function messageEl(p: Profile, m: SoonMsg, mi: number, commit: () => void): HTMLElement {
  const lignes = decouper(m.text);
  const box = el("div", { className: `msg${m.active ? "" : " off"}` });
  const save = () => ((m.text = assembler(lignes)), commit());
  const apercu = el("div", { className: "apercu" });
  const majApercu = () => {
    const t = assembler(lignes);
    apercu.hidden = !t.includes("{");
    if (!apercu.hidden) apercu.textContent = remplir(t, vars()) || "(ne s'affiche pas en ce moment : un mot magique est vide)";
  };
  const rows = el("div", { className: "lines" });
  lignes.forEach((l, li) => {
    const sel = tagSelect(l.tag);
    sel.onchange = () => ((l.tag = sel.value), (sel.dataset.tag = sel.value), majApercu(), save());
    const input = el<HTMLInputElement>("input", { value: l.texte, maxLength: 200, placeholder: li === 0 ? "Écris ton message" : "", ariaLabel: "Ligne du message" });
    input.dataset.key = `${m.id}:${li}`;
    input.onfocus = () => (lastField = input);
    input.oninput = () => ((l.texte = input.value), majApercu());
    input.onchange = save;
    input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        l.texte = input.value;
        if (lignes.length >= 6) return void save();
        lignes.splice(li + 1, 0, { tag: l.tag, texte: "" });
        focusKey = `${m.id}:${li + 1}`;
        save();
        renderProfiles(true);
      } else if (e.key === "Backspace" && input.value === "" && lignes.length > 1) {
        e.preventDefault();
        lignes.splice(li, 1);
        focusKey = `${m.id}:${Math.max(0, li - 1)}`;
        save();
        renderProfiles(true);
      }
    };
    rows.append(el("div", { className: "lig" }, sel, input));
  });
  majApercu();

  const handle = el("span", { className: "handle", textContent: "⋮⋮", title: "Glisse pour changer l'ordre" });
  handle.onmousedown = () => (box.draggable = true);
  box.ondragstart = (e) => {
    e.dataTransfer?.setData("text/plain", String(mi));
    box.classList.add("drag");
  };
  box.ondragend = () => ((box.draggable = false), box.classList.remove("drag"));
  box.ondragover = (e) => (e.preventDefault(), box.classList.add("over"));
  box.ondragleave = () => box.classList.remove("over");
  box.ondrop = (e) => {
    e.preventDefault();
    const de = Number(e.dataTransfer?.getData("text/plain"));
    if (!Number.isInteger(de) || de === mi) return void box.classList.remove("over");
    p.messages = deplacer(p.messages, de, mi);
    commit();
    renderProfiles(true);
  };

  const active = el<HTMLInputElement>("input", { type: "checkbox", checked: m.active });
  active.onchange = () => ((m.active = active.checked), commit(), renderProfiles(true));
  const raid = el<HTMLInputElement>("input", { type: "checkbox", checked: m.raid });
  raid.onchange = () => ((m.raid = raid.checked), commit());
  const now = el<HTMLButtonElement>("button", { className: "btn btn-sm", textContent: "▶", title: "L'écran tape ce message tout de suite" });
  now.onclick = () => void sendNow(me, cfg.cmd?.seq ?? 0, assembler(lignes), raid.checked).catch((e) => alert(e.message));
  const rm = el<HTMLButtonElement>("button", { className: "btn btn-sm", textContent: "✕", title: "Retirer ce message" });
  rm.onclick = () => (p.messages.splice(mi, 1), commit(), renderProfiles(true));
  const tools = el(
    "div",
    { className: "tools" },
    el<HTMLLabelElement>("label", { title: "Décoché : le message ne passe pas" }, active, "actif"),
    el<HTMLLabelElement>("label", { title: "L'écran tremble et change de couleur, comme une alerte" }, raid, "raid"),
    now,
    rm,
  );
  box.append(handle, el("div", {}, rows, apercu), tools);
  return box;
}

function profileBody(p: Profile, pi: number, profiles: Profile[], commit: () => void): HTMLElement {
  const body = el("div", { className: "body" });
  const ajouter = (text: string, raid = false) => {
    const m: SoonMsg = { id: newId(), text, active: true, raid };
    p.messages.push(m);
    focusKey = `${m.id}:${decouper(text).length - 1}`;
    commit();
    renderProfiles(true);
  };
  p.messages.forEach((m, mi) => body.append(messageEl(p, m, mi, commit)));

  const add = el<HTMLButtonElement>("button", { className: "btn btn-sm", textContent: "+ Message" });
  add.onclick = () => ajouter("[INFO] ");
  const idees = el("div", { className: "chips" }, el("span", { className: "hint" }, "Idées :"));
  for (const i of IDEES) {
    const c = el<HTMLButtonElement>("button", { className: "chip", type: "button", textContent: i.nom, title: i.texte });
    c.onclick = () => ajouter(i.texte, i.raid);
    idees.append(c);
  }
  const mots = el("div", { className: "chips" }, el("span", { className: "hint" }, "Mots magiques :"));
  for (const w of MOTS) {
    const c = el<HTMLButtonElement>("button", { className: "chip mot", type: "button", textContent: w, title: "Clique dans une ligne, puis ici : le mot y est ajouté" });
    // mousedown : le curseur reste dans la ligne.
    c.onmousedown = (e) => e.preventDefault();
    c.onclick = () => {
      const f = lastField;
      if (!f || !f.isConnected) return;
      const a = f.selectionStart ?? f.value.length;
      const b = f.selectionEnd ?? a;
      f.setRangeText(w, a, b, "end");
      f.dispatchEvent(new Event("input"));
      f.dispatchEvent(new Event("change"));
    };
    mots.append(c);
  }

  const left = el("div", { className: "row" }, add);
  if (p.kind === "event") {
    const sw = el<HTMLButtonElement>("button", { className: `btn btn-sm${p.on ? " btn-primary" : ""}`, textContent: p.on ? "Éteindre" : "Allumer" });
    sw.onclick = () => ((p.on = !p.on), commit(), renderProfiles(true));
    left.append(sw);
  }
  const right = el("div", { className: "row" });
  if (p.kind !== "general") {
    const name = el<HTMLInputElement>("input", { value: p.name, maxLength: 40, ariaLabel: "Nom du profil", title: p.kind === "jeu" ? "Écris le jeu comme dans la Barre" : "" });
    if (p.kind === "jeu") name.setAttribute("list", "games");
    if (p.kind === "invite") name.setAttribute("list", "members");
    name.onchange = () => ((p.name = name.value.trim() || p.name), commit());
    const del = el<HTMLButtonElement>("button", { className: "btn btn-sm btn-danger", textContent: "Supprimer" });
    del.onclick = () => confirm(`Supprimer le profil « ${p.name} » et ses messages ?`) && (profiles.splice(pi, 1), (openId = null), commit());
    right.append(name, del);
  }
  body.append(el("div", { className: "foot" }, left, right), idees, mots);
  return body;
}

$("new-prof").onclick = () => {
  const cards = $("cards");
  cards.hidden = !cards.hidden;
  if (!cards.hidden) $("c-jeu").focus();
};
const INPUT: Record<Exclude<ProfileKind, "general">, string> = { jeu: "c-jeu", invite: "c-invite", event: "c-event" };
document.querySelectorAll<HTMLButtonElement>("[data-kind]").forEach((b) => {
  const kind = b.dataset.kind as Exclude<ProfileKind, "general">;
  const input = $<HTMLInputElement>(INPUT[kind]);
  const create = () => {
    const p = nouveauProfil(kind, input.value, newId);
    if (!p) return void input.focus();
    input.value = "";
    $("cards").hidden = true;
    openId = p.id;
    void saveProfiles([...avecGeneral(cfg.profiles), p]);
  };
  b.onclick = create;
  input.onkeydown = (e) => e.key === "Enter" && create();
});

for (const modele of PROFILS_PRETS) {
  const c = el<HTMLButtonElement>("button", { className: "chip", type: "button", textContent: modele.label ?? modele.name, title: `S'allume quand tu joues à ${modele.name}` });
  c.onclick = () => {
    $("cards").hidden = true;
    const deja = cfg.profiles.find((p) => p.kind === modele.kind && p.name === modele.name);
    if (deja) return void ((openId = deja.id), renderProfiles(true));
    const p = profilPret(modele, newId);
    openId = p.id;
    void saveProfiles([...avecGeneral(cfg.profiles), p]);
  };
  $("prets").append(c);
}

// ---------- Aperçu ----------
const frame = $<HTMLIFrameElement>("frame");
frame.src = screenUrl;
const fit = () => (frame.style.transform = `scale(${$("preview").clientWidth / 1920})`);
new ResizeObserver(fit).observe($("preview"));

// ---------- Réglages ----------
$("obs-save").onclick = () =>
  void save({
    gameScene: $<HTMLInputElement>("scene").value.trim().slice(0, 80) || DEFAULT_SOON.gameScene,
    skin: $<HTMLSelectElement>("skin").value === "techwear" ? "techwear" : "classic",
    holdSeconds: Math.min(30, Math.max(2, Number($<HTMLInputElement>("hold").value) || 6)),
  }).then(() => ($("obs-out").textContent = "Enregistré."));

$("import").onclick = () => {
  const p = importLegacy($<HTMLTextAreaElement>("legacy").value);
  if (!p) {
    $("import-out").textContent = "Ce n'est pas une sauvegarde de l'ancien panneau.";
    return;
  }
  void saveProfiles([...avecGeneral(cfg.profiles), ...p]).then(() => ($("import-out").textContent = `${p.length} profil${p.length > 1 ? "s" : ""} ajouté${p.length > 1 ? "s" : ""}.`));
};

// ---------- Données ----------
watchBarre(me, (s) => {
  program = { now: s.current.name, next: s.next[0]?.name ?? "" };
  $("p-now").textContent = program.now || "rien";
  $("p-next").textContent = program.next || "rien";
  renderGames();
  renderProfiles();
});
watchSoon(me, (c) => {
  const first = !loaded;
  // Copie : la page modifie ses profils sur place avant de les enregistrer.
  cfg = structuredClone(c);
  loaded = true;
  if (first || document.activeElement !== guest) guest.value = c.guest;
  if (first) {
    $<HTMLInputElement>("scene").value = c.gameScene;
    $<HTMLSelectElement>("skin").value = c.skin;
    $<HTMLInputElement>("hold").value = String(c.holdSeconds);
  }
  renderProfiles();
});
renderGames();
