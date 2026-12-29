import "../theme.css";
import { ref, update } from "firebase/database";
import { db } from "../firebase";
import { requireMember, blockPage, signOut } from "../auth";
import { dansProgramme } from "../app/programme";
import { watchActors } from "../registry";
import { THEMES, onPrefs, savePrefs, type Prefs } from "../prefs";
import { attendreConnexion, current, demanderConnexion, finishLogin, missingTwitchScopes, logout as logoutTwitch, onTwitchChange, peutChangerChaine, startLogin, validate, type LoginResult, type TwitchSession } from "../twitch/auth";

const member = await requireMember();
const me = member.actorId;
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log : demande une invitation à Kashiro.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const PALETTE = ["#00d4ff", "#3dffb0", "#ffd34d", "#ff9f1c", "#ff4757", "#ff5fd2", "#a46bff", "#ffffff"];

function feedback(id: string, kind: "ok" | "err", text: string) {
  const el = $(id);
  el.className = `feedback ${kind}`;
  el.textContent = text;
  setTimeout(() => {
    if (el.textContent === text) el.textContent = "";
  }, 3000);
}

// ---------- Compte ----------

// Adresse masquée par défaut (elle pourrait passer en stream), visible 8 s sur demande.
const masked = member.email.replace(/^(.).*(@.*)$/, (_, a: string, b: string) => `${a}${"•".repeat(6)}${b.replace(/^@(.).*(\.[^.]+)$/, (_m: string, c: string, d: string) => `@${c}•••${d}`)}`);
const emailEl = $("email");
const revealBtn = $<HTMLButtonElement>("reveal");
let hideTimer: ReturnType<typeof setTimeout> | undefined;
function showEmail(visible: boolean) {
  emailEl.textContent = visible ? member.email : masked;
  revealBtn.textContent = visible ? "Masquer" : "Afficher";
  revealBtn.setAttribute("aria-pressed", String(visible));
  clearTimeout(hideTimer);
  if (visible) hideTimer = setTimeout(() => showEmail(false), 8000);
}
revealBtn.addEventListener("click", () => showEmail(emailEl.textContent === masked));
showEmail(false);
$("actor").textContent = me;
$("role").textContent = member.isOwner ? "Propriétaire du K-OS" : "Membre Re:log";
$("logout").addEventListener("click", () => signOut());

// ---------- Twitch ----------

const TW_TYPES: Record<string, string> = { partner: "partenaire", affiliate: "affilié·e" };

/** Connexion en attente d'accord dans le navigateur (programme seulement). */
let attente: object | null = null;

function renderTwitch(s: TwitchSession | null) {
  const state = $("tw-state");
  const warn = $("tw-warn");
  const missing = missingTwitchScopes(s);
  const login = $<HTMLButtonElement>("tw-login");
  login.hidden = attente !== null || (!!s && !missing.length && peutChangerChaine(s));
  login.textContent = s ? "Reconnecter Twitch" : "Se connecter à Twitch";
  $("tw-logout").hidden = !s;
  if (!s) {
    state.textContent = "Non connecté·e";
    warn.hidden = true;
    return;
  }
  state.replaceChildren("Connecté·e à ", Object.assign(document.createElement("b"), { textContent: s.login }), TW_TYPES[s.type] ? ` (${TW_TYPES[s.type]})` : "");
  if (missing.length) {
    warn.hidden = false;
    warn.textContent = "Reconnexion nécessaire : K-OS demande de nouveaux droits Twitch. Clique sur « Reconnecter Twitch » et accepte.";
    return;
  }
  if (!peutChangerChaine(s)) {
    warn.hidden = false;
    warn.textContent = "Pour changer ton jeu et ton titre depuis K-OS, reconnecte Twitch. Le reste marche déjà.";
    return;
  }
  warn.hidden = !!TW_TYPES[s.type];
  warn.textContent = "Cette chaîne n'est ni affiliée ni partenaire : Twitch n'y permet pas les récompenses de points de chaîne.";
}

const TW_RESULTS: Record<Exclude<LoginResult, "none">, [ "ok" | "err", string ]> = {
  ok: ["ok", "Twitch connecté ✓"],
  denied: ["err", "Connexion annulée sur Twitch."],
  state: ["err", "Connexion interrompue : réessaie depuis ce même onglet."],
  failed: ["err", "Twitch n'a pas donné l'accès : réessaie."],
};

$("tw-login").addEventListener("click", () => {
  if (dansProgramme()) return void connecterParNavigateur();
  startLogin().catch(() => feedback("tw-fb", "err", "Impossible d'ouvrir Twitch."));
});

/** Dans le programme : on accepte dans son navigateur habituel, K-OS attend la réponse. */
async function connecterParNavigateur() {
  const moi = (attente = {});
  const mien = () => attente === moi;
  const lien = $<HTMLAnchorElement>("tw-ouvrir");
  $("tw-login").hidden = true;
  let r: Awaited<ReturnType<typeof attendreConnexion>>;
  try {
    const demande = await demanderConnexion();
    if (!mien()) return;
    $("tw-code").textContent = demande.code;
    lien.href = demande.adresse;
    $("tw-attente").hidden = false;
    window.open(demande.adresse, "_blank");
    r = await attendreConnexion(demande, () => !mien());
  } catch {
    r = "failed";
  }
  if (!mien()) return;
  finirAttente();
  if (r === "expired") feedback("tw-fb", "err", "Pas de réponse de Twitch : réessaie.");
  else if (r !== "cancelled") feedback("tw-fb", ...TW_RESULTS[r]);
}
function finirAttente() {
  attente = null;
  $("tw-attente").hidden = true;
  renderTwitch(current());
}
$("tw-annuler").addEventListener("click", finirAttente);

$("tw-logout").addEventListener("click", () => {
  logoutTwitch().then(() => feedback("tw-fb", "ok", "Twitch déconnecté."));
});
onTwitchChange(renderTwitch);
renderTwitch(current());
finishLogin().then((r) => {
  if (r !== "none") feedback("tw-fb", ...TW_RESULTS[r]);
  renderTwitch(current());
  void validate().then(() => renderTwitch(current()));
});
setInterval(() => void validate(), 3600_000);

// ---------- Profil ----------

let color = "#00d4ff";
let loaded = false;

function renderIdentity(name: string) {
  $("id-name").textContent = name || me!;
  $("id-sub").textContent = member.isOwner ? "Propriétaire · Re:log" : "Membre · Re:log";
  const avatar = $("avatar");
  avatar.textContent = (name || me!).slice(0, 1).toUpperCase();
  avatar.style.setProperty("--c", color);
}

function renderSwatches() {
  const box = $("swatches");
  box.replaceChildren();
  for (const c of PALETTE) {
    const b = document.createElement("button");
    b.type = "button";
    b.style.setProperty("--c", c);
    b.title = c;
    b.setAttribute("aria-label", `Couleur ${c}`);
    b.className = c.toLowerCase() === color.toLowerCase() ? "on" : "";
    b.addEventListener("click", () => {
      color = c;
      renderSwatches();
      renderIdentity($<HTMLInputElement>("name").value.trim());
    });
    box.appendChild(b);
  }
  const custom = document.createElement("input");
  custom.type = "color";
  custom.value = /^#[0-9a-f]{6}$/i.test(color) ? color : "#00d4ff";
  custom.title = "Autre couleur";
  custom.setAttribute("aria-label", "Choisir une autre couleur");
  custom.addEventListener("input", () => {
    color = custom.value;
    renderIdentity($<HTMLInputElement>("name").value.trim());
    box.querySelectorAll("button").forEach((b) => b.classList.remove("on"));
  });
  box.appendChild(custom);
}

watchActors((actors) => {
  const a = actors[me];
  if (!a || loaded) return; // on ne réécrit pas ce que l'utilisateur est en train de modifier
  loaded = true;
  color = /^#[0-9a-f]{6}$/i.test(a.color || "") ? a.color : "#00d4ff";
  $<HTMLInputElement>("name").value = a.name || me;
  renderSwatches();
  renderIdentity(a.name || me);
});
$("name").addEventListener("input", () => renderIdentity($<HTMLInputElement>("name").value.trim()));

$("save-profile").addEventListener("click", async () => {
  const name = $<HTMLInputElement>("name").value.trim();
  if (!name) return feedback("profile-fb", "err", "Donne un nom à afficher.");
  try {
    await update(ref(db, `registry/users/${me}`), { name: name.slice(0, 24), color: color.toLowerCase() });
    feedback("profile-fb", "ok", "Profil mis à jour sur tout le réseau ✓");
  } catch {
    feedback("profile-fb", "err", "Transmission refusée : profil non enregistré.");
  }
});

// ---------- Style du K-OS ----------

function renderThemes(p: Prefs) {
  const box = $("themes");
  box.replaceChildren();
  for (const t of THEMES) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `theme${p.theme === t.id ? " on" : ""}`;
    b.setAttribute("aria-pressed", String(p.theme === t.id));
    b.innerHTML = `<span class="mini ${t.id}" aria-hidden="true"><i class="p"></i><i class="t"></i><i class="s"></i></span><span><b></b><small></small></span>`;
    b.querySelector("b")!.textContent = t.label;
    if (t.id === "cockpit") b.querySelector("b")!.insertAdjacentHTML("beforeend", `<span class="tag">défaut</span>`);
    b.querySelector("small")!.textContent = t.hint;
    b.addEventListener("click", () => {
      savePrefs(me!, { theme: t.id })
        .then(() => feedback("prefs-fb", "ok", `Style « ${t.label} » activé ✓`))
        .catch(() => feedback("prefs-fb", "err", "Préférence non enregistrée."));
    });
    box.appendChild(b);
  }
}

// ---------- Expérience ----------

function renderOptions(p: Prefs) {
  document.querySelectorAll<HTMLElement>(".seg[data-pref]").forEach((seg) => {
    const key = seg.dataset.pref as keyof Prefs;
    seg.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      const on = String(p[key]) === b.dataset.v;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
  });
}
document.querySelectorAll<HTMLElement>(".seg[data-pref]").forEach((seg) => {
  seg.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    const key = seg.dataset.pref as keyof Prefs;
    const raw = b.dataset.v!;
    const value = raw === "true" ? true : raw === "false" ? false : raw;
    savePrefs(me!, { [key]: value } as Partial<Prefs>)
      .then(() => feedback("prefs-fb", "ok", "Préférence enregistrée ✓"))
      .catch(() => feedback("prefs-fb", "err", "Préférence non enregistrée."));
  });
});

onPrefs((p) => {
  renderThemes(p);
  renderOptions(p);
});
