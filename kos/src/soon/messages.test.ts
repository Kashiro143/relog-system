import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SOON } from "./model.ts";
import { playlist } from "./model.ts";
import { IDEES, MOTS, PROFILS_PRETS, assembler, decouper, deplacer, heureDe, profilPret, remplir } from "./messages.ts";

test("découper : une étiquette par ligne, reconnue même tapée à la main", () => {
  assert.deepEqual(decouper("[INFO] Power Core: STABLE\n[ready] go\nsans étiquette"), [
    { tag: "INFO", texte: "Power Core: STABLE" },
    { tag: "READY", texte: "go" },
    { tag: "", texte: "sans étiquette" },
  ]);
  assert.deepEqual(decouper(""), [{ tag: "", texte: "" }]);
});

test("découper : une étiquette inconnue reste dans le texte", () => {
  assert.deepEqual(decouper("[Saitho_Archives] ok"), [{ tag: "", texte: "[Saitho_Archives] ok" }]);
});

test("assembler : l'inverse de découper", () => {
  const t = "[SYSTEM] Initializing...\n[INFO] Core: STABLE\nfin";
  assert.equal(assembler(decouper(t)), t);
  assert.equal(assembler([{ tag: "LOG", texte: "" }]), "[LOG] ");
});

const vars = { jeu: "Lost Ark", ensuite: "Valorant", invite: "Saitho", heure: "21:00" };

test("mots magiques : remplacés, accents et casse ignorés", () => {
  assert.equal(remplir("[INFO] Aujourd'hui : {jeu}, puis {Ensuite}. Avec {invité} à {heure}", vars), "[INFO] Aujourd'hui : Lost Ark, puis Valorant. Avec Saitho à 21:00");
  assert.equal(remplir("{invite}", vars), "Saitho");
});

test("mots magiques : une ligne dont le mot est vide disparaît", () => {
  assert.equal(remplir("[INFO] {jeu}\n[INVITÉ] Avec {invité}", { ...vars, invite: "" }), "[INFO] Lost Ark");
  assert.equal(remplir("[INVITÉ] Avec {invité}", { ...vars, invite: "" }), "");
});

test("mots magiques : un mot inconnu reste tel quel", () => {
  assert.equal(remplir("{truc} ok", vars), "{truc} ok");
});

test("playlist : les mots magiques sont remplis, les messages vides sautent", () => {
  const profiles = [{ id: "g", name: "Général", kind: "general" as const, on: false, messages: [
    { id: "a", text: "[INFO] Aujourd'hui : {jeu}", active: true, raid: false },
    { id: "b", text: "[INVITÉ] {invité} est là", active: true, raid: false },
  ] }];
  const l = playlist({ ...DEFAULT_SOON, profiles }, "Lost Ark", "", "", "20:30").map((m) => m.text);
  assert.ok(l.includes("[INFO] Aujourd'hui : Lost Ark"));
  assert.ok(!l.some((t) => t.includes("{") || t.includes("est là")));
});

test("heure : l'heure du live si elle est réglée, sinon rien", () => {
  assert.equal(heureDe(new Date(2026, 11, 30, 21, 5).getTime()), "21:05");
  assert.equal(heureDe(null), "");
});

test("déplacer : un message change de place", () => {
  assert.deepEqual(deplacer(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  assert.deepEqual(deplacer(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assert.deepEqual(deplacer(["a", "b"], 0, 9), ["a", "b"]);
});

test("mots magiques proposés : jeu, ensuite, invité, heure", () => {
  assert.deepEqual(MOTS, ["{jeu}", "{ensuite}", "{invité}", "{heure}"]);
});

test("idées : toutes avec une étiquette connue", () => {
  assert.ok(IDEES.length >= 6);
  for (const i of IDEES) for (const l of decouper(i.texte)) assert.notEqual(l.tag, "", i.nom);
});

test("profils prêts : RP (Garry's Mod), League of Legends et Arknights, bien remplis", () => {
  assert.deepEqual(PROFILS_PRETS.map((p) => p.name), ["Garry's Mod", "League of Legends", "Arknights"]);
  assert.equal(PROFILS_PRETS[0].label, "RP (Garry's Mod)");
  let i = 0;
  for (const modele of PROFILS_PRETS) {
    const p = profilPret(modele, () => `id${i++}`);
    assert.ok(p.messages.length >= 5, p.name);
    assert.ok(p.messages.every((m) => m.active && m.text.length <= 500));
    assert.equal(new Set(p.messages.map((m) => m.id)).size, p.messages.length);
  }
  assert.equal(PROFILS_PRETS[0].kind, "jeu");
  assert.equal(PROFILS_PRETS[1].kind, "jeu");
  assert.equal(PROFILS_PRETS[2].kind, "jeu");
});
