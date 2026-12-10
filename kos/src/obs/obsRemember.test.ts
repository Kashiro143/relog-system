import { test } from "node:test";
import assert from "node:assert/strict";
import { forgetObsLogin, loadObsLogin, saveObsLogin } from "./obsRemember.ts";

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

test("rien de gardé : null", () => {
  assert.equal(loadObsLogin(mem()), null);
});

test("gardé puis relu : port et mot de passe", () => {
  const s = mem();
  saveObsLogin(s, 4455, "secret");
  assert.deepEqual(loadObsLogin(s), { port: 4455, password: "secret" });
});

test("oublié : plus rien", () => {
  const s = mem();
  saveObsLogin(s, 4455, "secret");
  forgetObsLogin(s);
  assert.equal(loadObsLogin(s), null);
  assert.equal(s.m.size, 0);
});

test("valeur abîmée ou port invalide : null", () => {
  const s = mem();
  s.setItem("kos.obs.login", "{pas du json");
  assert.equal(loadObsLogin(s), null);
  s.setItem("kos.obs.login", JSON.stringify({ port: 99999, password: "x" }));
  assert.equal(loadObsLogin(s), null);
});

test("stockage refusé (navigateur privé) : pas d'erreur", () => {
  const broken = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); }, removeItem: () => { throw new Error("no"); } };
  assert.equal(loadObsLogin(broken), null);
  saveObsLogin(broken, 4455, "x");
  forgetObsLogin(broken);
});
