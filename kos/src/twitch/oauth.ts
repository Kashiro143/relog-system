// Fonctions pures de la connexion Twitch (PKCE, client public). Testées par oauth.test.ts.
// Aucune dépendance au navigateur hormis Web Crypto (présent aussi dans Node).

/** Droits sans lesquels K-OS ne marche pas. En ajouter un coupe les achats jusqu'à la reconnexion. */
export const TWITCH_SCOPES = ["channel:manage:redemptions", "moderator:manage:banned_users"];
/** Changer la catégorie et le titre du stream. */
export const SCOPE_CHAINE = "channel:manage:broadcast";
/** Demandés à la connexion, mais leur absence ne bloque rien d'autre. */
export const TWITCH_FACULTATIFS = [SCOPE_CHAINE];

export interface Stored {
  access: string;
  refresh: string;
  /** Expiration du jeton d'accès (ms depuis 1970). */
  expiresAt: number;
  userId: string;
  login: string;
  name: string;
  /** broadcaster_type de Twitch : "partner", "affiliate" ou "" (aucun). */
  type: string;
  scopes: string[];
}

/** Marge avant l'expiration où l'on renouvelle déjà le jeton. */
export const REFRESH_MARGIN_MS = 5 * 60000;

export function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomString(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(hash));
}

export function authorizeUrl(o: { clientId: string; redirectUri: string; scopes: string[]; state: string; challenge: string }): string {
  const p = new URLSearchParams({
    response_type: "code",
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    scope: o.scopes.join(" "),
    state: o.state,
    code_challenge: o.challenge,
    code_challenge_method: "S256",
  });
  return `https://id.twitch.tv/oauth2/authorize?${p.toString().replace(/\+/g, "%20")}`;
}

export type ReturnResult = { kind: "none" } | { kind: "code"; code: string } | { kind: "error"; reason: "denied" | "state" | "other" };

/** Lit l'adresse de retour de Twitch (`?code=…&state=…` ou `?error=…`). */
export function parseReturn(search: string, expectedState: string | null): ReturnResult {
  const p = new URLSearchParams(search);
  const code = p.get("code");
  const error = p.get("error");
  if (!code && !error) return { kind: "none" };
  if (error) return { kind: "error", reason: error === "access_denied" ? "denied" : "other" };
  if (!expectedState || p.get("state") !== expectedState) return { kind: "error", reason: "state" };
  return { kind: "code", code: code! };
}

export function needsRefresh(expiresAt: number, now: number): boolean {
  return expiresAt - now < REFRESH_MARGIN_MS;
}

/** Stockage local relu prudemment : tout ce qui est incomplet compte comme « non connecté ». */
export function parseStored(raw: string | null): Stored | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const str = (k: string) => typeof o[k] === "string";
  if (!str("access") || !str("refresh") || !str("userId") || !str("login") || !str("name") || !str("type")) return null;
  if (typeof o.expiresAt !== "number" || !Array.isArray(o.scopes) || !o.scopes.every((s) => typeof s === "string")) return null;
  if (!o.access || !o.refresh) return null;
  return {
    access: o.access as string,
    refresh: o.refresh as string,
    expiresAt: o.expiresAt,
    userId: o.userId as string,
    login: o.login as string,
    name: o.name as string,
    type: o.type as string,
    scopes: o.scopes as string[],
  };
}

/** Droits demandés par K-OS que la session enregistrée n'a pas encore (il faut se reconnecter). */
export function missingScopes(have: string[], want: string[]): string[] {
  return want.filter((s) => !have.includes(s));
}
