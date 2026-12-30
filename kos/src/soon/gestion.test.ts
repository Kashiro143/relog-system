import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SOON, type Profile } from "./model.ts";
import { choixJeux, etatProfil, heureVers, minutesPatch, nouveauProfil, avecGeneral } from "./gestion.ts";

const p = (kind: Profile["kind"], name: string, on = false): Profile => ({ id: name, name, kind, on, messages: [] });
const ids = () => {
  let i = 0;
  return () => `x${i++}`;
};

test("état : Général est toujours allumé", () => {
  assert.deepEqual(etatProfil(p("general", "Général"), "", ""), { lit: true, why: "toujours allumé" });
});

test("état : un jeu s'allume quand c'est le jeu en cours (accents ignorés)", () => {
  assert.deepEqual(etatProfil(p("jeu", "Pokémon"), "pokemon", ""), { lit: true, why: "allumé : c'est le jeu en cours" });
  assert.deepEqual(etatProfil(p("jeu", "Pokémon"), "Lost Ark", ""), { lit: false, why: "s'allume quand tu joues à Pokémon" });
});

test("état : un invité s'allume quand il est l'invité", () => {
  assert.equal(etatProfil(p("invite", "Saitho"), "", "saitho").lit, true);
  assert.deepEqual(etatProfil(p("invite", "Saitho"), "", ""), { lit: false, why: "s'allume quand Saitho est invité" });
});

test("état : un moment suit son interrupteur", () => {
  assert.deepEqual(etatProfil(p("event", "Raid", true), "", ""), { lit: true, why: "allumé à la main" });
  assert.deepEqual(etatProfil(p("event", "Raid", false), "", ""), { lit: false, why: "éteint" });
});

test("nouveau profil : jamais vide, les exemples reprennent son nom", () => {
  const j = nouveauProfil("jeu", "  Lost Ark ", ids())!;
  assert.equal(j.kind, "jeu");
  assert.equal(j.name, "Lost Ark");
  assert.ok(j.messages.length >= 2);
  assert.ok(j.messages.some((m) => m.text.includes("Lost Ark")));
  assert.ok(j.messages.every((m) => m.active && !m.raid));
  const i = nouveauProfil("invite", "Saitho", ids())!;
  assert.ok(i.messages.some((m) => m.text.includes("Saitho")));
  const e = nouveauProfil("event", "Raid", ids())!;
  assert.equal(e.on, false);
  assert.ok(e.messages.length >= 2);
});

test("nouveau profil : un nom vide est refusé", () => {
  assert.equal(nouveauProfil("jeu", "   ", ids()), null);
});

test("Général : remis en tête s'il manque, gardé une seule fois", () => {
  const sans = avecGeneral([p("jeu", "Lost Ark")]);
  assert.equal(sans[0].kind, "general");
  assert.equal(sans.length, 2);
  const deux = avecGeneral([p("jeu", "A"), p("general", "G1"), p("general", "G2")]);
  assert.deepEqual(deux.map((x) => x.name), ["G1", "A", "G2"]);
  assert.equal(avecGeneral(DEFAULT_SOON.profiles).length, 1);
});

test("choix des jeux : en cours, ensuite, puis connus, sans doublon", () => {
  assert.deepEqual(choixJeux("Lost Ark", "Valorant", ["lost ark", "Elden Ring", "", "Valorant"]), ["Lost Ark", "Valorant", "Elden Ring"]);
});

test("minutes : nouveau live qui part dans N minutes (bornées)", () => {
  assert.deepEqual(minutesPatch(10, 1000, () => "L"), { startAt: 1000 + 600_000, liveId: "L" });
  assert.equal(minutesPatch(0, 0, () => "L").startAt, 60_000);
  assert.equal(minutesPatch(999, 0, () => "L").startAt, 180 * 60_000);
});

test("heure précise : aujourd'hui, ou demain si l'heure est passée", () => {
  const now = new Date(2026, 11, 30, 20, 0, 0).getTime();
  assert.equal(heureVers("21:30", now), new Date(2026, 11, 30, 21, 30).getTime());
  assert.equal(heureVers("19:00", now), new Date(2026, 11, 31, 19, 0).getTime());
  assert.equal(heureVers("", now), null);
});
