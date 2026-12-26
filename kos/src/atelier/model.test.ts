import { test } from "node:test";
import assert from "node:assert/strict";
import { CODE_TTL } from "../viewers/code.ts";
import { IDEAS, LOOKS, acceptPatch, adOf, bitsInPlace, checkAd, cleanAd, isIdea, newCid, normalizePending, normalizePool, normalizeStatus, petitOf, pickCreation, planPurchase, refusePatch, viewerStep, type Pending, type Status, type ViewerAd } from "./model.ts";
import type { Petit } from "./petit.ts";

const AD: ViewerAd = { look: "gold", title: "Mon titre", text: "Ma blague", cta: "Clique", bits: [] };
const draft = (code: string, at: number) => ({ code, at, ad: AD });
const base: Parameters<typeof planPurchase>[1] = { on: true, drafts: { u1: draft("K7RF", 100) }, pending: {}, banned: {}, bannedLogins: {} };
const buy = { input: "voilà K7RF", login: "bob", at: 200 };
const P = { uid: "u1", cid: "cabcdefghij", user: "Bob", login: "bob", rewardId: "R", at: 200, ad: AD };

test("cleanAd : espaces, caractères invisibles, écriture inversée et accents empilés", () => {
  assert.equal(cleanAd({ ...AD, title: "  a \n b\u200b\u202ec " }).title, "a bc");
  assert.equal(cleanAd({ ...AD, title: "e" + "\u0301".repeat(9) }).title.length <= 3, true);
  assert.equal(cleanAd({ ...AD, title: "x".repeat(60) }).title.length, 40);
  assert.equal(cleanAd({ ...AD, title: "x".repeat(39) + "😀" }).title, "x".repeat(39)); // jamais un demi-emoji
  assert.equal(cleanAd({ ...AD, look: "pirate" }).look, "gold");
  assert.deepEqual(cleanAd({ ...AD, bits: ["a", "", "b", "c", "d", "e", "f", "g"] }).bits, ["a", "b", "c", "d", "e", "f"]);
  assert.equal(cleanAd({ ...AD, title: "<b>{moi}" }).title, "<b>{moi}");
});
test("checkAd : champs vides, mots, liens, adresses, téléphones et pseudos", () => {
  assert.equal(checkAd(cleanAd(AD)), null);
  for (const bad of ["", "nazi", "va sur truc.com", "https://x.fr", "www.truc", "a@b.fr", "suis @bob", "06 12 34 56 78", "+33612345678"]) assert.ok(checkAd(cleanAd({ ...AD, title: bad })), bad);
  for (const ok of ["1 000 000 € en RAM", "48 212 fichiers", "Très bien. Merci.", "À 3 h 20"]) assert.equal(checkAd(cleanAd({ ...AD, title: ok })), null, ok);
  assert.ok(checkAd(cleanAd({ ...AD, bits: ["nazi"] })));
});
test("planPurchase : prend le brouillon, sinon rembourse avec la raison", () => {
  assert.deepEqual(planPurchase(buy, base, 300), { kind: "take", uid: "u1" });
  assert.deepEqual(planPurchase({ ...buy, input: "salut" }, base, 300), { kind: "refund", why: "nocode" });
  assert.deepEqual(planPurchase({ ...buy, at: 50 }, base, 300), { kind: "refund", why: "nocode" }); // création changée après l'achat, ou code volé
  assert.deepEqual(planPurchase(buy, { ...base, on: false }, 300), { kind: "refund", why: "closed", uid: "u1" });
  assert.deepEqual(planPurchase(buy, { ...base, banned: { u1: true } }, 300), { kind: "refund", why: "banned", uid: "u1" });
  assert.deepEqual(planPurchase({ ...buy, login: "Bob" }, { ...base, bannedLogins: { bob: true } }, 300), { kind: "refund", why: "banned", uid: "u1" });
  assert.deepEqual(planPurchase(buy, { ...base, pending: { r1: { ...P, uid: "autre" } } }, 300), { kind: "refund", why: "dup", uid: "u1" }); // même viewer, autre appareil
  assert.deepEqual(planPurchase(buy, { ...base, pending: { r1: { ...P, decision: "ok" } } }, 300), { kind: "take", uid: "u1" });
  const full = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`r${i}`, { ...P, uid: `x${i}`, login: `x${i}` }]));
  assert.deepEqual(planPurchase(buy, { ...base, pending: full }, 300), { kind: "refund", why: "full", uid: "u1" });
});
test("planPurchase : l'heure de l'achat compte, pas celle du dock", () => {
  assert.equal(planPurchase(buy, base, 200 + 3 * 86_400_000).kind, "take");
  assert.equal(planPurchase({ ...buy, at: 100 + CODE_TTL + 1 }, base, 9e9).kind, "refund");
});
test("pickCreation : la sienne d'abord, sinon une fois sur deux, jamais deux fois la même", () => {
  const c = (by: string, on = true) => ({ ad: AD, by, at: 1, on });
  const pool = { ca: c("Bob"), cb: c("Ana"), cz: c("Zed", false) };
  assert.equal(pickCreation(pool, "pub", "bob", "ca", () => 0.99), "ca");
  assert.equal(pickCreation(pool, "pub", "Leo", null, () => 0.5), null);
  assert.equal(pickCreation(pool, "pub", "Leo", "ca", () => 0), "cb");
  assert.equal(pickCreation({ ca: c("Bob") }, "pub", "Leo", "ca", () => 0), null);
  assert.equal(pickCreation({ cz: pool.cz }, "pub", "Zed", null, () => 0), null);
});
test("adOf : complète les autocollants et nomme l'auteur", () => {
  const ad = adOf({ ad: { ...AD, bits: ["à moi"] }, by: "Bob", at: 1, on: true })!;
  assert.equal(ad.by, "Bob");
  assert.equal(ad.bits.length, 6);
  // Six autocollants à l'écran, jamais deux fois le même, dans tous les habillages.
  for (const { id } of LOOKS) assert.equal(new Set(adOf({ ad: { ...AD, look: id }, by: "Bob" })!.bits).size, 6, id);
  assert.equal(ad.bits[0], "à moi");
  assert.equal(adOf(undefined), null);
});
test("adOf : un viewer peut répéter son autocollant", () => {
  assert.deepEqual(adOf({ ad: { ...AD, bits: ["clic", "clic"] }, by: "Bob" })!.bits.slice(0, 2), ["clic", "clic"]);
});
test("bitsInPlace : chaque texte reste à la place de son champ", () => {
  assert.deepEqual(bitsInPlace(["", "moi", " "], ["moi", "a", "b"]), ["a", "moi", "b"]);
});
test("idées : complètes, dans les limites, et refusées telles quelles", () => {
  assert.ok(IDEAS.length >= 6);
  for (const i of IDEAS) {
    assert.equal(checkAd(i), null, i.title);
    assert.deepEqual(cleanAd(i), i, i.title);
    assert.ok(isIdea(i));
  }
  assert.equal(isIdea({ ...IDEAS[0], title: "La mienne" }), false);
  assert.equal(isIdea({ ...IDEAS[0], look: "vpn", title: ` ${IDEAS[0].title} ` }), true);
});
test("acceptPatch : la réponse dit si la pub passe tout de suite", () => {
  assert.deepEqual(acceptPatch("r1", P, { ad: AD }, true, 500)["status/u1"], { state: "ok", at: 500, live: true });
  assert.deepEqual(acceptPatch("r1", P, { ad: AD }, false, 500)["status/u1"], { state: "ok", at: 500 });
  assert.deepEqual(normalizeStatus({ state: "ok", at: 1, live: true }), { state: "ok", at: 1, live: true });
  assert.deepEqual(normalizeStatus({ state: "ok", at: 1, live: "x" }), { state: "ok", at: 1 });
});
test("acceptPatch et refusePatch : tout part en une seule écriture", () => {
  const p = acceptPatch("r1", P, { ad: { ...AD, title: "Corrigé" } }, true, 500);
  assert.deepEqual(Object.keys(p).sort(), ["pending/r1/decision", "play/cabcdefghij", "pool/cabcdefghij", "status/u1"]);
  assert.equal((p["status/u1"] as Status).state, "fixed");
  assert.equal((acceptPatch("r1", P, { ad: AD }, false, 500)["status/u1"] as Status).state, "ok");
  assert.equal("play/cabcdefghij" in acceptPatch("r1", P, { ad: AD }, false, 500), false);
  assert.deepEqual(refusePatch("r1", P, 500), { "pending/r1/decision": "no", "status/u1": { state: "no", at: 500 } });
});
test("viewerStep : où en est la page", () => {
  const s = { on: true, banned: false, editing: false, draftAt: null, status: null, seenAt: 0 };
  assert.equal(viewerStep(s, 1000), "edit");
  assert.equal(viewerStep({ ...s, on: false }, 1000), "closed");
  assert.equal(viewerStep({ ...s, banned: true }, 1000), "banned");
  assert.equal(viewerStep({ ...s, draftAt: 900 }, 1000), "code");
  assert.equal(viewerStep({ ...s, draftAt: 900, editing: true }, 1000), "edit");
  assert.equal(viewerStep({ ...s, draftAt: 0 }, CODE_TTL + 1), "expired");
  assert.equal(viewerStep({ ...s, on: false, status: { state: "pending", at: 950 } }, 1000), "pending");
  assert.equal(viewerStep({ ...s, draftAt: 900, status: { state: "no", at: 950 } }, 1000), "result");
  assert.equal(viewerStep({ ...s, status: { state: "no", at: 950 }, seenAt: 950 }, 1000), "edit");
});
test("cleanAd : illisible, emojis composés et texte invisible", () => {
  assert.deepEqual(cleanAd(null), { look: "gold", title: "", text: "", cta: "", bits: [] });
  assert.equal(cleanAd({ ...AD, title: "👩‍💻 a‍b" }).title, "👩‍💻 ab");
  assert.equal(cleanAd({ ...AD, title: "\u3164\u2800" }).title, "");
  assert.equal(cleanAd({ ...AD, title: "\ufe0f" }).title, "");
  assert.equal(cleanAd({ ...AD, title: "❤️" }).title, "❤️");
  assert.deepEqual(cleanAd({ ...AD, bits: { 0: "a", 2: "b" } }).bits, ["a", "b"]);
});
test("planPurchase : un brouillon vide après nettoyage est remboursé", () => {
  const drafts = { u1: { code: "K7RF", at: 100, ad: { ...AD, title: " " } } };
  assert.deepEqual(planPurchase(buy, { ...base, drafts }, 300), { kind: "refund", why: "nocode" });
});
test("newCid et lecture : clés et créations illisibles jetées", () => {
  assert.match(newCid(), /^c[a-z0-9]{10}$/);
  assert.match(newCid(() => 0.9999999), /^c[a-z0-9]{10}$/);
  const c = { ad: AD, by: "Bob", at: 1, on: true };
  assert.deepEqual(Object.keys(normalizePool({ cabcdefghij: c, x: c, cabcdefghi2: { ...c, ad: {} }, cabcdefghi3: 4 })), ["cabcdefghij"]);
  assert.deepEqual(normalizePool(null), {});
  assert.deepEqual(normalizePending({ r1: P, r2: { ...P, uid: 3 } }), { r1: P });
  assert.equal(normalizePending({ r1: { ...P, decision: "ok" } }).r1.decision, "ok");
});
const Q: Petit = { type: "captcha", text: "Que mange un virus ?", choices: ["Des cookies", "Tes fichiers", "Rien"], good: 1 };
test("normalizePool : anciennes pubs et petits textes", () => {
  const o = { by: "Bob", at: 1, on: true };
  const p = normalizePool({ cabcdefghij: { ad: AD, ...o }, cabcdefghik: { petit: Q, ...o }, cabcdefghil: { ad: AD, petit: Q, ...o }, cabcdefghim: { petit: { ...Q, good: 5 }, ...o } });
  assert.deepEqual(p, { cabcdefghij: { ad: AD, ...o }, cabcdefghik: { petit: Q, ...o } });
  assert.deepEqual(petitOf(p.cabcdefghik), { ...Q, by: "Bob" });
  assert.equal(petitOf(p.cabcdefghij), null);
  assert.equal(adOf(p.cabcdefghik), null);
});
test("pickCreation : seulement le type demandé", () => {
  const pool = { ca: { ad: AD, by: "Bob", at: 1, on: true }, cb: { petit: Q, by: "Bob", at: 1, on: true } };
  assert.equal(pickCreation(pool, "captcha", "Bob", null, () => 0), "cb");
  assert.equal(pickCreation(pool, "pub", "Bob", null, () => 0), "ca");
  assert.equal(pickCreation(pool, "maj", "Bob", null, () => 0), null);
});
test("planPurchase : un petit texte complet passe, incomplet il est remboursé", () => {
  const drafts = (petit: Petit) => ({ ...base, drafts: { u1: { code: "K7RF", at: 100, petit } } });
  assert.equal(planPurchase(buy, drafts(Q), 300).kind, "take");
  assert.deepEqual(planPurchase(buy, drafts({ ...Q, good: undefined }), 300), { kind: "refund", why: "nocode" });
});
test("acceptPatch : changer la bonne réponse est une correction", () => {
  const { ad: _, ...rest } = P;
  const p: Pending = { ...rest, petit: Q };
  const out = acceptPatch("r1", p, { petit: { ...Q, good: 2 } }, false, 500);
  assert.equal((out["status/u1"] as Status).state, "fixed");
  assert.deepEqual(out["pool/cabcdefghij"], { petit: { ...Q, good: 2 }, by: "Bob", at: 500, on: true });
  assert.equal((acceptPatch("r1", p, { petit: Q }, false, 500)["status/u1"] as Status).state, "ok");
});
test("pub : étoile et réaction facultatives", () => {
  assert.equal("star" in cleanAd(AD) || "face" in cleanAd(AD), false);
  const ad = cleanAd({ ...AD, star: "x".repeat(30), face: "coeur" });
  assert.equal(ad.star!.length, 16);
  assert.equal(adOf({ ad, by: "Bob" })!.face, "coeur");
  assert.equal("face" in cleanAd({ ...AD, face: "pirate" }), false);
  assert.match(checkAd({ ...AD, star: "truc.com" })!, /lien|adresse/i);
});
