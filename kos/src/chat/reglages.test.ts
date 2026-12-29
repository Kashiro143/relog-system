import test from "node:test";
import assert from "node:assert/strict";
import { DEFAUT, cite, couleurLisible, luminance, normaliser, raccourciDe, raccourciEnClair } from "./reglages.ts";

test("réglages de départ, et valeurs abîmées", () => {
  assert.deepEqual({ ...DEFAUT, bots: [] }, { on: false, raccourci: "Ctrl+Alt+Numpad1", taille: "moyenne", effacer: 30, son: "tous", volume: 50, bots: [] });
  for (const b of ["nightbot", "streamelements", "streamlabs", "moobot", "fossabot", "wizebot"]) assert.ok(DEFAUT.bots.includes(b));
  assert.deepEqual(normaliser({ taille: "énorme", volume: 900, effacer: 12, bots: ["@NightBot ", 3] }), { ...DEFAUT, volume: 100, bots: ["nightbot"] });
  assert.deepEqual(normaliser(null), DEFAUT);
  assert.deepEqual(normaliser({ bots: [] }).bots, [], "une liste vidée reste vide");
});

test("mentions : mot entier, majuscules ignorées", () => {
  const noms = ["kashiro143", "Kashiro"];
  for (const t of ["@Kashiro143 salut", "allez KASHIRO !", "kashiro, tu joues ?"]) assert.ok(cite(t, noms), t);
  for (const t of ["kashirosama", "xkashiro143", "rien"]) assert.ok(!cite(t, noms), t);
  assert.ok(cite("salut a+b", ["a+b"]) && !cite("salut", [""]));
});

test("un pseudo sombre est éclairci", () => {
  for (const c of ["#0000FF", "#000000", "#8A2BE2", "#FF0000"]) assert.ok(luminance(couleurLisible(c, "bob")) >= 0.3, c);
  assert.equal(couleurLisible("#ffd166", "bob").toLowerCase(), "#ffd166");
  assert.equal(couleurLisible(undefined, "bob"), couleurLisible(undefined, "bob"));
  assert.match(couleurLisible("url(x)", "bob"), /^#[0-9a-f]{6}$/i);
});

test("raccourci : pas de touche seule, pas de Ctrl+Alt+lettre ou chiffre (AltGr écrit @ et #)", () => {
  const e = (code: string, ctrlKey = false, altKey = false, shiftKey = false) => ({ code, ctrlKey, altKey, shiftKey, metaKey: false });
  assert.equal(raccourciDe(e("Numpad1", true, true)), "Ctrl+Alt+Numpad1");
  assert.equal(raccourciDe(e("F9", true)), "Ctrl+F9");
  assert.equal(raccourciDe(e("F9", true, false, true)), "Ctrl+Shift+F9");
  for (const x of [e("KeyA"), e("Numpad1"), e("Digit0", true, true), e("KeyE", true, true), e("ControlLeft", true), e("Numpad1", true, false, true), e("NumpadDecimal", true, false, true)]) assert.equal(raccourciDe(x), null);
  assert.equal(raccourciEnClair("Ctrl+Alt+Numpad1"), "Ctrl + Alt + 1 (pavé numérique)");
});
