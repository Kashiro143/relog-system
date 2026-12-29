import { test } from "node:test";
import assert from "node:assert/strict";
import { SCOPE_CHAINE, TWITCH_FACULTATIFS, TWITCH_SCOPES, authorizeUrl, base64url, missingScopes, needsRefresh, parseReturn, parseStored, pkceChallenge, randomString } from "./oauth.ts";

test("PKCE : vecteur de la RFC 7636", async () => {
  assert.equal(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});

test("base64url sans +, / ni =", () => {
  assert.equal(base64url(new Uint8Array([251, 255, 191])), "-_-_");
  assert.equal(base64url(new Uint8Array([1])), "AQ");
  const r = randomString();
  assert.match(r, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(r, randomString());
});

test("adresse d'autorisation", () => {
  const u = new URL(authorizeUrl({ clientId: "abc", redirectUri: "https://x.io/compte.html", scopes: ["channel:manage:redemptions"], state: "st", challenge: "ch" }));
  assert.equal(u.origin + u.pathname, "https://id.twitch.tv/oauth2/authorize");
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.get("client_id"), "abc");
  assert.equal(u.searchParams.get("redirect_uri"), "https://x.io/compte.html");
  assert.equal(u.searchParams.get("scope"), "channel:manage:redemptions");
  assert.equal(u.searchParams.get("state"), "st");
  assert.equal(u.searchParams.get("code_challenge"), "ch");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.ok(u.search.includes("channel%3Amanage%3Aredemptions"));
});

test("retour de Twitch", () => {
  assert.deepEqual(parseReturn("", "st"), { kind: "none" });
  assert.deepEqual(parseReturn("?tab=1", "st"), { kind: "none" });
  assert.deepEqual(parseReturn("?code=C1&scope=x&state=st", "st"), { kind: "code", code: "C1" });
  assert.deepEqual(parseReturn("?code=C1&state=autre", "st"), { kind: "error", reason: "state" });
  assert.deepEqual(parseReturn("?code=C1&state=st", null), { kind: "error", reason: "state" });
  assert.deepEqual(parseReturn("?error=access_denied&error_description=x&state=st", "st"), { kind: "error", reason: "denied" });
  assert.deepEqual(parseReturn("?error=server_error&state=st", "st"), { kind: "error", reason: "other" });
});

test("faut-il renouveler ?", () => {
  const now = 1_000_000;
  assert.equal(needsRefresh(now + 4 * 60000, now), true);
  assert.equal(needsRefresh(now + 10 * 60000, now), false);
  assert.equal(needsRefresh(now - 1, now), true);
});

test("lecture du stockage", () => {
  const ok = { access: "a", refresh: "r", expiresAt: 5, userId: "1", login: "k", name: "K", type: "affiliate", scopes: ["s"] };
  assert.equal(parseStored(null), null);
  assert.equal(parseStored("{cassé"), null);
  assert.equal(parseStored(JSON.stringify({ ...ok, refresh: undefined })), null);
  assert.equal(parseStored(JSON.stringify({ ...ok, expiresAt: "5" })), null);
  assert.equal(parseStored("null"), null);
  assert.deepEqual(parseStored(JSON.stringify(ok)), ok);
  assert.deepEqual(parseStored(JSON.stringify({ ...ok, type: "" })), { ...ok, type: "" });
});

test("droits manquants après l'ajout d'un scope", () => {
  assert.deepEqual(missingScopes(["a"], ["a", "b"]), ["b"]);
  assert.deepEqual(missingScopes(["b", "a"], ["a", "b"]), []);
  assert.deepEqual(missingScopes([], ["a"]), ["a"]);
});

test("changer la chaîne est facultatif : une ancienne connexion garde ses achats", () => {
  const ancienne = ["channel:manage:redemptions", "moderator:manage:banned_users"];
  assert.deepEqual(missingScopes(ancienne, TWITCH_SCOPES), []);
  assert.equal(TWITCH_SCOPES.includes(SCOPE_CHAINE), false);
  assert.deepEqual(missingScopes(ancienne, TWITCH_FACULTATIFS), [SCOPE_CHAINE]);
});
