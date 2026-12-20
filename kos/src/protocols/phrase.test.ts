import assert from "node:assert/strict";
import test from "node:test";
import { newElement, withMove } from "./elements.ts";
import { cookieTtsProtocol, DEFAULT_VOICE, tirTemplate, ttsCommandProtocol } from "./model.ts";
import { defaultCooldown, elementsWithMoves, kindOf, missing, newAction, phraseName, phraseOf, readAction, readScene, readSceneOf, thenText, usesState, whenText, type PhraseBlock, type PhraseNames } from "./phrase.ts";
import { migrateProtocol, newBlock, normalizeScene, type Block } from "./recipe.ts";

const jump: PhraseBlock = { type: "element-react", element: "e", state: "mv-saute", wait: false };
const names = (over: Partial<PhraseNames> = {}): PhraseNames => ({ scenes: {}, elements: { e: newElement("e", "Cookie") }, sounds: [{ id: "s1", name: "Klaxon" }], ...over });
const danse = { kind: "command", command: "!danse", who: "all" } as const;

test("phrase ou recette détaillée", () => {
  assert.deepEqual(phraseOf([jump]), [jump]);
  assert.equal(phraseOf([]), null);
  assert.equal(phraseOf([jump, jump, jump, jump]), null);
  assert.equal(phraseOf([jump, { type: "wait", ms: 10 }]), null);
  assert.equal(phraseOf([{ ...newBlock("speak"), text: "Bonjour" } as Block]), null);
  assert.equal(phraseOf([{ ...newBlock("speak"), text: " {message} " } as Block])?.length, 1);
});

test("les réglages que la phrase n'affiche pas sont gardés", () => {
  const quiet = { type: "sound", sound: "s1", name: "Klaxon", volume: 0.3, wait: true } as const;
  assert.deepEqual(phraseOf([quiet]), [quiet]);
});

test("lecture par un cookie : reconnue, et plus après un changement", () => {
  const s = readScene("x", "cookie-girly", DEFAULT_VOICE);
  assert.deepEqual(readSceneOf(s), { avatar: "cookie-girly", voice: DEFAULT_VOICE });
  assert.deepEqual(readSceneOf(normalizeScene("x", JSON.parse(JSON.stringify(s)))), { avatar: "cookie-girly", voice: DEFAULT_VOICE });
  assert.deepEqual(readSceneOf(migrateProtocol(cookieTtsProtocol("p")).scene!), { avatar: "cookie-sub", voice: DEFAULT_VOICE });
  assert.equal(readSceneOf({ ...s, loop: true }), null);
  s.timeline.layers[0].width += 50;
  assert.equal(readSceneOf(s), null);
});

test("kindOf distingue une lecture d'une autre scène", () => {
  const scene = (id: string): PhraseBlock => ({ type: "scene", scene: id, wait: true });
  const scenes = { r: readScene("r", "cookie-sub", DEFAULT_VOICE), a: normalizeScene("a", { name: "Club" }) };
  assert.deepEqual([scene("r"), scene("a"), scene("zz")].map((b) => kindOf(b, scenes)), ["read", "scene", "scene"]);
  for (const k of ["move", "read", "sound", "scene", "rain"] as const) {
    assert.equal(kindOf(newAction(k), scenes), k);
    assert.ok(phraseOf([newAction(k)]), k);
  }
});

test("modèles actuels : phrase ou recette détaillée, recette inchangée", () => {
  const shape = (p: Parameters<typeof migrateProtocol>[0]) => phraseOf(migrateProtocol(p).recipe)?.length ?? null;
  assert.deepEqual([cookieTtsProtocol("a"), ttsCommandProtocol("b"), tirTemplate("c", "feed").protocol, tirTemplate("d", "surcharge").protocol].map(shape), [1, 1, null, null]);
});

test("quand…", () => {
  assert.equal(whenText(danse), "Quand on tape !danse");
  assert.equal(whenText({ kind: "event", sub: true, gift: false, raid: true }), "Quand un abonnement ou un raid arrive");
  assert.equal(whenText({ kind: "event", sub: true, gift: true, raid: true }), "Quand un abonnement, un cadeau ou un raid arrive");
  assert.equal(whenText({ kind: "reward", rewardId: "r", label: "Hydrate-toi" }), "Quand on utilise « Hydrate-toi »");
  assert.equal(whenText({ kind: "emote-spam", emote: "", people: 5, seconds: 10 }), "Quand une emote est spammée");
  assert.equal(whenText({ kind: "emote-spam", emote: "kashirLove", people: 5, seconds: 10 }), "Quand kashirLove est spammée");
  assert.equal(whenText({ kind: "users", users: ["ximieart"] }), "Quand ximieart parle");
  assert.equal(whenText({ kind: "users", users: ["a", "b"] }), "Quand a ou b parle");
  assert.equal(whenText({ kind: "command", command: "", who: "all" }), "Quand… (à choisir)");
});

test("alors…", () => {
  const n = names();
  assert.equal(thenText([jump, newAction("rain")], n), "Cookie : saute + pluie d'emotes");
  assert.equal(thenText([{ ...jump, element: "zz" }], n), "élément supprimé");
  assert.equal(thenText([{ ...jump, state: "s9" }], n), "Cookie : mouvement supprimé");
  assert.equal(thenText([{ type: "sound", sound: "s1", name: "Vieux nom", volume: 1, wait: false }], n), "son « Klaxon »");
  assert.equal(thenText([{ type: "sound", sound: "s2", name: "Cloche", volume: 1, wait: false }], n), "son « Cloche » introuvable");
  assert.equal(thenText([{ type: "scene", scene: "zz", wait: true }], n), "scène supprimée");
  assert.equal(thenText([newAction("read")], n), "le message est lu");
  const scenes = { r: readScene("r", "cookie-sub", DEFAULT_VOICE), a: normalizeScene("a", { name: "Club" }) };
  assert.equal(thenText([{ type: "scene", scene: "r", wait: true }, { type: "scene", scene: "a", wait: true }], names({ scenes })), "le message est lu + scène « Club »");
});

test("ce qui manque", () => {
  const n = names();
  const at = (t: Parameters<typeof missing>[0], b: PhraseBlock[]) => missing(t, b, n)?.at ?? null;
  assert.equal(at(danse, [jump]), null, "mouvement de base pas encore ajouté : valable");
  assert.equal(at({ ...danse, command: "!" }, [jump]), "when");
  assert.equal(at({ ...danse, command: " " }, [jump]), "when");
  assert.equal(at({ kind: "reward", rewardId: "", label: "x" }, [jump]), "when");
  assert.equal(at({ kind: "event", sub: false, gift: false, raid: false }, [jump]), "when");
  assert.equal(at({ kind: "users", users: [] }, [jump]), "when");
  assert.equal(at({ kind: "emote-spam", emote: "", people: 5, seconds: 10 }, [jump]), null);
  assert.equal(at(danse, []), 0);
  assert.equal(at(danse, [jump, newAction("move")]), 1);
  assert.equal(at(danse, [{ ...jump, state: "" }]), 0);
  assert.equal(at(danse, [{ ...jump, state: "s9" }]), 0);
  assert.equal(at(danse, [newAction("sound")]), 0);
  assert.equal(at(danse, [newAction("scene")]), 0);
  assert.equal(at(danse, [newAction("read"), newAction("rain")]), null);
});

test("un mouvement de base ne manque pas quand l'élément est plein, withMove le dira", () => {
  const e = withMove(newElement("e", "Cookie"), "saute")!;
  assert.equal(missing(danse, [jump], names({ elements: { e } })), null);
});

test("nom proposé et délai de départ", () => {
  assert.equal(phraseName(danse, [jump], names()), "!danse → Cookie : saute");
  assert.equal(phraseName({ kind: "reward", rewardId: "r", label: "Une récompense au nom vraiment très long" }, [jump], names()).length, 40);
  assert.deepEqual((["command", "emote-spam", "reward", "event", "users"] as const).map(defaultCooldown), [5, 60, 0, 0, 0]);
});

test("elementsWithMoves : ajoute ce qui manque, une fois, ou dit quel élément est plein", () => {
  const e = newElement("e", "Cookie");
  const r = elementsWithMoves([jump, { ...jump, state: "mv-danse" }, jump, { type: "wait", ms: 5 }], { e });
  assert.ok("changed" in r);
  assert.deepEqual(r.changed.map((x) => x.states.map((s) => s.id)), [["repos", "mv-saute", "mv-danse"]]);
  assert.deepEqual(elementsWithMoves([jump], { e: r.changed[0] }), { changed: [] });
  assert.deepEqual(elementsWithMoves([jump], {}), { changed: [] });
  const full = { ...e, states: Array.from({ length: 10 }, (_, i) => ({ ...e.states[0], id: `s${i}` })) };
  assert.deepEqual(elementsWithMoves([jump], { e: full }), { full: "Cookie" });
});

test("usesState compte aussi les blocs imbriqués", () => {
  const nested: Block = { type: "repeat", times: "2", blocks: [{ type: "if", match: "all", conds: [], then: [], else: [jump] }] };
  assert.equal(usesState([nested], "e", "mv-saute"), true);
  assert.equal(usesState([nested], "e", "mv-danse"), false);
});

test("readAction : voix seule, cookie, et jamais la scène d'un autre protocole", () => {
  const scenes = { r: readScene("r", "cookie-sub", DEFAULT_VOICE) };
  const scene: PhraseBlock = { type: "scene", scene: "r", wait: true };
  const speak = newAction("read");
  assert.deepEqual(readAction(scene, "", "V", { scenes, newId: "n", shared: false }), { block: { ...speak, voice: "V" } });
  const kept = readAction(scene, "cookie-girly", "V", { scenes, newId: "n", shared: false });
  assert.deepEqual([kept.block, kept.scene && readSceneOf(kept.scene)], [scene, { avatar: "cookie-girly", voice: "V" }]);
  assert.deepEqual(readAction(scene, "cookie-girly", "V", { scenes, newId: "n", shared: true }).block, { ...scene, scene: "n" });
  assert.deepEqual(readAction(speak, "cookie-sub", "V", { scenes, newId: "n", shared: false }).block, { ...scene, scene: "n" });
  const soft = { ...speak, rate: 0.7, caption: false } as PhraseBlock;
  assert.deepEqual(readAction(soft, "", "V", { scenes, newId: "n", shared: false }), { block: { ...soft, voice: "V" } });
});

test("phrase enregistrée : un mouvement de base retiré de l'élément est signalé", () => {
  const n = names();
  assert.equal(missing(danse, [jump], n, true)?.at, 0);
  assert.match(missing(danse, [jump], n, true)!.text, /Saute.*Cookie/);
  assert.equal(missing(danse, [jump], names({ elements: { e: withMove(n.elements.e, "saute")! } }), true), null);
});

test("readAction garde « attendre la fin »", () => {
  const scenes = { r: readScene("r", "cookie-sub", DEFAULT_VOICE) };
  const r = readAction({ type: "scene", scene: "r", wait: false }, "cookie-sub", "V", { scenes, newId: "n", shared: false });
  assert.deepEqual(r.block, { type: "scene", scene: "r", wait: false });
});
