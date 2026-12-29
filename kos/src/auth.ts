import {
  onAuthStateChanged,
  signOut as fbSignOut,
  signInWithCredential,
  signInWithPopup,
  GoogleAuthProvider,
  type User,
} from "firebase/auth";
import { ref, get, set, remove, update, onValue, serverTimestamp, type Unsubscribe } from "firebase/database";
import { auth, db } from "./firebase";
import { appUrl } from "./appUrl";
import { siteUrl } from "./app/siteUrl";
import { mountBars, mountShell } from "./ui/shell";
import { invoke } from "@tauri-apps/api/core";
import { randomString } from "./twitch/oauth";

// Connexion par compte Google : l'adresse vérifiée est liée au membre.
// Kashiro invite une adresse depuis la page Membres : auth/invites/{emailKey} = { actorId, email }.
// Le propriétaire du K-OS est désigné par auth/owner = emailKey (revendiqué une seule fois).

export { auth };

export interface Invite {
  actorId: string;
  email: string;
  invitedAt: number;
}

export interface Member {
  user: User;
  email: string;
  /** Membre Re:log lié à cette adresse (null si non invité). */
  actorId: string | null;
  isOwner: boolean;
  /** Aucun propriétaire n'a encore été revendiqué. */
  ownerUnclaimed: boolean;
}

/** Les clés Realtime Database ne peuvent pas contenir de "." */
export function emailKey(email: string): string {
  return email.trim().toLowerCase().replace(/\./g, ",");
}

function currentUser(): Promise<User | null> {
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => {
      stop();
      resolve(user);
    });
  });
}

export async function resolveMember(user: User): Promise<Member> {
  const email = user.email ?? "";
  const key = emailKey(email);
  const [invite, owner] = await Promise.all([get(ref(db, `auth/invites/${key}`)), get(ref(db, "auth/owner"))]);
  // En développement seulement : ?apercu=membre montre les pages comme un membre les voit
  // (l'écriture reste celle du compte connecté). Retiré du site publié par Vite.
  const preview = import.meta.env.DEV && new URLSearchParams(location.search).get("apercu") === "membre";
  return {
    user,
    email,
    actorId: (invite.val() as Invite | null)?.actorId ?? null,
    isOwner: owner.val() === key && !preview,
    ownerUnclaimed: !owner.exists(),
  };
}

// --- Connexion ---

/** N'accepte qu'un chemin interne au site, pour éviter toute redirection vers l'extérieur. */
export function safeNext(next: string | null): string {
  const base = import.meta.env.BASE_URL;
  if (!next) return base;
  try {
    const target = new URL(next, window.location.origin);
    if (target.origin === window.location.origin && target.pathname.startsWith(base)) {
      return target.pathname + target.search;
    }
  } catch {
    /* adresse illisible : retour à l'accueil */
  }
  return base;
}

/**
 * Fenêtre Google. Pas de redirection : sur GitHub Pages, le domaine d'auth
 * (firebaseapp.com) diffère du site et les navigateurs bloquent ce retour.
 */
export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  await signInWithPopup(auth, provider);
}

/** Dans le programme : on choisit son compte dans son navigateur habituel (google.html). */
export async function signInParNavigateur() {
  const jeton = await invoke<string>("google_navigateur", { secret: randomString() });
  await signInWithCredential(auth, GoogleAuthProvider.credential(jeton));
}

export function signOut() {
  return fbSignOut(auth);
}

export function authErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  const messages: Record<string, string> = {
    "auth/operation-not-allowed": "La connexion Google n'est pas activée dans la console Firebase.",
    "auth/too-many-requests": "Trop de tentatives, attends quelques minutes.",
    "auth/network-request-failed": "Pas de connexion réseau.",
    "auth/unauthorized-domain": "Ce domaine n'est pas autorisé dans Firebase Authentication (Settings > Authorized domains).",
    "auth/popup-blocked": "Le navigateur a bloqué la fenêtre Google. Autorise les pop-ups pour ce site.",
    "auth/popup-closed-by-user": "Fenêtre Google fermée avant la fin.",
    "auth/cancelled-popup-request": "Fenêtre Google fermée avant la fin.",
  };
  return messages[code] ?? `Erreur inattendue (${code || String(err)}).`;
}

// --- Garde des pages ---

function loginUrl(): string {
  const next = window.location.pathname + window.location.search;
  return `${appUrl("login.html")}?next=${encodeURIComponent(next)}`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Écran plein qui bloque la page, avec un bouton de déconnexion. */
export function blockPage(title: string, message: string, withSignOut = true) {
  document.body.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;">
      <div class="panel" style="max-width:420px;width:100%;text-align:center;">
        <h3>${escapeHtml(title)}</h3>
        <p style="color:var(--text-dim);font-size:0.9rem;">${escapeHtml(message)}</p>
        <div style="display:flex;gap:8px;justify-content:center;margin-top:16px;">
          <a class="btn" href="${appUrl("")}">Accueil</a>
          ${withSignOut ? '<button id="kos-block-signout">Se déconnecter</button>' : ""}
        </div>
      </div>
    </div>`;
  document.getElementById("kos-block-signout")?.addEventListener("click", async () => {
    await signOut();
    window.location.href = loginUrl();
  });
}

/**
 * À appeler en tête des pages protégées. Redirige vers login.html si personne
 * n'est connecté ; bloque la page si l'adresse n'a pas le droit d'y être.
 * ownerOnly laisse passer tant qu'aucun propriétaire n'a été revendiqué
 * (premier passage de Kashiro dans la page Membres).
 */
export async function requireMember(opts: { ownerOnly?: boolean } = {}): Promise<Member> {
  mountBars();
  const user = await currentUser();
  if (!user) {
    window.location.replace(loginUrl());
    return new Promise<Member>(() => {});
  }
  const member = await resolveMember(user);
  if (opts.ownerOnly && !member.isOwner && !member.ownerUnclaimed) {
    blockPage("Accès réservé", `Cette page est réservée au propriétaire du K-OS. Tu es connecté avec ${member.email}.`);
    return new Promise<Member>(() => {});
  }
  if (!opts.ownerOnly && !member.actorId && !member.isOwner) {
    blockPage("Adresse non invitée", `${member.email} n'est liée à aucun membre Re:log. Demande une invitation à Kashiro.`);
    return new Promise<Member>(() => {});
  }
  const open = await mountShell(member, async () => {
    await signOut();
    window.location.href = loginUrl();
  });
  // Outil fermé par le propriétaire : la page ne démarre pas (écran « Accès fermé »).
  if (!open) return new Promise<Member>(() => {});
  return member;
}

// --- Gestion des invitations (Forge) ---

export function watchInvites(callback: (invites: Record<string, Invite>) => void): Unsubscribe {
  return onValue(ref(db, "auth/invites"), (snap) => callback(snap.val() ?? {}));
}

export function watchOwner(callback: (ownerKey: string | null) => void): Unsubscribe {
  return onValue(ref(db, "auth/owner"), (snap) => callback(snap.val()));
}

export function createInvite(email: string, actorId: string) {
  const invite: Invite = { actorId, email: email.trim().toLowerCase(), invitedAt: Date.now() };
  return set(ref(db, `auth/invites/${emailKey(email)}`), invite);
}

export function deleteInvite(key: string) {
  return remove(ref(db, `auth/invites/${key}`));
}

export function claimOwnership(email: string) {
  return set(ref(db, "auth/owner"), emailKey(email));
}

// --- Liens d'invitation (un streamer rejoint seul, sans saisie d'adresse) ---
// auth/inviteCodes/{code} = { createdAt, expiresAt, by, note?, revoked?, usedBy?, usedAt?, actorId? }
// L'ami ouvre rejoindre.html?code=…, se connecte avec Google, choisit son nom :
// une seule écriture crée son invitation, son membre et marque le lien utilisé.

export interface InviteCode {
  createdAt: number;
  expiresAt: number;
  by: string;
  note?: string;
  revoked?: boolean;
  usedBy?: string;
  usedAt?: number;
  actorId?: string;
}

export const INVITE_DAYS = 7;

export type InviteCodeState = "open" | "used" | "expired" | "revoked";

export function inviteCodeState(c: InviteCode, now = Date.now()): InviteCodeState {
  if (c.usedBy) return "used";
  if (c.revoked) return "revoked";
  if (c.expiresAt <= now) return "expired";
  return "open";
}

export function inviteLink(code: string): string {
  return `${siteUrl("rejoindre.html")}?code=${code}`;
}

/** Code aléatoire de 16 caractères (lettres et chiffres sans ambiguïté). */
function randomCode(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}

export async function createInviteCode(ownerEmail: string, note: string): Promise<string> {
  const code = randomCode();
  const now = Date.now();
  const data: InviteCode = { createdAt: now, expiresAt: now + INVITE_DAYS * 86400000, by: emailKey(ownerEmail) };
  if (note.trim()) data.note = note.trim().slice(0, 60);
  await set(ref(db, `auth/inviteCodes/${code}`), data);
  return code;
}

export function watchInviteCodes(callback: (codes: Record<string, InviteCode>) => void): Unsubscribe {
  return onValue(ref(db, "auth/inviteCodes"), (snap) => callback(snap.val() ?? {}));
}

export function revokeInviteCode(code: string) {
  return set(ref(db, `auth/inviteCodes/${code}/revoked`), true);
}

export function deleteInviteCode(code: string) {
  return remove(ref(db, `auth/inviteCodes/${code}`));
}

export async function readInviteCode(code: string): Promise<InviteCode | null> {
  if (!/^[a-z0-9]{8,40}$/.test(code)) return null;
  const snap = await get(ref(db, `auth/inviteCodes/${code}`));
  return (snap.val() as InviteCode | null) ?? null;
}

/** Transforme un nom en identifiant de membre (a-z, 0-9, _ et -). */
export function slugId(name: string): string {
  const s = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 20);
  return s.length >= 2 ? s : `membre_${s}`.slice(0, 20);
}

/** Premier identifiant libre à partir du nom (ajoute 2, 3… si déjà pris). */
export async function freeActorId(name: string): Promise<string> {
  const base = slugId(name);
  for (let i = 1; i < 50; i++) {
    const id = i === 1 ? base : `${base.slice(0, 20)}${i}`;
    const snap = await get(ref(db, `registry/users/${id}/name`));
    if (!snap.exists()) return id;
  }
  return `${base.slice(0, 14)}_${randomCode().slice(0, 6)}`;
}

export async function claimInviteCode(email: string, code: string, profile: { name: string; color: string; twitch?: string }) {
  const key = emailKey(email);
  const actorId = await freeActorId(profile.name);
  const actor: Record<string, unknown> = {
    id: actorId,
    name: profile.name.slice(0, 24),
    color: profile.color.toLowerCase(),
    currentMode: "idle",
    status: "offline",
  };
  if (profile.twitch) actor.twitch = profile.twitch;
  await update(ref(db), {
    [`auth/inviteCodes/${code}/usedBy`]: key,
    [`auth/inviteCodes/${code}/usedAt`]: serverTimestamp(),
    [`auth/inviteCodes/${code}/actorId`]: actorId,
    [`auth/invites/${key}`]: { actorId, email: email.trim().toLowerCase(), invitedAt: serverTimestamp(), code },
    [`registry/users/${actorId}`]: actor,
  });
  return actorId;
}
