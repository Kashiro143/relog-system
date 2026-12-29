import { test } from "node:test";
import assert from "node:assert/strict";
import { NATURELLES, SECOURS, choisirVoix, lecture, parler, preparerVoix, suivreMorceaux, taire } from "./voix.ts";

const v = (name: string, lang = "fr-FR") => ({ name, lang });
const HENRI = "Microsoft Henri Online (Natural) - French (France)";
const JULIE = v("Microsoft Julie - French (France)");
const PAUL = v("Microsoft Paul - French (France)");
const DAVID = v("Microsoft David - English (United States)", "en-US");
const HOMME = NATURELLES[0];

test("choisirVoix : celle du protocole quand elle est là", () => {
  assert.equal(choisirVoix([DAVID, PAUL, v(HENRI)], HENRI, JULIE.name)?.name, HENRI);
  assert.equal(choisirVoix([PAUL, DAVID], DAVID.name, null), DAVID);
});

test("choisirVoix : absente, ta voix choisie, sinon la naturelle, sinon Paul, sinon une française", () => {
  assert.equal(choisirVoix([DAVID, HOMME, PAUL, JULIE], HENRI, JULIE.name), JULIE);
  assert.equal(choisirVoix([DAVID, PAUL, HOMME], HENRI, null), HOMME);
  assert.equal(SECOURS[0], HOMME.name);
  assert.equal(choisirVoix([DAVID, JULIE, PAUL], HENRI, null), PAUL);
  assert.equal(choisirVoix([DAVID, JULIE], HENRI, "partie"), JULIE);
  assert.equal(choisirVoix([DAVID], HENRI, null), null);
});

test("lecture : la hauteur se joue à la lecture, la vitesse finale reste celle demandée", () => {
  assert.deepEqual(lecture(1, 1), { vitesse: 1, tours: 1 });
  // Voix grave du Tir : 0,8 en vitesse, 0,6 en hauteur.
  const l = lecture(0.8, 0.6);
  assert.equal(l.tours, 0.6);
  assert.ok(Math.abs(l.vitesse * l.tours - 0.8) < 1e-9);
  // Le modèle ne va que de 0,5 à 2.
  assert.equal(lecture(2, 0.5).vitesse, 2);
});

const tic = () => new Promise((r) => setTimeout(r, 0));

test("suivreMorceaux : prépare le suivant pendant qu'il parle, dans l'ordre", async () => {
  const faits: string[] = [];
  await suivreMorceaux(["a", "b", "c"], async (m) => (faits.push(`calcul ${m}`), m), async (m) => (faits.push(`joue ${m}`), await tic(), void faits.push(`fin ${m}`)), () => true);
  assert.deepEqual(faits.filter((f) => f.startsWith("joue")), ["joue a", "joue b", "joue c"]);
  assert.ok(faits.indexOf("calcul b") < faits.indexOf("fin a"));
  assert.ok(faits.indexOf("calcul c") > faits.indexOf("fin a"));
});

test("suivreMorceaux : arrêté, il ne joue plus rien ; une erreur remonte", async () => {
  const joues: string[] = [];
  let vivant = true;
  await suivreMorceaux(["a", "b"], async (m) => m, async (m) => ((vivant = false), void joues.push(m)), () => vivant);
  assert.deepEqual(joues, ["a"]);
  await assert.rejects(suivreMorceaux(["a", "b"], async (m) => { if (m === "b") throw new Error("non"); return m; }, tic as never, () => true), /non/);
});

// Un faux programme : la voix « calcule » puis le son se termine quand on le dit.
const TON = { voice: HOMME.name, rate: 1, pitch: 1, volume: 1 };
function fauxProgramme() {
  const calculs: string[] = [];
  const sons: { fini: () => void; pause: boolean }[] = [];
  const kosVoix = { charger: async () => {}, couper: async (t: string) => [t], dire: async (t: string) => (calculs.push(t), new ArrayBuffer(100)) };
  class Son {
    onended = () => {};
    pause() { sons[sons.indexOf(this.moi)].pause = true; }
    moi = { fini: () => this.onended(), pause: false };
    async play() { sons.push(this.moi); }
  }
  const w = { top: { kosVoix } };
  Object.assign(globalThis, { window: w, Audio: Son });
  return { calculs, sons };
}

test("parler : deux voix de suite attendent leur tour", async () => {
  const { sons } = fauxProgramme();
  const a = parler("a", TON);
  const b = parler("b", TON);
  await tic();
  assert.equal(sons.length, 1);
  assert.equal(sons[0].pause, false);
  sons[0].fini();
  await a;
  await tic();
  assert.equal(sons.length, 2);
  sons[1].fini();
  await b;
});

test("taire : coupe la voix en cours et celles qui attendent", async () => {
  const { sons } = fauxProgramme();
  const deux = [parler("a", TON), parler("b", TON)];
  await tic();
  taire();
  await Promise.all(deux);
  assert.equal(sons.length, 1);
  assert.equal(sons[0].pause, true);
});

test("preparerVoix : le texte annoncé n'est calculé qu'une fois", async () => {
  const { calculs, sons } = fauxProgramme();
  preparerVoix("a", TON);
  await tic();
  assert.deepEqual(calculs, ["a"]);
  const p = parler("a", TON);
  await tic();
  sons[0].fini();
  await p;
  assert.deepEqual(calculs, ["a"]);
});
