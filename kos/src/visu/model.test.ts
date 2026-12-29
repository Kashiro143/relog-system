import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REGLAGES_DEPART,
  ajouter,
  apresFin,
  attenteSonde,
  deplacer,
  etatValide,
  finDans,
  genreDe,
  nomDe,
  placer,
  position,
  retirer,
  voisine,
  type EtatVisu,
  type Ligne,
  type Liste,
} from "./model.ts";

const L = (nom: string): Ligne => ({ chemin: `C:\\v\\${nom}`, nom, genre: genreDe(nom)! });
const etat = (patch: Partial<EtatVisu>): EtatVisu => ({
  id: "0123456789abcdef",
  genre: "video",
  state: "playing",
  position: 0,
  updatedAt: 0,
  ...REGLAGES_DEPART,
  ...patch,
});

test("genre par extension", () => {
  assert.equal(genreDe("C:\\v\\Annonce.MP4"), "video");
  assert.equal(genreDe("a.webm"), "video");
  assert.equal(genreDe("a.webp"), "image");
  assert.equal(genreDe("a.JPEG"), "image");
  assert.equal(genreDe("a.mov"), null);
  assert.equal(genreDe("sans-extension"), null);
});

test("nom sans dossier", () => {
  assert.equal(nomDe("C:\\Vidéos\\Annonce.mp4"), "Annonce.mp4");
  assert.equal(nomDe("/home/k/a.png"), "a.png");
});

test("ajouter ignore doublons et formats", () => {
  const l = ajouter({ lignes: [], enchainer: false }, ["a.mp4", "a.mp4", "b.exe", "c.png"]);
  assert.deepEqual(l.lignes.map((x) => x.nom), ["a.mp4", "c.png"]);
  assert.deepEqual(l.lignes.map((x) => x.genre), ["video", "image"]);
  const encore = ajouter(l, ["a.mp4", "d.gif"]);
  assert.deepEqual(encore.lignes.map((x) => x.nom), ["a.mp4", "c.png", "d.gif"]);
});

test("retirer et déplacer", () => {
  const l: Liste = { enchainer: false, lignes: [L("a.mp4"), L("b.mp4"), L("c.png")] };
  assert.deepEqual(retirer(l, 1).lignes.map((x) => x.nom), ["a.mp4", "c.png"]);
  assert.deepEqual(deplacer(l, 0, 2).lignes.map((x) => x.nom), ["b.mp4", "c.png", "a.mp4"]);
  assert.deepEqual(deplacer(l, 2, 0).lignes.map((x) => x.nom), ["c.png", "a.mp4", "b.mp4"]);
  assert.deepEqual(l.lignes.map((x) => x.nom), ["a.mp4", "b.mp4", "c.png"]);
});

test("voisine saute les absents et s'arrête au bout", () => {
  const l: Liste = { enchainer: true, lignes: [L("a.mp4"), { ...L("b.mp4"), absent: true }, L("c.png")] };
  assert.equal(voisine(l, 0, 1), 2);
  assert.equal(voisine(l, 2, 1), null);
  assert.equal(voisine(l, 0, -1), null);
  assert.equal(voisine(l, 2, -1), 0);
});

test("position comme la watch-party", () => {
  assert.equal(position(etat({ position: 10, updatedAt: 1000 }), 6000), 15);
  assert.equal(position(etat({ state: "paused", position: 10, updatedAt: 1000 }), 6000), 10);
});

test("fin prévue", () => {
  const e = etat({ state: "playing", position: 10, updatedAt: 1000 });
  assert.equal(finDans(e, 30, 6000), 15000);
  assert.equal(finDans({ ...e, state: "paused" }, 30, 6000), null);
  assert.equal(finDans({ ...e, genre: "image" }, 30, 6000), null);
  assert.equal(finDans(e, NaN, 6000), null);
  assert.equal(finDans(e, 0, 6000), null);
  assert.equal(finDans(e, 30, 99_000), 0);
});

test("placer : centre M en 1080p, cadre A", () => {
  assert.deepEqual(placer({ cell: 4, width: 960, cadre: "fenetre" }, 16 / 9, 1920, 1080), { left: 480, top: 279, w: 960, h: 540 });
});

test("placer : cadre B n'a pas de place pour l'onglet", () => {
  assert.deepEqual(placer({ cell: 4, width: 960, cadre: "coins" }, 16 / 9, 1920, 1080), { left: 480, top: 270, w: 960, h: 540 });
});

test("placer : coin haut gauche avec marge", () => {
  assert.deepEqual(placer({ cell: 0, width: 640, cadre: "coins" }, 16 / 9, 1920, 1080), { left: 40, top: 40, w: 640, h: 360 });
});

test("placer : plein écran sans marge, image carrée centrée", () => {
  assert.deepEqual(placer({ cell: 0, width: 1920, cadre: "coins" }, 1, 1920, 1080), { left: 420, top: 0, w: 1080, h: 1080 });
});

test("placer : suit la hauteur de l'écran", () => {
  assert.deepEqual(placer({ cell: 4, width: 960, cadre: "coins" }, 16 / 9, 960, 540), { left: 240, top: 135, w: 480, h: 270 });
});

test("état valide", () => {
  assert.ok(etatValide(etat({})));
  assert.ok(etatValide(etat({ genre: "image", state: "paused", cadre: "coins", cell: 8, width: 1920, volume: 0 })));
  assert.ok(!etatValide(null));
  assert.ok(!etatValide({ ...etat({}), id: "../x" }));
  assert.ok(!etatValide({ ...etat({}), id: "0123456789ABCDEF" }));
  assert.ok(!etatValide({ ...etat({}), width: 700 }));
  assert.ok(!etatValide({ ...etat({}), cell: 9 }));
  assert.ok(!etatValide({ ...etat({}), cadre: "rond" }));
  assert.ok(!etatValide({ ...etat({}), volume: 101 }));
  assert.ok(!etatValide({ ...etat({}), position: -1 }));
  assert.ok(!etatValide({ ...etat({}), genre: "son" }));
});

test("après la fin d'une vidéo", () => {
  const l: Liste = { enchainer: true, lignes: [L("a.mp4"), { ...L("b.mp4"), absent: true }, L("c.png")] };
  assert.equal(apresFin({ ...l, enchainer: false }, 0), null);
  assert.equal(apresFin(l, 2), null);
  assert.equal(apresFin(l, null), null);
  assert.equal(apresFin(l, 0), 2);
});

test("durée illisible : on réessaie, puis on abandonne", () => {
  assert.equal(attenteSonde(1), 2000);
  assert.equal(attenteSonde(2), 4000);
  assert.equal(attenteSonde(5), 10000);
  assert.equal(attenteSonde(6), null);
});
