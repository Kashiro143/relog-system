import { test } from "node:test";
import assert from "node:assert/strict";
import { killAt } from "./timeline.ts";
import {
  parseShot, shotFromChat, RecentChat, killSettingsToDb, parseKillSettings, fillKill, redemptionChat, RedemptionMatcher, claimIn, checkTarget, banPrecheck, banRequest, banOutcome,
  KILL_DEFAULTS, DEFAULT_PROTECTED, REFUSAL_TEXT,
} from "./kill.ts";

const MIN = 60000;
const who = (login: string, user = login, o: Partial<{ broadcaster: boolean; moderator: boolean; vip: boolean }> = {}) => ({
  login, userId: "id-" + login, user, broadcaster: false, moderator: false, vip: false, ...o,
});

test("parseShot : @cible et cri", () => {
  assert.deepEqual(parseShot("@Moustik42 prépare-toi !"), { target: "moustik42", cry: "prépare-toi !" });
});

test("parseShot : virgule de fin retirée, cri vide", () => {
  assert.deepEqual(parseShot("Moustik42, "), { target: "moustik42", cry: "" });
});

test("parseShot : vide, @ seul, ponctuation seule → cible vide", () => {
  assert.equal(parseShot("").target, "");
  assert.equal(parseShot("@").target, "");
  assert.equal(parseShot("!!!").target, "");
  assert.equal(parseShot("   ").target, "");
});

test("parseShot : cri coupé à 80", () => {
  assert.equal(parseShot("x " + "a".repeat(200)).cry.length, 80);
});

test("parseShot : liens retirés du cri", () => {
  const c = parseShot("x va voir https://evil.tld/a et www.b.fr").cry;
  assert.ok(!c.includes("http"));
  assert.ok(!c.includes("www."));
  assert.ok(c.startsWith("va voir"));
});

test("RecentChat : login ou nom d'affichage, fenêtre", () => {
  const r = new RecentChat();
  r.note(who("moustik42", "Moustik42"), 0);
  r.note(who("musutiku", "ムスティク"), 0);
  assert.equal(r.find("MOUSTIK42", 9 * MIN, 10 * MIN)?.login, "moustik42");
  assert.equal(r.find("moustik42", 11 * MIN, 10 * MIN), null);
  assert.equal(r.find("ムスティク", 1, 10 * MIN)?.login, "musutiku");
  assert.equal(r.find("inconnu", 1, 10 * MIN), null);
});

test("RecentChat : taille bornée, le plus ancien part", () => {
  const r = new RecentChat(3);
  for (const n of ["a", "b", "c", "d"]) r.note(who(n), 0);
  assert.equal(r.find("a", 0, MIN), null);
  assert.equal(r.find("d", 0, MIN)?.login, "d");
});

test("RecentChat : prune retire les vieux, nom d'affichage compris", () => {
  const r = new RecentChat();
  r.note(who("vieux", "Vieux"), 0);
  r.note(who("jeune"), 20 * MIN);
  r.prune(20 * MIN, 10 * MIN);
  assert.equal(r.find("vieux", 0, 100 * MIN), null);
  assert.equal(r.find("Vieux", 0, 100 * MIN), null);
  assert.equal(r.find("jeune", 20 * MIN, 10 * MIN)?.login, "jeune");
});

test("checkTarget : chaque raison", () => {
  const r = new RecentChat();
  const now = MIN;
  r.note(who("tireur", "Tireur"), now);
  r.note(who("cible", "Cible"), now);
  r.note(who("modo", "Modo", { moderator: true }), now);
  r.note(who("vipp", "Vipp", { vip: true }), now);
  r.note(who("boss", "Boss", { broadcaster: true }), now);
  r.note(who("nightbot", "Nightbot"), now);
  const s = KILL_DEFAULTS;
  const ck = (target: string) => checkTarget("tireur", { target, cry: "" }, r, now, s);
  const reason = (x: ReturnType<typeof ck>) => (x.ok ? "ok" : x.reason);
  assert.equal(reason(ck("")), "vide");
  assert.equal(reason(ck("tireur")), "soi-meme");
  assert.equal(reason(ck("absent")), "absent");
  assert.equal(reason(ck("modo")), "protege");
  assert.equal(reason(ck("vipp")), "protege");
  assert.equal(reason(ck("boss")), "protege");
  assert.equal(reason(ck("nightbot")), "protege");
  const ok = ck("cible");
  assert.ok(ok.ok && ok.who.userId === "id-cible");
  const bad = ck("absent");
  assert.ok(!bad.ok && bad.text === REFUSAL_TEXT.absent);
});

test("checkTarget : viser son propre nom d'affichage est refusé", () => {
  const r = new RecentChat();
  r.note(who("x_user", "ExUser"), 0);
  const res = checkTarget("x_user", { target: "exuser", cry: "" }, r, 0, KILL_DEFAULTS);
  assert.ok(!res.ok && res.reason === "soi-meme");
});

test("DEFAULT_PROTECTED contient les bots et la chaîne", () => {
  for (const n of ["nightbot", "streamelements", "streamlabs", "moobot", "sery_bot", "fossabot", "wizebot", "kashiro143"])
    assert.ok(DEFAULT_PROTECTED.includes(n), n);
  assert.equal(KILL_DEFAULTS.windowMin, 10);
});

test("banPrecheck : connexion, scope, ok", () => {
  const a = banPrecheck(null);
  assert.ok(!a.ok && a.reason === "connexion");
  const b = banPrecheck({ userId: "1", scopes: ["channel:manage:redemptions"] });
  assert.ok(!b.ok && b.reason === "scope");
  const c = banPrecheck({ userId: "1", scopes: ["moderator:manage:banned_users"] });
  assert.ok(c.ok && c.id === "1");
});

test("banRequest : chemin, bornes de durée, motif coupé", () => {
  const a = banRequest("9", "7", 0, "r");
  assert.equal(a.path, "moderation/bans?broadcaster_id=9&moderator_id=9");
  const da = JSON.parse(a.body).data;
  assert.equal(da.duration, 1);
  assert.equal(da.user_id, "7");
  assert.equal(da.reason, "r");
  assert.equal(JSON.parse(banRequest("9", "7", 5e9, "r").body).data.duration, 1209600);
  assert.equal(JSON.parse(banRequest("9", "7", 5.6, "r").body).data.duration, 6);
  assert.equal(JSON.parse(banRequest("9", "7", 5, "x".repeat(600)).body).data.reason.length, 500);
});

test("banOutcome", () => {
  assert.equal(banOutcome(200), "ok");
  assert.equal(banOutcome(409), "retry");
  assert.equal(banOutcome(400), "refused");
  assert.equal(banOutcome(429), "refused");
});

test("shotFromChat : liens retirés AVANT le filtre (pas de « lien » lu à voix haute)", () => {
  const clean = (s: string) => s.replace(/https?:\/\/\S+/gi, "lien").replace(/zut/gi, "[DONNÉES CORROMPUES]");
  const s = shotFromChat("@Bob regarde https://x.com zut", clean);
  assert.equal(s.target, "bob");
  assert.equal(s.cry, "regarde [DONNÉES CORROMPUES]");
});

test("banPrecheck : le chat lu doit être la chaîne connectée", () => {
  const sess = { userId: "1", login: "kashiro143", scopes: ["moderator:manage:banned_users"] };
  assert.ok(banPrecheck(sess, "kashiro143").ok);
  assert.ok(banPrecheck(sess, "KASHIRO143").ok);
  const r = banPrecheck({ ...sess, login: "compte_test" }, "kashiro143");
  assert.ok(!r.ok && r.reason === "chaine" && r.text === REFUSAL_TEXT.chaine);
});

test("réglages du tir : une liste protégée vidée reste vide", () => {
  const db = killSettingsToDb("15", "nightbot\n@Copain_Test\n\n");
  assert.deepEqual(db, { windowMin: 15, protected: ["nightbot", "copain_test"], custom: true });
  // Firebase supprime les tableaux vides : « custom » garde le choix.
  const empty = killSettingsToDb("10", "  \n");
  assert.deepEqual(empty, { windowMin: 10, protected: [], custom: true });
  assert.deepEqual(parseKillSettings({ windowMin: 10, custom: true }), { windowMin: 10, protected: [] });
  assert.deepEqual(parseKillSettings(undefined), KILL_DEFAULTS);
  assert.deepEqual(parseKillSettings({ windowMin: 99, protected: ["a", 3] }), { windowMin: 10, protected: ["a"] });
  assert.equal(killSettingsToDb("abc", "").windowMin, 10);
  assert.equal(killSettingsToDb("0", "").windowMin, 1);
});

test("fillKill : textes remplis et durée affichée = durée finale du timeout", () => {
  const a = killAt("k", 0, "feed");
  const shot = { cible: "Moustik42", tireur: "Pixel", cri: "{message}", duree: 10 };
  const f = fillKill(a, { user: "Pixel", message: "x", vars: {}, shot });
  assert.ok(f.type === "kill");
  assert.equal(f.shooter, "Pixel");
  assert.equal(f.target, "Moustik42");
  assert.equal(f.cry, "{message}");
  assert.equal(f.duration, 10);
  const g = fillKill(a, { user: "T", message: "", vars: {} });
  assert.ok(g.type === "kill" && g.duration === 5);
});

test("redemptionChat : une demande Twitch devient le message du tireur", () => {
  const m = redemptionChat({ id: "r1", rewardId: "rw", rewardTitle: "Tir", cost: 100, userId: "42", login: "pixel", user: "Pixel", input: "@Moustik42 adieu", at: 5 });
  assert.equal(m.login, "pixel");
  assert.equal(m.user, "Pixel");
  assert.equal(m.userId, "42");
  assert.equal(m.text, "@Moustik42 adieu");
  assert.equal(m.rewardId, "rw");
  assert.equal(m.broadcaster || m.moderator || m.vip, false);
});

test("RedemptionMatcher : message du chat sans demande en direct → repli après 5 s", () => {
  const m = new RedemptionMatcher(5000);
  // Demande puis chat : rien à rattraper.
  m.redemption("pixel|rw", 0);
  assert.equal(m.chat("pixel|rw", 100, "a"), false);
  // Chat puis demande dans les 5 s : rien à rattraper.
  assert.equal(m.chat("bob|rw", 0, "b"), true);
  m.redemption("bob|rw", 2000);
  assert.deepEqual(m.due(6000), []);
  // Chat sans demande : rattrapé une seule fois, après 5 s.
  m.chat("zoe|rw", 1000, "z");
  assert.deepEqual(m.due(5999), []);
  assert.deepEqual(m.due(6000), ["z"]);
  assert.deepEqual(m.due(9000), []);
  // Une vieille demande ne couvre pas un nouveau message.
  m.redemption("ana|rw", 0);
  assert.equal(m.chat("ana|rw", 60000, "x"), true);
});

test("RedemptionMatcher : une demande en retard après le repli n'est pas rejouée", () => {
  const m = new RedemptionMatcher<string>(5000, 60000);
  m.chat("zoe|rw", 0, "z");
  assert.deepEqual(m.due(5000), ["z"]);
  assert.equal(m.redemption("zoe|rw", 8000), "late");
  assert.equal(m.redemption("zoe|rw", 9000), "new");
  // Joué par le chat quand l'écoute était coupée, puis demande reçue : déjà joué.
  m.played("bob|rw", 10000);
  assert.equal(m.redemption("bob|rw", 12000), "late");
  // Trop vieux : nouvelle demande.
  m.played("ana|rw", 0);
  assert.equal(m.redemption("ana|rw", 70001), "new");
  m.clear();
  m.chat("x|rw", 0, "x");
  m.clear();
  assert.deepEqual(m.due(99999), []);
});

test("claimIn : une demande n'est prise qu'une fois par appareil", () => {
  const store = new Map<string, string>();
  const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } };
  assert.equal(claimIn(s, "r1", 0), true);
  assert.equal(claimIn(s, "r1", 10), false);
  assert.equal(claimIn(s, "r2", 10), true);
  // Les vieilles prises (plus d'une heure) sont effacées.
  claimIn(s, "r3", 3_700_000);
  assert.equal(store.has("kos.tir.claim.r1"), false);
});
