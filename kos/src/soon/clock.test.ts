import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SOON, type SoonConfig } from "./model.ts";
import { PLUS_MS, STALE_MS, formatLeft, freshLocal, goPatch, markSeen, plusPatch, screenPhase, syncLocal, viewOf, type LocalLive } from "./clock.ts";

const T = 1_000_000_000_000;
const cfg = (startAt: number | null, liveId = "a"): SoonConfig => ({ ...DEFAULT_SOON, startAt, liveId });
const loc = (c: SoonConfig, now: number, l: LocalLive | null = null) => syncLocal(l, c, now);

test("compte à rebours, puis lancement à zéro", () => {
  const c = cfg(T + 90_000);
  const l = loc(c, T);
  assert.deepEqual(viewOf(c, l, T), { mode: "compte", leftMs: 90_000 });
  assert.deepEqual(viewOf(c, l, T + 90_000), { mode: "lancer" });
});

test("sans heure : en attente ; la touche lance", () => {
  const c = cfg(null);
  const l = loc(c, T);
  assert.deepEqual(viewOf(c, l, T), { mode: "attente" });
  assert.deepEqual(viewOf(c, { ...l, goAt: T }, T), { mode: "lancer" });
});

test("+2 min de la touche s'ajoute au compte", () => {
  const c = cfg(T + 10_000);
  const l = { ...loc(c, T), plusMs: PLUS_MS };
  assert.deepEqual(viewOf(c, l, T), { mode: "compte", leftMs: 130_000 });
});

test("OBS ouvert tard sur un vieux compte : attente, pas de lancement", () => {
  const c = cfg(T - 61_000);
  const l = loc(c, T);
  assert.equal(l.late, true);
  assert.deepEqual(viewOf(c, l, T), { mode: "attente" });
});

test("ouvert juste après zéro (moins d'une minute) : on lance", () => {
  const c = cfg(T - 5_000);
  assert.deepEqual(viewOf(c, loc(c, T), T), { mode: "lancer" });
});

test("un compte réglé plus tard sur le même live n'est plus « en retard »", () => {
  const l1 = loc(cfg(T - 61_000), T);
  const c2 = cfg(T + 60_000);
  const l2 = syncLocal(l1, c2, T + 1000);
  assert.equal(l2.late, false);
  assert.deepEqual(viewOf(c2, l2, T + 1000), { mode: "compte", leftMs: 59_000 });
});

test("rechargé après le lancement : fini, pas de deuxième intro", () => {
  const c = cfg(T);
  const l = { ...loc(c, T), launchedAt: T };
  assert.deepEqual(viewOf(c, syncLocal(l, c, T + 30_000), T + 30_000), { mode: "fini" });
});

test("lancé il y a plus de 6 h : live fini, mémoire remise à zéro", () => {
  const c = cfg(null);
  const l = syncLocal({ ...freshLocal("a"), launchedAt: T, seen: ["nox"] }, c, T + STALE_MS + 1);
  assert.equal(l.launchedAt, null);
  assert.deepEqual(l.seen, []);
});

test("compte à rebours de plus de 6 h : attente", () => {
  const c = cfg(T);
  const l = { ...freshLocal("a"), firstSeenStartAt: T };
  assert.deepEqual(viewOf(c, l, T + STALE_MS + 1), { mode: "attente" });
});

test("nouveau liveId : tout repart de zéro", () => {
  const l = syncLocal({ ...freshLocal("a"), seen: ["nox"], plusMs: PLUS_MS }, cfg(null, "b"), T);
  assert.equal(l.liveId, "b");
  assert.deepEqual(l.seen, []);
  assert.equal(l.plusMs, 0);
});

test("markSeen : une fois par personne", () => {
  const l = freshLocal("a");
  assert.equal(markSeen(l, "nox"), true);
  assert.equal(markSeen(l, "NOX"), false);
});

test("formatLeft", () => {
  assert.equal(formatLeft(252_000), "04:12");
  assert.equal(formatLeft(1), "00:01");
  assert.equal(formatLeft(-5), "00:00");
  assert.equal(formatLeft(3_600_000 + 61_000), "61:01");
});

test("C1 : un nouveau live rallume l'écran fini", () => {
  const l = syncLocal({ ...freshLocal("a"), launchedAt: T }, cfg(null, "b"), T + 1000);
  assert.equal(screenPhase("fini", l), "attente");
  assert.equal(screenPhase("fini", { ...l, launchedAt: T }), "fini");
  assert.equal(screenPhase("lancement", l), "lancement");
});

test("I1 : « Lancer maintenant » après un live déjà parti ouvre un nouveau live", () => {
  const p = goPatch(cfg(T - 1000, "a"), T, () => "b");
  assert.deepEqual(p, { startAt: T, liveId: "b" });
  assert.deepEqual(goPatch(cfg(T + 60_000, "a"), T, () => "b"), { startAt: T, liveId: "a" });
  assert.deepEqual(goPatch(cfg(null, ""), T, () => "b"), { startAt: T, liveId: "b" });
});

test("I1 : « +2 min » après un live déjà parti repart de maintenant, sur un nouveau live", () => {
  assert.deepEqual(plusPatch(cfg(T - 1000, "a"), T, () => "b"), { startAt: T + PLUS_MS, liveId: "b" });
  assert.deepEqual(plusPatch(cfg(T + 60_000, "a"), T, () => "b"), { startAt: T + 60_000 + PLUS_MS, liveId: "a" });
});

test("I2 : un nouveau compte à rebours efface les +2 min et l'appui du Stream Deck", () => {
  const l1 = { ...loc(cfg(T + 10_000), T), plusMs: 2 * PLUS_MS, goAt: null };
  const c2 = cfg(T + 500);
  const l2 = syncLocal(l1, c2, T + 100);
  assert.equal(l2.plusMs, 0);
  assert.deepEqual(viewOf(c2, l2, T + 500), { mode: "lancer" });
});

test("Minor 1 : OBS rouvert longtemps après le zéro (même live, déjà vu) : attente", () => {
  const c = cfg(T);
  const vu = loc(c, T - 10_000);
  const rouvert = syncLocal(vu, c, T + 10 * 60_000, true);
  assert.deepEqual(viewOf(c, rouvert, T + 10 * 60_000), { mode: "attente" });
  const proche = syncLocal(vu, c, T + 5_000, true);
  assert.deepEqual(viewOf(c, proche, T + 5_000), { mode: "lancer" });
});
