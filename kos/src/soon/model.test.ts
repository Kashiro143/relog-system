import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SOON, escapeHtml, importLegacy, isJoinVisible, normalizeSoon, playlist, profilesToDb, type Profile, type ProfileKind } from "./model.ts";

let n = 0;
const prof = (kind: ProfileKind, name: string, text: string, on = false, raid = false): Profile => ({ id: `p${n++}`, name, kind, on, messages: [{ id: `m${n++}`, text, active: true, raid }] });
const gen = (text: string) => prof("general", "Général", text);
const jeu = (name: string, text: string) => prof("jeu", name, text);
const inv = (name: string, text: string) => prof("invite", name, text);
const evt = (name: string, text: string, on: boolean, raid: boolean) => prof("event", name, text, on, raid);

test("playlist : programme complet", () => {
  const cfg = { ...DEFAULT_SOON, profiles: [gen("[IDLE] ok"), jeu("Lost Ark", "[INFO] Arkesia")] };
  const l = playlist(cfg, "Lost Ark", "League of Legends", "Saitho").map((m) => m.text);
  assert.equal(l[0], "[CHARGEMENT] Lost Ark\n[ENSUITE] League of Legends");
  assert.equal(l[1], "[INVITÉ] @Saitho se connecte au système...");
  assert.ok(l.includes("[IDLE] ok"));
  assert.ok(l.includes("[INFO] Arkesia"));
});

test("playlist : jeu, ensuite et invité vides → seulement Général", () => {
  const l = playlist({ ...DEFAULT_SOON, profiles: [gen("[IDLE] ok")] }, "", "", "").map((m) => m.text);
  assert.deepEqual(l, ["[IDLE] ok"]);
});

test("playlist : un seul des deux noms du programme", () => {
  assert.equal(playlist({ ...DEFAULT_SOON, profiles: [] }, "", "Lost Ark", "")[0].text, "[ENSUITE] Lost Ark");
});

test("playlist : le profil du jeu suit le jeu en cours (casse et accents ignorés)", () => {
  const cfg = { ...DEFAULT_SOON, profiles: [jeu("Pokémon", "[P] oui"), jeu("Lost Ark", "[L] non")] };
  const l = playlist(cfg, "pokemon", "", "").map((m) => m.text);
  assert.ok(l.includes("[P] oui"));
  assert.ok(!l.includes("[L] non"));
});

test("playlist : un jeu sans profil a quand même sa ligne", () => {
  assert.equal(playlist({ ...DEFAULT_SOON, profiles: [] }, "Elden Ring", "", "")[0].text, "[CHARGEMENT] Elden Ring");
});

test("playlist : rien du tout → les messages Général par défaut", () => {
  const vide = playlist({ ...DEFAULT_SOON, profiles: [] }, "", "", "");
  assert.ok(vide.length > 0);
  assert.deepEqual(vide, playlist(DEFAULT_SOON, "", "", ""));
});

test("playlist : invité, événement allumé à la main, message éteint", () => {
  const cfg = { ...DEFAULT_SOON, profiles: [inv("Saitho", "[S] lien"), evt("Raid", "[R] raid", true, true), evt("Autre", "[X]", false, false)] };
  const l = playlist(cfg, "", "", "saitho");
  assert.ok(l.some((m) => m.text === "[S] lien"));
  assert.ok(l.some((m) => m.text === "[R] raid" && m.raid));
  assert.ok(!l.some((m) => m.text === "[X]"));
});

test("playlist : un message éteint ne passe pas", () => {
  const p = gen("[A]");
  p.messages.push({ id: "z", text: "[B]", active: false, raid: false });
  assert.deepEqual(playlist({ ...DEFAULT_SOON, profiles: [p] }, "", "", "").map((m) => m.text), ["[A]"]);
});

test("importLegacy : groupes et messages de l'ancien panneau", () => {
  const old = JSON.stringify({
    groups: [{ id: "g1", name: "Jeux", kind: "jeu" }, { id: "g2", name: "Raid", kind: "event" }],
    library: [{ id: "m1", groupId: "g1", text: "[A]", active: true, raid: false }, { id: "m2", groupId: "g2", text: "[B]", active: false, raid: true }],
  });
  const p = importLegacy(old)!;
  assert.equal(p.length, 2);
  assert.equal(p[0].kind, "jeu");
  assert.deepEqual(p[1].messages.map((m) => [m.text, m.active, m.raid]), [["[B]", false, true]]);
  assert.equal(importLegacy("pas du json"), null);
});

test("importLegacy : ancienne sauvegarde sans groupes (messages seuls)", () => {
  const p = importLegacy(JSON.stringify({ messages: [{ text: "[A]", raid: false }] }))!;
  assert.equal(p.length, 1);
  assert.equal(p[0].kind, "general");
  assert.equal(p[0].messages[0].text, "[A]");
});

test("escapeHtml : un pseudo n'est jamais du HTML", () => {
  assert.equal(escapeHtml(`<b>Nox</b> & "co"`), "&lt;b&gt;Nox&lt;/b&gt; &amp; &quot;co&quot;");
});

test("isJoinVisible : ni la chaîne ni les bots", () => {
  assert.equal(isJoinVisible("nox_77", false), true);
  assert.equal(isJoinVisible("kashiro143", true), false);
  for (const b of ["nightbot", "streamelements", "streamlabs", "moobot", "wizebot", "soundalerts", "fossabot"]) assert.equal(isJoinVisible(b, false), false);
});

test("normalizeSoon : valeurs folles ramenées", () => {
  const c = normalizeSoon({ holdSeconds: 999, skin: "x", startAt: "hier", profiles: "non" });
  assert.equal(c.holdSeconds, 30);
  assert.equal(c.skin, "classic");
  assert.equal(c.startAt, null);
  assert.deepEqual(c.profiles, []);
});

test("normalizeSoon : lit les profils et messages rangés par clés, dans l'ordre", () => {
  const c = normalizeSoon({
    liveId: "L1",
    startAt: 5,
    profiles: {
      p01: { name: "Lost Ark", kind: "jeu", on: false, messages: { m01: { text: "[2]", active: true, raid: false }, m00: { text: "[1]", active: true, raid: false } } },
      p00: { name: "Général", kind: "general", on: false, messages: { m00: { text: "[G]", active: true, raid: false } } },
    },
  });
  assert.equal(c.liveId, "L1");
  assert.equal(c.startAt, 5);
  assert.deepEqual(c.profiles.map((p) => p.name), ["Général", "Lost Ark"]);
  assert.deepEqual(c.profiles[1].messages.map((m) => m.text), ["[1]", "[2]"]);
});

test("normalizeSoon : rien du tout → les réglages par défaut", () => {
  assert.deepEqual(normalizeSoon(null), DEFAULT_SOON);
});

test("profilesToDb : clés ordonnées, relues à l'identique par normalizeSoon", () => {
  const profiles = [gen("[G]"), jeu("Lost Ark", "[L]")];
  const db = profilesToDb(profiles)!;
  assert.deepEqual(Object.keys(db), ["p00", "p01"]);
  const back = normalizeSoon({ profiles: db }).profiles;
  assert.deepEqual(back.map((p) => [p.name, p.kind, p.messages.map((m) => m.text)]), [["Général", "general", ["[G]"]], ["Lost Ark", "jeu", ["[L]"]]]);
  assert.equal(profilesToDb([]), null);
});
