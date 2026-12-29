import { test } from "node:test";
import assert from "node:assert/strict";
import { attendreAccord, lireDemande, lireReponse } from "./appareil.ts";

const BRUT = { device_code: "d", user_code: "ABCD", verification_uri: "https://www.twitch.tv/activate?device-code=ABCD", expires_in: 1800, interval: 5 };
const JETON = { access_token: "a", refresh_token: "r", expires_in: 14000, scope: ["s"] };
const attente = { status: 400, corps: { status: 400, message: "authorization_pending" } };

/** Horloge simulée : dormir avance le temps. */
function essai(reponses: (typeof attente | { status: number; corps: unknown } | Error)[], stop = () => false) {
  let t = 0;
  const pauses: number[] = [];
  return {
    pauses,
    fin: attendreAccord({
      demande: lireDemande(BRUT, 0)!,
      interroger: async () => {
        const r = reponses.length > 1 ? reponses.shift()! : reponses[0];
        if (r instanceof Error) throw r;
        return r;
      },
      dormir: async (ms) => { pauses.push(ms); t += ms; },
      maintenant: () => t,
      annule: stop,
    }),
  };
}

test("demande : lue, avec une adresse de Twitch seulement", () => {
  assert.deepEqual(lireDemande(BRUT, 1000), { appareil: "d", code: "ABCD", adresse: BRUT.verification_uri, expireA: 1_801_000, pauseMs: 5000 });
  assert.equal(lireDemande({ ...BRUT, verification_uri: "https://evil.com/activate" }, 0), null);
  assert.equal(lireDemande({ ...BRUT, verification_uri: "http://www.twitch.tv/activate" }, 0), null);
  assert.equal(lireDemande({ ...BRUT, device_code: undefined }, 0), null);
  assert.equal(lireDemande(null, 0), null);
});

test("réponses de Twitch pendant l'attente", () => {
  assert.equal(lireReponse(400, attente.corps), "attendre");
  assert.equal(lireReponse(400, { message: "slow_down" }), "ralentir");
  assert.equal(lireReponse(503, null), "attendre");
  assert.equal(lireReponse(429, {}), "ralentir");
  assert.equal(lireReponse(400, { message: "access_denied" }), "denied");
  assert.equal(lireReponse(400, { message: "invalid device code" }), "failed");
  assert.equal(lireReponse(200, { access_token: "a" }), "failed");
  assert.deepEqual(lireReponse(200, JETON), JETON);
});

test("attend l'accord, même si le réseau coupe un instant", async () => {
  const e = essai([attente, new Error("réseau"), { status: 200, corps: JETON }]);
  assert.deepEqual(await e.fin, JETON);
  assert.deepEqual(e.pauses, [5000, 5000, 5000]);
});

test("ralentit quand Twitch le demande", async () => {
  const e = essai([{ status: 400, corps: { message: "slow_down" } }, { status: 200, corps: JETON }]);
  await e.fin;
  assert.deepEqual(e.pauses, [5000, 10000]);
});

test("ne tourne jamais sans fin : la demande expire", async () => {
  assert.equal(await essai([attente]).fin, "expired");
});

test("annuler arrête l'attente, même si l'accord arrive en même temps", async () => {
  let n = 0;
  assert.equal(await essai([{ status: 200, corps: JETON }], () => ++n > 1).fin, "cancelled");
});
