// Connexion à l'API Twitch (Helix) depuis le navigateur, sans serveur : flux PKCE,
// application « K-OS » de type Publique (pas de secret).
//
// Le jeton reste dans le localStorage de CET appareil, jamais dans Firebase ni dans le dépôt :
// la page qui s'en sert tourne de toute façon dans le navigateur du streamer, et un jeton
// en base serait exposé par la moindre règle mal écrite.
//
// Le jeton de renouvellement d'un client public ne sert qu'une fois : le renouvellement passe
// par un verrou partagé entre onglets, et relit le stockage une fois le verrou obtenu.

import { SCOPE_CHAINE, TWITCH_FACULTATIFS, TWITCH_SCOPES, authorizeUrl, missingScopes, needsRefresh, parseReturn, parseStored, pkceChallenge, randomString, type Stored } from "./oauth";

import { attendreAccord, lireDemande, type Demande } from "./appareil";

export type { Stored as TwitchSession } from "./oauth";

/** Identifiant public de l'application Twitch « K-OS » (dev.twitch.tv). */
export const TWITCH_CLIENT_ID = "6q929pnf9qimi9tq8f95eg83aem9p5";

const STORE = "kos.twitch";
const FLOW = "kos.twitch.flow";
const ID = "https://id.twitch.tv/oauth2";

const redirectUri = () => `${location.origin}${import.meta.env.BASE_URL}compte.html`;

// ---------- Stockage ----------

const listeners = new Set<(s: Stored | null) => void>();

export function current(): Stored | null {
  return parseStored(localStorage.getItem(STORE));
}

/** Droits de TWITCH_SCOPES absents de la session enregistrée (vide si tout va bien ou si non connecté). */
export function missingTwitchScopes(s: Stored | null = current()): string[] {
  return s ? missingScopes(s.scopes, TWITCH_SCOPES) : [];
}

/** K-OS a-t-il l'accord pour changer la catégorie et le titre ? */
export function peutChangerChaine(s: Stored | null = current()): boolean {
  return !!s && s.scopes.includes(SCOPE_CHAINE);
}

function save(s: Stored | null) {
  if (s) localStorage.setItem(STORE, JSON.stringify(s));
  else localStorage.removeItem(STORE);
  for (const cb of listeners) cb(s);
}

/** Prévenu à chaque connexion, déconnexion ou renouvellement (aussi depuis un autre onglet). */
export function onTwitchChange(cb: (s: Stored | null) => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORE || e.key === null) cb(current());
  };
  addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    removeEventListener("storage", onStorage);
  };
}

// ---------- Connexion ----------

/** Envoie sur la page d'accord de Twitch. C'est le streamer qui accepte, sur Twitch. */
export async function startLogin(): Promise<void> {
  const verifier = randomString();
  const state = randomString(16);
  sessionStorage.setItem(FLOW, JSON.stringify({ verifier, state }));
  location.assign(authorizeUrl({ clientId: TWITCH_CLIENT_ID, redirectUri: redirectUri(), scopes: [...TWITCH_SCOPES, ...TWITCH_FACULTATIFS], state, challenge: await pkceChallenge(verifier) }));
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope?: string[];
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const r = await fetch(`${ID}/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: TWITCH_CLIENT_ID, ...body }) });
  if (!r.ok) throw Object.assign(new Error(`token ${r.status}`), { status: r.status });
  const t = (await r.json()) as TokenResponse;
  if (!t.access_token || !t.refresh_token) throw new Error("réponse incomplète");
  return t;
}

async function loadProfile(access: string) {
  const r = await fetch("https://api.twitch.tv/helix/users", { headers: { Authorization: `Bearer ${access}`, "Client-Id": TWITCH_CLIENT_ID } });
  if (!r.ok) throw new Error(`users ${r.status}`);
  const u = ((await r.json()) as { data: { id: string; login: string; display_name: string; broadcaster_type: string }[] }).data[0];
  if (!u) throw new Error("profil introuvable");
  return { userId: u.id, login: u.login, name: u.display_name || u.login, type: u.broadcaster_type || "" };
}

async function enregistrer(t: TokenResponse) {
  const profile = await loadProfile(t.access_token);
  save({ access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000, scopes: t.scope ?? TWITCH_SCOPES, ...profile });
}

const envoyer = (chemin: string, body: Record<string, string>) =>
  fetch(`${ID}/${chemin}`, { method: "POST", body: new URLSearchParams({ client_id: TWITCH_CLIENT_ID, ...body }), signal: AbortSignal.timeout(15_000) });

/** Dans le programme : prépare une connexion à accepter dans le navigateur habituel. */
export async function demanderConnexion(): Promise<Demande> {
  const r = await envoyer("device", { scopes: [...TWITCH_SCOPES, ...TWITCH_FACULTATIFS].join(" ") });
  const d = r.ok ? lireDemande(await r.json(), Date.now()) : null;
  if (!d) throw new Error(`device ${r.status}`);
  return d;
}

/** Attend que le streamer accepte sur Twitch, puis enregistre la connexion. */
export async function attendreConnexion(demande: Demande, annule: () => boolean): Promise<"ok" | "denied" | "failed" | "expired" | "cancelled"> {
  const fin = await attendreAccord({
    demande,
    interroger: async () => {
      const r = await envoyer("token", { scopes: [...TWITCH_SCOPES, ...TWITCH_FACULTATIFS].join(" "), device_code: demande.appareil, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
      return { status: r.status, corps: await r.json().catch(() => null) };
    },
    dormir: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    maintenant: Date.now,
    annule,
  });
  if (typeof fin === "string") return fin;
  try {
    await enregistrer(fin);
    return "ok";
  } catch {
    return "failed";
  }
}

export type LoginResult = "none" | "ok" | "denied" | "state" | "failed";

/** À appeler au chargement de Mon compte : termine la connexion si l'on revient de Twitch. */
export async function finishLogin(): Promise<LoginResult> {
  let flow: { verifier?: string; state?: string } = {};
  try {
    flow = JSON.parse(sessionStorage.getItem(FLOW) || "{}");
  } catch {
    /* rien */
  }
  const res = parseReturn(location.search, flow.state ?? null);
  if (res.kind === "none") return "none";
  // Le code et l'état ne restent ni dans l'adresse ni dans l'historique.
  const url = new URL(location.href);
  for (const k of ["code", "scope", "state", "error", "error_description"]) url.searchParams.delete(k);
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  sessionStorage.removeItem(FLOW);
  if (res.kind === "error") return res.reason === "denied" ? "denied" : res.reason === "state" ? "state" : "failed";
  if (!flow.verifier) return "state";
  try {
    const t = await tokenRequest({ code: res.code, code_verifier: flow.verifier, grant_type: "authorization_code", redirect_uri: redirectUri() });
    await enregistrer(t);
    return "ok";
  } catch {
    return "failed";
  }
}

// ---------- Jeton ----------

let pending: Promise<string | null> | null = null;

async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  return locks ? locks.request("kos.twitch.refresh", fn) : fn();
}

/** Renouvelle le jeton. `stale` : le jeton jugé périmé (un autre onglet l'a peut-être déjà remplacé). */
function refresh(stale: string): Promise<string | null> {
  pending ??= withLock(async () => {
    const s = current();
    if (!s) return null;
    if (s.access !== stale && !needsRefresh(s.expiresAt, Date.now())) return s.access;
    try {
      const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refresh });
      save({ ...s, access: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000, scopes: t.scope ?? s.scopes });
      return t.access_token;
    } catch (e) {
      // 400/401 : jeton de renouvellement refusé (expiré, déjà utilisé, accès retiré) → reconnexion.
      const status = (e as { status?: number }).status;
      if (status === 400 || status === 401) save(null);
      return null;
    }
  }).finally(() => (pending = null));
  return pending;
}

/** Jeton d'accès valide, ou null si le streamer doit (re)connecter Twitch. */
export async function getToken(): Promise<string | null> {
  const s = current();
  if (!s) return null;
  return needsRefresh(s.expiresAt, Date.now()) ? refresh(s.access) : s.access;
}

/** Appel à l'API Helix (`path` sans le préfixe, ex. « channel_points/custom_rewards?… »). */
export async function helix(path: string, init: RequestInit = {}): Promise<Response> {
  const call = (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    headers.set("Client-Id", TWITCH_CLIENT_ID);
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    return fetch(`https://api.twitch.tv/helix/${path.replace(/^\//, "")}`, { ...init, headers });
  };
  const token = await getToken();
  if (!token) throw new Error("Twitch non connecté");
  const r = await call(token);
  if (r.status !== 401) return r;
  const again = await refresh(token);
  if (!again) throw new Error("Twitch non connecté");
  return call(again);
}

/** Vérification demandée par Twitch (à l'ouverture puis toutes les heures). */
export async function validate(): Promise<boolean> {
  const s = current();
  if (!s) return false;
  try {
    const r = await fetch(`${ID}/validate`, { headers: { Authorization: `OAuth ${s.access}` } });
    if (r.ok) return true;
    if (r.status === 401) return (await refresh(s.access)) !== null;
    return true; // autre erreur passagère : on garde la session
  } catch {
    return true; // hors ligne : on réessaiera
  }
}

/** Retire l'accès de K-OS chez Twitch et oublie le jeton sur cet appareil. */
export async function logout(): Promise<void> {
  const s = current();
  save(null);
  if (!s) return;
  await fetch(`${ID}/revoke`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: TWITCH_CLIENT_ID, token: s.access }) }).catch(() => {});
}
