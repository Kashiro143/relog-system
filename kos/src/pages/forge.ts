import "../theme.css";
import { watchActors, watchModes, createActor, deleteActor, createMode, deleteMode } from "../registry";
import type { Permissions } from "../types";
import { PERMISSION_TYPES } from "../permissions";
import { flashError, armConfirmDelete } from "../ui/dialogs";
import {
  requireMember, watchInvites, watchOwner, createInvite, deleteInvite, claimOwnership, emailKey,
  createInviteCode, watchInviteCodes, revokeInviteCode, deleteInviteCode, inviteCodeState, inviteLink, type InviteCode,
} from "../auth";
import { siteUrl } from "../app/siteUrl";
import { watchGiphyKey, setGiphyKey } from "../relog/gifs";

const member = await requireMember({ ownerOnly: true });

const permsContainer = document.getElementById("actor-perms")!;
permsContainer.innerHTML = PERMISSION_TYPES.map(
  (perm) => `<label><input type="checkbox" data-perm="${perm}" ${perm === "can_change_mode" ? "checked" : ""}/> ${perm}</label>`,
).join("");

const actorPanel = document.getElementById("actor-panel")!;
document.getElementById("actor-create")!.addEventListener("click", () => {
  const id = (document.getElementById("actor-id") as HTMLInputElement).value.trim();
  if (!id) return flashError(actorPanel, "ID requis.");

  const permissions = {} as Permissions;
  permsContainer.querySelectorAll<HTMLInputElement>("input[data-perm]").forEach((el) => {
    permissions[el.dataset.perm!] = el.checked;
  });

  createActor({
    id,
    name: (document.getElementById("actor-name") as HTMLInputElement).value || id,
    color: (document.getElementById("actor-color") as HTMLInputElement).value,
    currentMode: "idle",
    status: "offline",
    permissions,
  });
});

const modePanel = document.getElementById("mode-panel")!;
document.getElementById("mode-create")!.addEventListener("click", () => {
  const id = (document.getElementById("mode-id") as HTMLInputElement).value.trim();
  if (!id) return flashError(modePanel, "ID requis.");

  createMode({
    id,
    label: (document.getElementById("mode-label") as HTMLInputElement).value || id,
    overlayUrl: (document.getElementById("mode-overlay") as HTMLInputElement).value,
    playerUrl: (document.getElementById("mode-player") as HTMLInputElement).value,
  });
});

let actorNames: Record<string, string> = {};
watchActors((actors) => {
  actorNames = Object.fromEntries(Object.values(actors).map((a) => [a.id, a.name]));
  renderCodes();
  renderInviteActorOptions(actors);
  const list = document.getElementById("actor-list")!;
  list.innerHTML = Object.values(actors)
    .map(
      (a) =>
        `<div class="list-item"><span><span class="status-dot" style="background:${a.color}"></span> ${a.name}</span><button class="del" data-id="${a.id}">×</button></div>`,
    )
    .join("");
  list.querySelectorAll<HTMLButtonElement>(".del").forEach((btn) => {
    armConfirmDelete(btn, () => deleteActor(btn.dataset.id!));
  });
});

watchModes((modes) => {
  const list = document.getElementById("mode-list")!;
  list.innerHTML = Object.values(modes)
    .map((m) => `<div class="list-item"><span>${m.label}</span><button class="del" data-id="${m.id}">×</button></div>`)
    .join("");
  list.querySelectorAll<HTMLButtonElement>(".del").forEach((btn) => {
    armConfirmDelete(btn, () => deleteMode(btn.dataset.id!));
  });
});

// --- Liens d'invitation ---

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const linkPanel = document.getElementById("link-panel")!;
const fresh = document.getElementById("fresh")!;
const freshLink = document.getElementById("fresh-link") as HTMLInputElement;
let codes: Record<string, InviteCode> = {};
let freshCode = "";

async function copy(text: string, btn: HTMLButtonElement) {
  await navigator.clipboard.writeText(text);
  const old = btn.textContent;
  btn.textContent = "✓ Copié";
  setTimeout(() => (btn.textContent = old), 1500);
}

document.getElementById("link-create")!.addEventListener("click", async (e) => {
  const btn = e.currentTarget as HTMLButtonElement;
  const note = document.getElementById("link-note") as HTMLInputElement;
  btn.disabled = true;
  try {
    const code = await createInviteCode(member.email, note.value);
    freshCode = code;
    freshLink.value = inviteLink(code);
    fresh.classList.add("on");
    note.value = "";
    freshLink.select();
  } catch {
    flashError(linkPanel, "Impossible de créer le lien (règles Firebase pas encore publiées ?).");
  } finally {
    btn.disabled = false;
  }
});
document.getElementById("fresh-copy")!.addEventListener("click", (e) => copy(freshLink.value, e.currentTarget as HTMLButtonElement));

const STATE_LABEL = { open: "en attente", used: "utilisé", expired: "expiré", revoked: "annulé" };
const day = (t: number) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

function renderCodes() {
  if (freshCode && (!codes[freshCode] || inviteCodeState(codes[freshCode]) !== "open")) fresh.classList.remove("on");
  const box = document.getElementById("codes")!;
  const rows = Object.entries(codes).sort(([, a], [, b]) => b.createdAt - a.createdAt);
  box.innerHTML = rows
    .map(([code, c]) => {
      const st = inviteCodeState(c);
      const title = c.note ? esc(c.note) : "Lien sans nom";
      let detail = `créé le ${day(c.createdAt)}`;
      if (st === "open") detail += ` · expire le ${day(c.expiresAt)}`;
      if (st === "used") detail = `a rejoint : ${esc(actorNames[c.actorId ?? ""] ?? c.actorId ?? "?")}${c.usedAt ? ` le ${day(c.usedAt)}` : ""}`;
      const acts =
        st === "open"
          ? `<button class="btn-sm" data-copy="${code}">📋 Copier</button><button class="btn-sm" data-revoke="${code}">Annuler</button>`
          : `<button class="btn-sm del" data-del="${code}" title="Retirer de la liste">×</button>`;
      return `<div class="code-row ${st}"><div><b>${title}<span class="tag ${st}">${STATE_LABEL[st]}</span></b><small>${detail}</small></div><div class="acts">${acts}</div></div>`;
    })
    .join("");
  box.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) => b.addEventListener("click", () => copy(inviteLink(b.dataset.copy!), b)));
  box.querySelectorAll<HTMLButtonElement>("[data-revoke]").forEach((b) => armConfirmDelete(b, () => revokeInviteCode(b.dataset.revoke!), "Annuler"));
  box.querySelectorAll<HTMLButtonElement>("[data-del]").forEach((b) => b.addEventListener("click", () => deleteInviteCode(b.dataset.del!)));
}

watchInviteCodes((c) => {
  codes = c;
  renderCodes();
});

// --- Propriétaire et invitations ---

const ownerClaim = document.getElementById("owner-claim")!;
watchOwner((ownerKey) => {
  ownerClaim.style.display = ownerKey ? "none" : "block";
});
document.getElementById("owner-claim-btn")!.addEventListener("click", () => claimOwnership(member.email));

const loginLink = document.getElementById("login-link") as HTMLInputElement;
loginLink.value = siteUrl("login.html");
document.getElementById("login-copy")!.addEventListener("click", () => navigator.clipboard.writeText(loginLink.value));

const inviteActor = document.getElementById("invite-actor") as HTMLSelectElement;
function renderInviteActorOptions(actors: Record<string, { id: string; name: string }>) {
  const current = inviteActor.value;
  inviteActor.innerHTML = Object.values(actors)
    .map((a) => `<option value="${a.id}">${a.name}</option>`)
    .join("");
  if (current) inviteActor.value = current;
}

const invitePanel = document.getElementById("invite-panel")!;
document.getElementById("invite-create")!.addEventListener("click", async () => {
  const emailInput = document.getElementById("invite-email") as HTMLInputElement;
  const email = emailInput.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return flashError(invitePanel, "Adresse e-mail invalide.");
  if (/[#$\[\]\/<>"']/.test(email)) return flashError(invitePanel, "Cette adresse contient un caractère non pris en charge.");
  if (!inviteActor.value) return flashError(invitePanel, "Choisis un membre.");
  await createInvite(email, inviteActor.value);
  emailInput.value = "";
});

watchInvites((invites) => {
  const list = document.getElementById("invite-list")!;
  const myKey = emailKey(member.email);
  list.innerHTML = Object.entries(invites)
    .map(
      ([key, inv]) =>
        `<div class="list-item"><span>${inv.email} → <strong>${inv.actorId}</strong>${key === myKey ? " (toi)" : ""}</span><button class="del" data-key="${key}">×</button></div>`,
    )
    .join("");
  list.querySelectorAll<HTMLButtonElement>(".del").forEach((btn) => {
    armConfirmDelete(btn, () => deleteInvite(btn.dataset.key!));
  });
});

// --- Clé GIPHY (recherche de GIF dans la console Re:log) ---

const giphyInput = document.getElementById("giphy-key") as HTMLInputElement;
const giphyStatus = document.getElementById("giphy-status")!;
watchGiphyKey((key) => {
  if (document.activeElement !== giphyInput) giphyInput.value = key ?? "";
  giphyStatus.textContent = key ? "Recherche GIPHY active ✓" : "Pas de clé : la recherche est désactivée (les liens collés marchent quand même).";
});
document.getElementById("giphy-save")!.addEventListener("click", async () => {
  await setGiphyKey(giphyInput.value);
  giphyStatus.textContent = giphyInput.value.trim() ? "Clé enregistrée ✓" : "Clé retirée.";
});
