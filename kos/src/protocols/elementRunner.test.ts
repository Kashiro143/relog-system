import test from "node:test";
import assert from "node:assert/strict";
import { ElementRunner } from "./elementRunner.ts";
import { MAX_ELEMENTS, normalizeElement, type PublicElement, type Reaction } from "./elements.ts";
import type { TlAction } from "./timeline.ts";

const plante = (id = "p") =>
  normalizeElement(id, {
    name: "Plante",
    states: [
      { id: "a", kind: "idle", timeline: { length: 2000 } },
      { id: "r", name: "pousse", kind: "reaction", timeline: { length: 3000, layers: [{ id: "o", kind: "obs" }, { id: "t", kind: "text", text: "Merci {pseudo}" }, { id: "u", kind: "text", text: "fixe" }], actions: [{ id: "b", type: "sound", sound: "b", t: 1000 }, { id: "m", type: "terminal", text: "{pseudo} !", t: 1500 }, { id: "f", type: "smoke", t: 0 }, { id: "e", type: "emote-rain", t: 2000 }] } },
      { id: "s", name: "fane", kind: "reaction", stay: true, timeline: { length: 1000 } },
    ],
  });

/** Fausse horloge et faux serveur : ce qui est publié revient aussitôt dans live. */
function setup() {
  let now = 10000;
  let timers: { at: number; fn: () => void }[] = [];
  const sent: { at: number; id: string; r: Omit<Reaction, "ts"> | null }[] = [];
  const published: { id: string; ts?: number; seed: number }[] = [];
  const acts: { at: number; a: TlAction }[] = [];
  const logs: string[] = [];
  const server: Record<string, PublicElement> = {};
  const push = () => run.setLive(structuredClone(server));
  const run: ElementRunner = new ElementRunner({
    now: () => now,
    later(fn, ms) {
      const t = { at: now + ms, fn };
      timers.push(t);
      return () => void (timers = timers.filter((x) => x !== t));
    },
    async publish(id, p, ts) {
      published.push({ id, ts, seed: p.seed });
      server[id] = { ...p, ts: ts ?? now, ...(ts !== undefined && server[id]?.reaction ? { reaction: server[id].reaction } : {}) };
      push();
    },
    async reaction(id, r) {
      sent.push({ at: now, id, r });
      if (r) server[id].reaction = { ...r, ts: now };
      else delete server[id].reaction;
      push();
    },
    async unpublish(id) {
      delete server[id];
      push();
    },
    act: (a) => acts.push({ at: now, a }),
    log: (_k, t) => logs.push(t),
    seed: () => 42,
  });
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      const t = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!t) break;
      timers = timers.filter((x) => x !== t);
      now = Math.max(now, t.at);
      t.fn();
      await Promise.resolve();
    }
    now = end;
    await Promise.resolve();
  };
  const react = (state = "r", id = "p") => {
    const r = run.react(id, state, (s) => s.replace("{pseudo}", "Bob").replace("{emote}", "Kappa"));
    const o = { result: r.result, ended: false };
    void r.done.then(() => (o.ended = true));
    return o;
  };
  run.library = { p: plante() };
  return { run, sent, published, acts, logs, server, advance, react, now: () => now };
}

test("react : publie la réaction avec ses textes, joue ses actions à l'heure, finit", async () => {
  const s = setup();
  assert.equal(s.run.show("p"), "ok");
  const r = s.react();
  assert.equal(r.result, "ok");
  assert.deepEqual(s.sent, [{ at: 10000, id: "p", r: { state: "r", seq: 1, texts: { i0: "Merci Bob" } } }]);
  await s.advance(999);
  assert.equal(s.acts.length, 0);
  await s.advance(1);
  assert.deepEqual(s.acts.map((x) => [x.at, x.a.id]), [[11000, "b"]]);
  await s.advance(1999);
  assert.equal((s.acts[1].a as { text: string }).text, "Bob !");
  assert.equal(r.ended, false);
  await s.advance(1);
  assert.equal(r.ended, true);
  assert.equal((s.acts[2].a as { emote: string }).emote, "Kappa"); // emote vide = celle du déclencheur
  assert.equal(s.acts.length, 3); // le fumigène est dessiné par l'overlay
});

test("une deuxième réaction attend la fin de la première", async () => {
  const s = setup();
  s.run.show("p");
  s.react();
  s.react("s");
  await s.advance(2999);
  assert.equal(s.sent.length, 1);
  await s.advance(1);
  assert.deepEqual(s.sent.map((x) => [x.at, x.r!.state, x.r!.seq]), [[10000, "r", 1], [13000, "s", 2]]);
});

test("5 en attente au plus : la suivante est refusée et notée", async () => {
  const s = setup();
  s.run.show("p");
  for (let i = 0; i < 6; i++) assert.equal(s.react().result, "ok");
  const r = s.react();
  assert.equal(r.result, "full");
  await s.advance(0);
  assert.equal(r.ended, true);
  assert.ok(s.logs.some((l) => l.includes("Plante")));
  await s.advance(60000);
  assert.equal(s.sent.length, 6);
});

test("élément ou réaction introuvable, ou pas à l'écran : noté, terminé tout de suite", async () => {
  const s = setup();
  const off = s.react();
  assert.equal(off.result, "off");
  s.run.show("p");
  const rs = [s.react("zzz"), s.react("a"), s.react("r", "inconnu")];
  assert.deepEqual(rs.map((r) => r.result), ["missing", "missing", "missing"]);
  await s.advance(0);
  assert.ok([off, ...rs].every((r) => r.ended));
  assert.equal(s.logs.length, 4);
  assert.equal(s.sent.length, 0);
});

test("hide pendant une réaction et une attente : tout se termine, rien ne revient", async () => {
  const s = setup();
  s.run.show("p");
  const a = s.react();
  const b = s.react();
  s.run.hide("p");
  await s.advance(10000);
  assert.ok(a.ended && b.ended);
  assert.equal(s.acts.length, 0);
  assert.equal(s.sent.length, 1);
  assert.deepEqual(s.server, {});
});

test("retiré depuis une autre page : la recette qui attend est libérée", async () => {
  const s = setup();
  s.run.show("p");
  const a = s.react();
  s.run.setLive({});
  await s.advance(0);
  assert.equal(a.ended, true);
  await s.advance(5000);
  assert.equal(s.acts.length, 0);
});

test("rest : arrête la réaction, vide l'attente, les actions prévues sont annulées", async () => {
  const s = setup();
  s.run.show("p");
  const a = s.react();
  const b = s.react();
  s.run.rest("p");
  await s.advance(10000);
  assert.ok(a.ended && b.ended);
  assert.equal(s.acts.length, 0);
  assert.deepEqual(s.sent.map((x) => x.r?.state ?? null), ["r", null]);
  s.react();
  assert.equal(s.sent[2].r!.seq, 2);
});

test("restAll : seulement ceux qui ne sont pas déjà au repos", async () => {
  const s = setup();
  s.run.library = { p: plante(), q: plante("q"), z: plante("z") };
  for (const id of ["p", "q", "z"]) s.run.show(id);
  s.react("s", "q"); // « reste » : bloquée sur sa dernière image
  s.react("r", "z");
  await s.advance(5000); // z est revenu au repos tout seul
  s.react("r", "p");
  s.run.restAll();
  assert.deepEqual(s.sent.filter((x) => !x.r).map((x) => x.id).sort(), ["p", "q"]);
});

test("page rechargée pendant une réaction : la suivante attend sa fin", async () => {
  const s = setup();
  s.run.show("p");
  s.server.p.reaction = { state: "r", seq: 8, ts: 9000 };
  s.run.setLive(structuredClone(s.server));
  s.react();
  await s.advance(1999);
  assert.equal(s.sent.length, 0);
  await s.advance(1);
  assert.deepEqual([s.sent[0].at, s.sent[0].r!.seq], [12000, 9]);
});

test("réaction supprimée pendant l'attente : sautée et notée, la suite joue", async () => {
  const s = setup();
  s.run.show("p");
  s.react("s");
  const gone = s.react("r");
  s.react("s");
  s.run.library = { p: { ...s.run.library.p, states: s.run.library.p.states.filter((x) => x.id !== "r") } };
  await s.advance(1000);
  assert.equal(gone.ended, true);
  assert.equal(s.logs.length, 1);
  assert.deepEqual(s.sent.map((x) => x.r!.state), ["s", "s"]);
});

test("show : 6 au plus, introuvable, déjà là ; refresh garde la graine et l'heure", () => {
  const s = setup();
  const ids = Array.from({ length: MAX_ELEMENTS + 1 }, (_, i) => `e${i}`);
  s.run.library = Object.fromEntries(ids.map((id) => [id, plante(id)]));
  assert.deepEqual(ids.map((id) => s.run.show(id)), [...Array(MAX_ELEMENTS).fill("ok"), "full"]);
  assert.equal(s.run.show("zzz"), "missing");
  assert.equal(s.run.show("e0"), "ok");
  assert.equal(s.published.length, MAX_ELEMENTS);
  s.run.refresh("e6");
  assert.equal(s.published.length, MAX_ELEMENTS);
  s.run.refresh("e0");
  assert.deepEqual(s.published[MAX_ELEMENTS], { id: "e0", ts: 10000, seed: 42 });
});

test("hide avant que la liste à l'écran soit chargée : retiré quand même", async () => {
  const s = setup();
  s.run.show("p");
  s.run.live = {};
  s.run.hide("p");
  await s.advance(0);
  assert.deepEqual(s.server, {});
});
