import { test } from "node:test";
import assert from "node:assert/strict";
import { DRAFT_MS, PLAY_MS, normalizePending, type Draft, type Pending, type Pool, type ViewerAd } from "./model.ts";
import type { Petit } from "./petit.ts";
import { AtelierRedeemer } from "./redeem.ts";
import type { Redemption } from "../twitch/eventsubModel.ts";

const AD: ViewerAd = { look: "gold", title: "Mon titre", text: "Ma blague", cta: "Clique", bits: [] };
const T = 1_000_000_000_000;
const buy = (id = "a1", o: Partial<Redemption> = {}): Redemption => ({ id, rewardId: "R", rewardTitle: "", cost: 2000, userId: "9", login: "bob", user: "Bob", input: "K7RF", at: T, ...o });
const draft = (code = "K7RF", at = T - 1000): Draft => ({ code, at, ad: AD });
const row = (o: Partial<Pending> = {}): Pending => ({ uid: "u1", cid: "cabcdefghij", user: "Bob", login: "bob", rewardId: "R", at: T, ad: AD, ...o });
const POOL: Pool = { cabcdefghij: { ad: AD, by: "Bob", at: 1, on: true } };

/** Fausse base : `patch` écrit dans `db` et prévient, comme Firebase. */
function setup(o: { drafts?: Record<string, Draft>; pending?: Record<string, Pending>; play?: Record<string, number>; on?: boolean; load?: boolean } = {}) {
  const calls: string[] = [];
  const db: Record<string, any> = { drafts: o.drafts ?? { u1: draft() }, pending: { ...o.pending }, status: {}, play: { ...o.play }, pool: { ...POOL } };
  const s = { now: T + 100, busy: false, full: false, list: [] as Redemption[] | null, patchFails: false, refuse: "", onRead: () => {}, bans: { banned: {}, bannedLogins: {} } as { banned: Record<string, boolean>; bannedLogins: Record<string, boolean> } };
  const patches: Record<string, unknown>[] = [];
  const settings = { on: o.on ?? true, rewardId: "R" };
  const push = () => red.set({ pending: normalizePending(db.pending), play: { ...db.play }, pool: { ...db.pool } });
  // `back` s'ajoute à un statut qui existe déjà.
  const red: AtelierRedeemer = new AtelierRedeemer({
    async readDrafts() {
      s.onRead();
      return { ...db.drafts };
    },
    readBans: async () => s.bans,
    async patch(p) {
      await null;
      if (s.patchFails) throw new Error("db");
      patches.push(p);
      calls.push(`patch ${Object.keys(p).sort().join(" ")}`);
      for (const [path, v] of Object.entries(p)) {
        const [a, b, c] = path.split("/");
        if (c) (db[a][b] ??= {})[c] = v;
        else if (v === null) delete db[a][b];
        else db[a][b] = v;
      }
      push();
    },
    async resolve(rid, id, st) {
      calls.push(`${st} ${rid} ${id}`);
      if (s.refuse) throw new Error(s.refuse);
    },
    async listWaiting() {
      if (!s.list) throw new Error("illisible");
      return s.list;
    },
    launch: async (cid, by, bug) => void calls.push(`launch ${cid} ${by}${bug === "fakead" ? "" : ` ${bug}`}`),
    busy: (bug) => s.busy || (bug === "ecranbleu" && s.full),
    now: () => s.now,
    log: (t) => calls.push(`log ${t}`),
  });
  const load = () => (red.set({ settings }), push());
  if (o.load !== false) load();
  return { red, s, db, calls, patches, load, acts: () => calls.filter((c) => !c.startsWith("log")), logs: () => calls.filter((c) => c.startsWith("log")) };
}

test("handle : un achat valide devient une proposition, d'une seule écriture", async () => {
  const x = setup();
  await x.red.handle(buy());
  assert.deepEqual(x.acts(), ["patch drafts/u1 pending/a1 status/u1"]);
  assert.match(x.db.pending.a1.cid, /^c[a-z0-9]{10}$/);
  assert.deepEqual({ ...x.db.pending.a1, cid: "" }, { ...row(), cid: "" });
  assert.deepEqual(x.db.status.u1, { state: "pending", at: x.s.now });
  assert.equal(x.db.drafts.u1, undefined);
});

test("handle : arrivé avant les réglages, il attend puis passe une seule fois", async () => {
  const x = setup({ load: false });
  await x.red.handle(buy());
  assert.deepEqual(x.acts(), []);
  x.red.set({ settings: { on: true, rewardId: "R" } });
  await x.red.idle();
  assert.deepEqual(x.acts(), []);
  x.load();
  await x.red.idle();
  assert.equal(x.patches.length, 1);
});

test("handle : une autre récompense est ignorée", async () => {
  const x = setup();
  await x.red.handle(buy("a1", { rewardId: "AUTRE" }));
  assert.deepEqual(x.calls, []);
});

test("handle : deux achats en même temps, une proposition et un remboursement", async () => {
  const x = setup();
  await Promise.all([x.red.handle(buy("a1")), x.red.handle(buy("a2"))]);
  assert.deepEqual(Object.keys(x.db.pending), ["a1"]);
  assert.deepEqual(x.acts().slice(1), ["CANCELED R a2"]);
  assert.equal(x.db.status.u1.state, "pending");
});

test("handle : le même achat reçu deux fois ne compte qu'une fois", async () => {
  const x = setup();
  await Promise.all([x.red.handle(buy()), x.red.handle(buy())]);
  await x.red.handle(buy());
  assert.equal(x.acts().length, 1);
});

test("handle : sans code, remboursé avec la raison au journal", async () => {
  const x = setup();
  await x.red.handle(buy("a1", { input: "salut" }));
  assert.deepEqual(x.acts(), ["CANCELED R a1"]);
  assert.match(x.logs()[0], /Bob.*code/);
});

test("handle : fermé, plein ou bloqué, le viewer sait pourquoi", async () => {
  const full = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`r${i}`, row({ uid: `x${i}`, login: `x${i}` })]));
  for (const [why, o, bans] of [["closed", { on: false }, {}], ["full", { pending: full }, {}], ["banned", {}, { u1: true }]] as const) {
    const x = setup(o);
    x.s.bans = { banned: bans, bannedLogins: {} };
    await x.red.handle(buy());
    assert.deepEqual(x.acts(), ["CANCELED R a1", "patch status/u1"], why);
    assert.deepEqual(x.db.status.u1, { state: "refund", at: x.s.now, why });
  }
});

test("handle : remboursement refusé par Twitch, dit au journal, jamais « points rendus »", async () => {
  const x = setup({ on: false });
  x.s.refuse = "Twitch ne répond pas";
  await x.red.handle(buy());
  assert.deepEqual(x.acts(), ["CANCELED R a1"]);
  assert.ok(x.logs().some((l) => l.includes("à la main")));
});

test("handle : écriture impossible, ni validé ni remboursé, repris par catchUp", async () => {
  const x = setup();
  x.s.patchFails = true;
  await x.red.handle(buy());
  assert.deepEqual(x.acts(), []);
  x.s.patchFails = false;
  x.s.list = [buy()];
  await x.red.catchUp();
  assert.deepEqual(Object.keys(x.db.pending), ["a1"]);
});

test("catchUp : un achat fait dock fermé, avec un brouillon de 3 jours", async () => {
  const x = setup();
  x.s.now = T + 3 * 86_400_000;
  x.s.list = [buy()];
  await x.red.catchUp();
  assert.deepEqual(Object.keys(x.db.pending), ["a1"]);
});

test("catchUp : demandé avant les réglages, fait dès qu'ils arrivent", async () => {
  const x = setup({ load: false });
  x.s.list = [buy()];
  await x.red.catchUp();
  x.load();
  await x.red.idle();
  assert.deepEqual(Object.keys(x.db.pending), ["a1"]);
});

test("catchUp : un achat déjà reçu ou déjà jugé est ignoré", async () => {
  for (const decision of [undefined, "ok"] as const) {
    const x = setup({ pending: { a1: row(decision ? { decision } : {}) } });
    x.s.list = [buy()];
    await x.red.catchUp();
    assert.deepEqual(x.acts(), []);
  }
});

test("catchUp : liste illisible, aucun brouillon effacé", async () => {
  const x = setup({ drafts: { u1: draft("K7RF", T - 2 * DRAFT_MS) } });
  x.s.list = null;
  await x.red.catchUp();
  assert.deepEqual(x.acts(), []);
  assert.equal(x.logs().length, 1);
});

test("catchUp : efface seulement les brouillons de plus de 7 jours", async () => {
  const x = setup({ drafts: { u1: draft("K7RF", T - DRAFT_MS - 1000), u2: draft("ACDE", T - DRAFT_MS + 1000) } });
  await x.red.catchUp();
  assert.deepEqual(Object.keys(x.db.drafts), ["u2"]);
});

test("settle : validé ou remboursé, puis la proposition disparaît", async () => {
  const x = setup({ pending: { a1: row({ decision: "ok" }), a2: row({ decision: "no" }), a3: row() } });
  await x.red.tick();
  assert.deepEqual(x.acts(), ["FULFILLED R a1", "patch pending/a1", "CANCELED R a2", "patch pending/a2 status/u1/back"]);
  await x.red.tick();
  assert.equal(x.acts().length, 4);
  assert.deepEqual(Object.keys(x.db.pool), ["cabcdefghij"]);
});

test("settle : l'effacement échoue, Twitch n'est pas rappelé, ni l'achat repris", async () => {
  const x = setup({ pending: { a1: row({ decision: "ok" }) } });
  x.s.patchFails = true;
  await x.red.tick();
  x.s.patchFails = false;
  await x.red.tick();
  assert.deepEqual(x.acts(), ["FULFILLED R a1", "patch pending/a1"]);
  x.s.list = [buy()];
  await x.red.catchUp();
  assert.deepEqual(x.db.pending, {});
});

test("settle : déjà réglé sur Twitch, la proposition disparaît quand même", async () => {
  const x = setup({ pending: { a1: row({ decision: "no" }) } });
  x.s.refuse = "Demande déjà traitée sur Twitch (ou récompense supprimée).";
  await x.red.tick();
  assert.deepEqual(x.db.pending, {});
  assert.equal(x.logs().length, 1);
  assert.equal(x.red.failed.size, 0);
});

test("settle : Twitch refuse, aucun essai de plus avant retry ou forget", async () => {
  const x = setup({ pending: { a1: row({ decision: "no" }) } });
  x.s.refuse = "Trop de demandes";
  await x.red.tick();
  await x.red.tick();
  assert.deepEqual(x.acts(), ["CANCELED R a1"]);
  assert.equal(x.red.failed.get("a1"), "Trop de demandes");
  x.red.retry("a1");
  await x.red.tick();
  assert.equal(x.acts().length, 2);
  await x.red.forget("a1");
  assert.equal(x.red.failed.size, 0);
  assert.deepEqual(x.db.pending, {});
});

test("tick : « Accepter et lancer » efface la demande avant de lancer", async () => {
  const x = setup({ play: { cabcdefghij: T } });
  x.s.busy = true;
  await x.red.tick();
  assert.deepEqual(x.acts(), []);
  x.s.busy = false;
  await x.red.tick();
  assert.deepEqual(x.acts(), ["patch play/cabcdefghij", "launch cabcdefghij Bob"]);
});

test("tick : trop tard ou création retirée, la demande est effacée sans lancer", async () => {
  const late = setup({ play: { cabcdefghij: T } });
  late.s.busy = true;
  late.s.now = T + PLAY_MS + 1;
  await late.red.tick();
  assert.deepEqual(late.acts(), ["patch play/cabcdefghij"]);
  const gone = setup({ play: { cabcdefghi2: T } });
  await gone.red.tick();
  assert.deepEqual(gone.acts(), ["patch play/cabcdefghi2"]);
});

test("tick : deux lancements demandés ne se recouvrent pas", async () => {
  const x = setup({ play: { cabcdefghij: T, cabcdefghi2: T } });
  x.db.pool.cabcdefghi2 = POOL.cabcdefghij;
  x.load();
  await x.red.tick();
  await x.red.tick();
  assert.equal(x.acts().filter((c) => c.startsWith("launch")).length, 1);
  x.s.now += 26_000;
  await x.red.tick();
  assert.equal(x.acts().filter((c) => c.startsWith("launch")).length, 2);
});

test("tick : appelé pendant qu'il travaille, il ne fait rien", async () => {
  const x = setup({ pending: { a1: row({ decision: "ok" }) } });
  await Promise.all([x.red.tick(), x.red.tick()]);
  assert.equal(x.acts().filter((c) => c.startsWith("FULFILLED")).length, 1);
});

// ---------- Trouvés par la relecture ----------

test("decide : une décision pas encore confirmée par la base n'est jamais réglée", async () => {
  const x = setup({ pending: { a1: row() } });
  let fail = () => {};
  const red = x.red;
  // Comme Firebase : la décision est visible ici avant la réponse du serveur.
  const write = red.decide({ "pending/a1/decision": "ok" }, () => {
    red.set({ pending: { a1: row({ decision: "ok" }) } });
    return new Promise((_, no) => (fail = () => no(new Error("hors ligne"))));
  });
  await red.tick();
  assert.deepEqual(x.acts(), []);
  fail();
  await assert.rejects(write);
  red.set({ pending: { a1: row({ decision: "no" }) } });
  await red.tick();
  assert.equal(x.acts()[0], "CANCELED R a1");
});

test("settle : « points rendus » seulement après l'accord de Twitch", async () => {
  const x = setup({ pending: { a1: row({ decision: "no" }) } });
  x.db.status.u1 = { state: "no", at: 1 };
  x.s.refuse = "Trop de demandes";
  await x.red.tick();
  assert.equal(x.db.status.u1.back, undefined);
  x.s.refuse = "";
  x.red.retry("a1");
  await x.red.tick();
  assert.equal(x.db.status.u1.back, true);
});

test("settle : refusée mais déjà réglée sur Twitch, on ne promet rien au viewer", async () => {
  const x = setup({ pending: { a1: row({ decision: "no" }) } });
  x.db.status.u1 = { state: "no", at: 1 };
  x.s.refuse = "Demande déjà traitée sur Twitch (ou récompense supprimée).";
  await x.red.tick();
  assert.equal(x.db.status.u1.back, false);
  assert.match(x.logs()[0], /Vérifie/);
});

test("handle : un autre dock reçoit l'achat pendant la lecture, aucun remboursement", async () => {
  const x = setup();
  x.s.onRead = () => {
    delete x.db.drafts.u1;
    x.red.set({ pending: { a1: row() } });
  };
  await x.red.handle(buy());
  assert.deepEqual(x.acts(), []);
});

test("catchUp : répété, il ne remplit pas le journal", async () => {
  const x = setup();
  x.s.list = null;
  await x.red.catchUp();
  await x.red.catchUp();
  assert.equal(x.logs().length, 1);
  x.s.list = [buy("a1", { input: "rien" })];
  x.s.refuse = "Trop de demandes";
  await x.red.catchUp();
  const n = x.logs().length;
  await x.red.catchUp();
  assert.equal(x.logs().length, n);
  x.s.refuse = "";
  await x.red.catchUp();
  assert.equal(x.acts().filter((c) => c === "CANCELED R a1").length, 3);
});

test("handle : déjà une proposition depuis un autre appareil, la page dit pourquoi", async () => {
  const x = setup({ pending: { a0: row({ uid: "autre" }) } });
  await x.red.handle(buy());
  assert.deepEqual(x.db.status.u1, { state: "refund", at: x.s.now, why: "dup" });
});

test("tick : une création désactivée pendant l'attente ne part pas", async () => {
  const x = setup({ play: { cabcdefghij: T } });
  x.db.pool.cabcdefghij = { ...POOL.cabcdefghij, on: false };
  x.load();
  await x.red.tick();
  assert.deepEqual(x.acts(), ["patch play/cabcdefghij"]);
});

test("petit texte : proposé avec son type, copié tel quel", async () => {
  const petit: Petit = { type: "bleu", text: "Bob a mordu le câble" };
  const x = setup({ drafts: { u1: { code: "K7RF", at: T - 1000, petit } } });
  await x.red.handle(buy());
  assert.deepEqual(x.db.pending.a1.petit, petit);
  assert.equal("ad" in x.db.pending.a1, false);
  assert.match(x.logs().join(), /propose un bug \(Écran bleu\)/);
});
test("Accepter et lancer : un écran bleu attend la pause de 2 minutes", async () => {
  const x = setup({ play: { cabcdefghij: T } });
  x.db.pool.cabcdefghij = { petit: { type: "bleu", text: "Panne" }, by: "Bob", at: 1, on: true };
  x.load();
  x.s.full = true;
  await x.red.tick();
  assert.deepEqual(x.acts(), []);
  x.s.full = false;
  await x.red.tick();
  assert.equal(x.acts().at(-1), "launch cabcdefghij Bob ecranbleu");
});
