import { test } from "node:test";
import assert from "node:assert/strict";
import { deballer, emballer, type Son } from "./soundsTransfer.ts";

const son = (id: string, o: Partial<Son> = {}): Son => {
  const blob = o.blob ?? new Blob([`contenu de ${id}`], { type: "audio/ogg" });
  return { id, name: `Son ${id}`, type: "audio/ogg", size: blob.size, ...o, blob };
};

test("sons : aller-retour, mêmes identifiants et même contenu", async () => {
  const { sons, refuses } = await deballer(await emballer([son("s1"), son("s2", { name: "Été « ok »" })]));
  assert.deepEqual(refuses, []);
  assert.deepEqual(sons.map((s) => [s.id, s.name, s.type]), [["s1", "Son s1", "audio/ogg"], ["s2", "Été « ok »", "audio/ogg"]]);
  assert.equal(await sons[1].blob.text(), "contenu de s2");
  assert.equal(sons[1].blob.type, "audio/ogg");
});

test("sons : un fichier qui n'en est pas un est refusé clairement", async () => {
  for (const b of [new Blob(["n'importe quoi"]), new Blob([]), new Blob(["KOS-SONS1\npas du json\n"])]) await assert.rejects(deballer(b), /n'est pas un fichier de sons K-OS/);
});

test("sons : une entrée qui n'est pas un son, trop lourde ou coupée est refusée, le reste passe", async () => {
  const pasUnSon = son("s1", { type: "text/html", name: "page.html" });
  const lourd = son("s2", { name: "Lourd", blob: new Blob([new Uint8Array(20 * 1024 * 1024 + 1)]) });
  const r = await deballer(await emballer([pasUnSon, lourd, son("s3")]));
  assert.deepEqual(r.sons.map((s) => s.id), ["s3"]);
  assert.equal(r.refuses.length, 2);
  assert.match(r.refuses[1], /Lourd/);

  const entier = await emballer([son("s1"), son("s2")]);
  const coupe = await deballer(entier.slice(0, entier.size - 3));
  assert.deepEqual(coupe.sons.map((s) => s.id), ["s1"]);
  assert.equal(coupe.refuses.length, 1);
});
