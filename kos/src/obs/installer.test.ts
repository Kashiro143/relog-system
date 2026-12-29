import { test } from "node:test";
import assert from "node:assert/strict";
import { aFaire, moduleDansObs, partOfUrl, STARTING_SCENE, type ObsState, estAttente } from "./installer.ts";

test("overlay de plan ignoré", () => {
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?u=abc&plan=fond", "abc"), null);
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?plan=devant&u=abc", "abc"), null);
});

test("overlay normal reconnu", () => {
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?u=abc", "abc"), "relog");
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?u=abc&module=0", "abc"), "relog");
  assert.equal(partOfUrl("https://x/relog-system/module.html?u=abc", "abc"), "module");
  assert.equal(partOfUrl("https://x/relog-system/overlay.html?u=autre", "abc"), null);
});

const url = "https://x/overlay.html?u=abc&module=0";
const etat = (noms: string[], avec: string[] = [], u = url): ObsState => ({
  canvas: { w: 1920, h: 1080 },
  scenes: noms.map((name) => ({ name, kind: "main", items: avec.includes(name) ? { relog: { sourceName: "o", sceneItemId: 1 } } : {} })),
  inputs: { relog: avec.length ? [{ name: "o", url: u }] : [], module: [] },
});
const non = { watch: false, starting: false };

test("rien à faire quand tout est en place", () => {
  assert.deepEqual(aFaire(etat(["Jeu"], ["Jeu"]), { Jeu: { relog: true, module: false } }, non), []);
  assert.deepEqual(aFaire(etat(["Jeu", STARTING_SCENE], ["Jeu"]), { Jeu: { relog: true, module: false } }, { ...non, starting: true }), []);
});

test("annonce ajouts, retraits, scènes et corrections", () => {
  const plan = { A: { relog: true, module: true }, B: { relog: false, module: false } };
  assert.deepEqual(aFaire(etat(["A", "B"], ["B"], "https://x/overlay.html?u=abc"), plan, { watch: true, starting: true }), ["2 ajouts", "1 retrait", "2 scènes à créer", "1 source à corriger"]);
});

test("estAttente : en ligne, en fichier local, adresse encodée ; rien d'autre", () => {
  assert.ok(estAttente({ url: "https://x.io/k/starting-soon/display.html" }));
  assert.ok(estAttente({ url: "file:///E:/Dev/Twitch/starting-soon/display.html%3Fv=2" }));
  assert.ok(estAttente({ is_local_file: true, local_file: "E:\\Dev\\Twitch\\starting-soon\\display.html", url: "" }));
  assert.ok(!estAttente({ url: "https://x.io/k/starting-soon/controller.html" }));
  assert.ok(!estAttente({ url: "https://x.io/display.html" }));
  assert.ok(!estAttente(undefined));
});

test("la source des équipes est-elle dans OBS ?", async () => {
  const obs = (urls: string[], connected = true) => ({ connected, request: async (t: string, x?: { inputName: string }) => (t === "GetInputList" ? { inputs: urls.map((_, i) => ({ inputName: String(i) })) } : { inputSettings: { url: urls[Number(x!.inputName)] } }) }) as never;
  assert.equal(await moduleDansObs(obs([url]), "abc"), false);
  assert.equal(await moduleDansObs(obs([url, "https://x/module.html?u=abc"]), "abc"), true);
  assert.equal(await moduleDansObs(obs(["https://x/overlay.html?u=abc"]), "abc"), true);
  assert.equal(await moduleDansObs(obs(["https://x/module.html?u=autre"]), "abc"), false);
  assert.equal(await moduleDansObs(obs([], false), "abc"), null);
});
