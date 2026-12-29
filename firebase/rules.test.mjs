// Tests des règles Realtime Database du K-OS, dans l'émulateur Firebase.
// Lancer : npm test (depuis le dossier firebase/). Nécessite Java.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";

let env;

const OWNER = { email: "kashiro@gmail.com", email_verified: true };
const REINDAL = { email: "Reindal.Test@Gmail.com", email_verified: true }; // casse mixte exprès
const STRANGER = { email: "inconnu@gmail.com", email_verified: true };
const UNVERIFIED_OWNER = { email: "kashiro@gmail.com", email_verified: false };

const as = (uid, token) => env.authenticatedContext(uid, token).database();
const anon = () => env.unauthenticatedContext().database();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-relog",
    database: { rules: readFileSync("database.rules.json", "utf8"), host: "127.0.0.1", port: Number(process.env.RTDB_PORT ?? 9000) },
  });
});

after(() => env.cleanup());

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled((ctx) =>
    ctx.database().ref().set({
      auth: {
        owner: "kashiro@gmail,com",
        invites: {
          "kashiro@gmail,com": { actorId: "Kashiro", email: "kashiro@gmail.com", invitedAt: 1 },
          "reindal,test@gmail,com": { actorId: "Reindal", email: "reindal.test@gmail.com", invitedAt: 1 },
        },
      },
      registry: {
        users: {
          Kashiro: { id: "Kashiro", name: "Kashiro", status: "offline", currentMode: "pokemmo" },
          Reindal: { id: "Reindal", name: "Reindal", status: "offline", currentMode: "pokemmo" },
          Titou: { id: "Titou", name: "Titou", status: "offline", currentMode: "idle" },
        },
        modes: { pokemmo: { id: "pokemmo", overlayUrl: "modules/pokemmo/overlay.html" } },
      },
      users: { Reindal: { currentMode: "pokemmo" } },
      terminal: { archives: { a1: { id: "a1", text: "boot" } }, live: { Reindal: { text: "" } } },
      live_data: { Reindal: { pokemmo: { team: { 0: { status: 0 } } } } },
      relog: { overlay: { Titou: { muted: true } } },
      settings: { legacy: true },
    }),
  );
});

describe("overlay OBS (non connecté)", () => {
  test("lit tout ce qu'un overlay affiche", async () => {
    const db = anon();
    for (const path of ["registry/users", "registry/modes/pokemmo", "users/Reindal/currentMode", "terminal/live/Reindal", "live_data/Reindal/pokemmo", "relog/overlay/Reindal/muted"]) {
      await assertSucceeds(db.ref(path).get());
    }
  });
  test("ne lit ni les invitations, ni le propriétaire, ni les archives, ni les anciens nœuds", async () => {
    const db = anon();
    for (const path of ["auth/invites", "auth/invites/reindal,test@gmail,com", "auth/owner", "terminal/archives", "settings", "/"]) {
      await assertFails(db.ref(path).get());
    }
  });
  test("signale sa présence, et rien d'autre", async () => {
    const db = anon();
    await assertSucceeds(db.ref("registry/users/Reindal/status").set("online"));
    await assertSucceeds(db.ref("registry/users/Reindal/status").set("offline"));
    await assertFails(db.ref("registry/users/Reindal/status").set("pwned"));
    await assertFails(db.ref("registry/users/Fantome/status").set("online"));
    await assertFails(db.ref("registry/users/Reindal/name").set("pwned"));
  });
  test("ne peut rien envoyer", async () => {
    const db = anon();
    await assertFails(db.ref("terminal/live/Reindal").set({ text: "hack" }));
    await assertFails(db.ref("live_data/Reindal/pokemmo/team/0/status").set(3));
    await assertFails(db.ref("relog/overlay/Reindal/muted").set(true));
    await assertFails(db.ref("auth/owner").set("pirate@gmail,com"));
  });
});

describe("propriétaire (Kashiro)", () => {
  test("gère membres, modes et invitations", async () => {
    const db = as("k", OWNER);
    await assertSucceeds(db.ref("registry/users/Nouveau").set({ id: "Nouveau", name: "Nouveau" }));
    await assertSucceeds(db.ref("registry/modes/quiz").set({ id: "quiz" }));
    await assertSucceeds(db.ref().update({ "registry/users/Reindal/currentMode": "idle", "users/Reindal/currentMode": "idle" }));
    await assertSucceeds(db.ref("auth/invites").get());
    await assertSucceeds(db.ref("auth/invites/titou@gmail,com").set({ actorId: "Titou", email: "titou@gmail.com", invitedAt: 2 }));
    await assertSucceeds(db.ref("auth/invites/titou@gmail,com").remove());
    await assertSucceeds(db.ref("terminal/archives/a2").set({ id: "a2", text: "x" }));
  });
  test("envoie sur l'overlay de n'importe qui et pilote le PokeMMO", async () => {
    const db = as("k", OWNER);
    await assertSucceeds(db.ref("terminal/live/Reindal").set({ text: "salut", type: "TYPE" }));
    await assertSucceeds(db.ref().update({ "live_data/Reindal/pokemmo/team/0/status": 0, "live_data/Reindal/pokemmo/team/0/timestamp": null }));
  });
  test("une adresse non vérifiée n'a aucun droit", async () => {
    const db = as("k2", UNVERIFIED_OWNER);
    await assertFails(db.ref("registry/modes/quiz").set({ id: "quiz" }));
    await assertFails(db.ref("auth/invites").get());
  });
});

describe("membre invité (Reindal)", () => {
  test("lit sa propre invitation (casse de l'adresse ignorée), pas celles des autres", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("auth/invites/reindal,test@gmail,com").get());
    await assertSucceeds(db.ref("auth/owner").get());
    await assertFails(db.ref("auth/invites/kashiro@gmail,com").get());
    await assertFails(db.ref("auth/invites").get());
  });
  test("pilote son propre PokeMMO et son bouton panique", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("live_data/Reindal/pokemmo/team/0").update({ status: 1, timestamp: 5, history: 1 }));
    await assertSucceeds(db.ref("live_data/Reindal/pokemmo/layout").update({ x: 40 }));
    await assertSucceeds(db.ref("relog/overlay/Reindal/muted").set(true));
    await assertSucceeds(db.ref("terminal/live/Reindal").set({ text: "", type: "RESET" })); // panique alors qu'il est coupé
  });
  test("ne touche pas aux données des autres", async () => {
    const db = as("r", REINDAL);
    await assertFails(db.ref("live_data/Titou/pokemmo/team/0/status").set(3));
    await assertFails(db.ref("relog/overlay/Titou/muted").set(false));
    await assertFails(db.ref("registry/users/Titou/name").set("Boss")); // son propre nom : voir « compte et préférences »
    await assertFails(db.ref("users/Titou/currentMode").set("idle"));
    await assertFails(db.ref("auth/owner").set("reindal,test@gmail,com"));
    await assertFails(db.ref("auth/invites/x@gmail,com").set({ actorId: "Reindal", email: "x@gmail.com" }));
  });
  test("envoie sur l'overlay d'un autre membre, sauf s'il a appuyé sur panique", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("terminal/live/Kashiro").set({ text: "coucou", type: "TYPE" }));
    await assertFails(db.ref("terminal/live/Titou").set({ text: "coucou", type: "TYPE" })); // Titou est coupé
  });
});

describe("compte Google non invité", () => {
  test("n'a aucun droit d'écriture", async () => {
    const db = as("s", STRANGER);
    await assertSucceeds(db.ref("auth/owner").get());
    await assertFails(db.ref("auth/invites/inconnu@gmail,com").set({ actorId: "Titou", email: "inconnu@gmail.com" }));
    await assertFails(db.ref("terminal/live/Reindal").set({ text: "spam" }));
    await assertFails(db.ref("live_data/Reindal/pokemmo/team/0/status").set(3));
    await assertFails(db.ref("terminal/archives").get());
  });
});

describe("revendication du propriétaire", () => {
  test("possible une seule fois, et seulement pour sa propre adresse", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref("auth/owner").remove());
    await assertFails(as("s", STRANGER).ref("auth/owner").set("kashiro@gmail,com"));
    await assertSucceeds(as("k", OWNER).ref("auth/owner").set("kashiro@gmail,com"));
    await assertFails(as("s", STRANGER).ref("auth/owner").set("inconnu@gmail,com"));
  });
});

describe("envoi de GIF", () => {
  const GIF = "https://media.giphy.com/media/abc123/giphy.mp4";
  const gif = (over = {}) => ({ url: GIF, from: "Reindal", fromName: "Reindal", color: "#ffb547", ts: { ".sv": "timestamp" }, ...over });

  beforeEach(() =>
    env.withSecurityRulesDisabled((ctx) =>
      ctx.database().ref("relog/gifs").set({
        Reindal: { k1: { url: GIF, from: "Kashiro", fromName: "Kashiro", color: "#00d4ff", ts: 1 } },
        Titou: { k2: { url: GIF, from: "Kashiro", fromName: "Kashiro", color: "#00d4ff", ts: 1 } },
      }),
    ),
  );

  test("un membre envoie un GIF à un autre, en son nom", async () => {
    await assertSucceeds(as("r", REINDAL).ref("relog/gifs/Kashiro/g1").set(gif({ caption: "gg", preview: "https://media.giphy.com/media/abc123/200w.gif" })));
    await assertSucceeds(anon().ref("relog/gifs/Kashiro").get()); // l'overlay OBS le lit
    await assertSucceeds(as("r", REINDAL).ref("relog/gifs/Kashiro/g2").set(gif({ url: "https://media.giphy.com/media/abc123/giphy.webp", sticker: true })));
    await assertFails(as("r", REINDAL).ref("relog/gifs/Kashiro/g3").set(gif({ sticker: "oui" })));
  });
  test("envoi groupé : tout passe, ou rien si un destinataire a coupé", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref().update({ "relog/gifs/Kashiro/m1": gif(), "relog/gifs/Reindal/m2": gif() }));
    await assertFails(db.ref().update({ "relog/gifs/Kashiro/m3": gif(), "relog/gifs/Titou/m4": gif() }));
  });
  test("refuse l'usurpation, les cibles coupées ou inconnues, les liens hors liste et les vieux GIF", async () => {
    const db = as("r", REINDAL);
    await assertFails(db.ref("relog/gifs/Kashiro/x1").set(gif({ from: "Kashiro" })));
    await assertFails(db.ref("relog/gifs/Titou/x2").set(gif()));
    await assertFails(db.ref("relog/gifs/Fantome/x3").set(gif()));
    await assertFails(db.ref("relog/gifs/Kashiro/x4").set(gif({ url: "https://evil.example/track.gif" })));
    await assertFails(db.ref("relog/gifs/Kashiro/x5").set(gif({ url: "http://media.giphy.com/media/abc/giphy.gif" })));
    await assertFails(db.ref("relog/gifs/Kashiro/x6").set(gif({ ts: Date.now() - 120000 })));
    await assertFails(db.ref("relog/gifs/Kashiro/x7").set(gif({ extra: "nope" })));
    await assertFails(db.ref("relog/gifs/Kashiro/x8").set(gif({ caption: "x".repeat(121) })));
  });
  test("personne d'extérieur ne peut envoyer", async () => {
    await assertFails(anon().ref("relog/gifs/Kashiro/a1").set(gif()));
    await assertFails(as("s", STRANGER).ref("relog/gifs/Kashiro/a2").set(gif()));
  });
  test("on supprime ses envois et ce qu'on reçoit, rien d'autre, et on ne réécrit pas un GIF", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/gifs/Kashiro/mine").set(gif()));
    await assertFails(db.ref("relog/gifs/Kashiro/mine").set(gif({ caption: "modifié" })));
    await assertSucceeds(db.ref("relog/gifs/Kashiro/mine").remove());
    await assertSucceeds(db.ref("relog/gifs/Reindal/k1").remove()); // reçu
    await assertFails(db.ref("relog/gifs/Titou/k2").remove()); // ni envoyé ni reçu
  });
});

describe("zone des GIF, favoris et clé GIPHY", () => {
  const FAV = { url: "https://media.giphy.com/media/abc123/giphy.gif", addedAt: 1 };
  test("chacun règle sa zone, dans les limites", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/overlay/Reindal/gifZone").update({ cell: 4, height: 320, seconds: 6 }));
    await assertFails(db.ref("relog/overlay/Reindal/gifZone").update({ cell: 12 }));
    await assertFails(db.ref("relog/overlay/Reindal/gifZone").update({ x: 1 }));
    await assertFails(db.ref("relog/overlay/Titou/gifZone").update({ cell: 0 }));
  });
  test("les favoris sont privés", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/favorites/Reindal/f1").set(FAV));
    await assertSucceeds(db.ref("relog/favorites/Reindal").get());
    await assertFails(db.ref("relog/favorites/Kashiro").get());
    await assertFails(db.ref("relog/favorites/Kashiro/f1").set(FAV));
    await assertFails(db.ref("relog/favorites/Reindal/f2").set({ ...FAV, url: "https://evil.example/a.gif" }));
    await assertFails(anon().ref("relog/favorites/Reindal").get());
  });
  test("la clé GIPHY : Kashiro l'écrit, les invités la lisent", async () => {
    await assertSucceeds(as("k", OWNER).ref("relog/settings/giphyKey").set("abcDEF123"));
    await assertSucceeds(as("r", REINDAL).ref("relog/settings/giphyKey").get());
    await assertFails(as("r", REINDAL).ref("relog/settings/giphyKey").set("pirate"));
    await assertFails(as("s", STRANGER).ref("relog/settings/giphyKey").get());
    await assertFails(anon().ref("relog/settings/giphyKey").get());
  });
});

describe("salons", () => {
  const TS = { ".sv": "timestamp" };
  const stroke = (by = "Reindal") => ({ by, color: "#ffb547", width: 8, pts: "10,10,20,20", fade: 15, ts: TS, done: false });
  const text = (by = "Reindal") => ({ type: "text", by, color: "#ffb547", x: 5000, y: 5000, size: 60, text: "salut", fade: 15, ts: TS, end: 1 });
  const gifItem = (url = "https://media.giphy.com/media/abc123/giphy.mp4") => ({ type: "gif", by: "Reindal", color: "#ffb547", x: 100, y: 100, size: 320, url, fade: 0, ts: TS, end: 1 });
  const cursor = { x: 1, y: 2, ts: TS, on: true, color: "#ffb547", name: "Reindal" };

  beforeEach(() =>
    env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.database();
      await db.ref("relog/rooms").set({
        salon: { name: "Débat", by: "Kashiro", createdAt: 1 },
        autre: { name: "Autre", by: "Reindal", createdAt: 1 },
      });
      await db.ref("relog/overlay/Kashiro/room").set("salon");
      await db.ref("relog/roomContent/salon/strokes/k1").set({ ...stroke("Kashiro"), ts: 1 });
      await db.ref("relog/roomContent/salon/items/k2").set({ ...text("Kashiro"), ts: 1 });
    }),
  );

  test("créer un salon en son nom, le supprimer si on l'a créé", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/rooms/neuf").set({ name: "Neuf", by: "Reindal", createdAt: TS }));
    await assertFails(db.ref("relog/rooms/faux").set({ name: "Faux", by: "Kashiro", createdAt: TS }));
    await assertFails(db.ref("relog/rooms/vide").set({ name: "", by: "Reindal", createdAt: TS }));
    await assertFails(db.ref("relog/rooms/salon").remove()); // créé par Kashiro
    await assertSucceeds(db.ref().update({ "relog/rooms/autre": null, "relog/roomContent/autre": null }));
    await assertFails(anon().ref("relog/rooms/x").set({ name: "X", by: "Reindal", createdAt: TS }));
  });

  test("rejoindre un salon existant seulement", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    await assertFails(db.ref("relog/overlay/Reindal/room").set("inexistant"));
    await assertFails(db.ref("relog/overlay/Titou/room").set("salon"));
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").remove());
  });

  test("il faut avoir rejoint le salon pour y dessiner, écrire ou poser un GIF", async () => {
    const db = as("r", REINDAL);
    await assertFails(db.ref("relog/roomContent/salon/strokes/s1").set(stroke()));
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    await assertSucceeds(db.ref("relog/roomContent/salon/strokes/s1").set(stroke()));
    await assertSucceeds(db.ref("relog/roomContent/salon/strokes/s1").update({ pts: "10,10,20,20,30,30", done: true, end: 5 }));
    await assertSucceeds(db.ref("relog/roomContent/salon/items/t1").set(text()));
    await assertSucceeds(db.ref("relog/roomContent/salon/items/g1").set(gifItem()));
    await assertSucceeds(db.ref("relog/roomContent/salon/items/g9").set({ ...gifItem("https://media.giphy.com/media/abc123/giphy.webp"), sticker: true }));
    await assertSucceeds(db.ref("relog/roomContent/salon/items/t1").update({ x: 100, y: 200 }));
    await assertSucceeds(db.ref("relog/roomContent/salon/cursors/Reindal").set(cursor));
    await assertFails(db.ref("relog/roomContent/autre/strokes/s2").set(stroke())); // pas dans ce salon
  });

  test("refuse l'usurpation, la modification des éléments des autres et les contenus invalides", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    await assertFails(db.ref("relog/roomContent/salon/strokes/s3").set(stroke("Kashiro")));
    await assertFails(db.ref("relog/roomContent/salon/strokes/k1").update({ pts: "1,1" }));
    await assertFails(db.ref("relog/roomContent/salon/items/k2").update({ x: 1 }));
    await assertFails(db.ref("relog/roomContent/salon/items/g2").set(gifItem("https://evil.example/a.gif")));
    const { text: _omit, ...noText } = text();
    await assertFails(db.ref("relog/roomContent/salon/items/t2").set(noText)); // texte sans texte
    await assertFails(db.ref("relog/roomContent/salon/items/t3").set({ ...text(), x: 20000 }));
    await assertFails(db.ref("relog/roomContent/salon/strokes/s4").set({ ...stroke(), width: 500 }));
    await assertFails(db.ref("relog/roomContent/salon/cursors/Kashiro").set({ ...cursor, name: "Kashiro" }));
    await assertFails(db.ref("relog/roomContent/salon/bidon").set({ a: 1 }));
    // Tableau blanc : formes et fond du salon.
    await assertSucceeds(db.ref("relog/roomContent/salon/strokes/f1").set({ ...stroke(), pts: "100,100,900,900", shape: "arrow" }));
    await assertFails(db.ref("relog/roomContent/salon/strokes/f2").set({ ...stroke(), shape: "star" }));
    // Long trait découpé : les segments suivants pointent vers le premier.
    await assertSucceeds(db.ref("relog/roomContent/salon/strokes/g2").set({ ...stroke(), grp: "f1" }));
    await assertFails(db.ref("relog/roomContent/salon/strokes/g3").set({ ...stroke(), grp: 42 }));
    await assertFails(db.ref("relog/roomContent/salon/strokes/g4").set({ ...stroke(), grp: "x".repeat(65) }));
    await assertSucceeds(db.ref("relog/roomContent/salon/board").set("paper"));
    await assertFails(db.ref("relog/roomContent/salon/board").set("rainbow"));
    await assertSucceeds(db.ref("relog/roomContent/salon/strokes/k1").remove()); // gomme : efface aussi le trait d'un autre
  });

  test("un participant peut effacer ce qu'il y a dans le salon ; le contenu est public en lecture", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    await assertSucceeds(db.ref().update({ "relog/roomContent/salon/strokes/k1": null, "relog/roomContent/salon/items/k2": null }));
    await assertSucceeds(anon().ref("relog/roomContent/salon").get());
    await assertFails(anon().ref("relog/roomContent/salon/strokes/z").set(stroke()));
    await assertFails(as("s", STRANGER).ref("relog/roomContent/salon/strokes/z").set(stroke()));
  });
});

describe("watch-party", () => {
  const TS = { ".sv": "timestamp" };
  const video = (over = {}) => ({ videoId: "dQw4w9WgXcQ", by: "Reindal", state: "playing", position: 0, updatedAt: TS, cell: 4, width: 720, ...over });

  beforeEach(() =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.database().ref("relog/rooms/salon").set({ name: "Débat", by: "Kashiro", createdAt: 1 });
    }),
  );

  test("un participant lance, met en pause et arrête la vidéo du salon", async () => {
    const db = as("r", REINDAL);
    await assertFails(db.ref("relog/roomContent/salon/video").set(video())); // pas encore dans le salon
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    await assertSucceeds(db.ref("relog/roomContent/salon/video").set(video({ title: "Clip" })));
    await assertSucceeds(db.ref("relog/roomContent/salon/video").update({ state: "paused", position: 42.5, updatedAt: TS }));
    await assertSucceeds(db.ref("relog/roomContent/salon/video").update({ cell: 2, width: 1100 }));
    await assertSucceeds(anon().ref("relog/roomContent/salon/video").get()); // lu par les overlays
    await assertSucceeds(db.ref("relog/roomContent/salon/video").remove());
  });

  test("refuse les identifiants invalides, l'usurpation et les valeurs hors limites", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    await assertFails(db.ref("relog/roomContent/salon/video").set(video({ videoId: "https://evil.example/x" })));
    await assertFails(db.ref("relog/roomContent/salon/video").set(video({ by: "Kashiro" })));
    await assertFails(db.ref("relog/roomContent/salon/video").set(video({ state: "rewind" })));
    await assertFails(db.ref("relog/roomContent/salon/video").set(video({ width: 5000 })));
    await assertFails(db.ref("relog/roomContent/salon/video").set(video({ extra: 1 })));
    await assertFails(anon().ref("relog/roomContent/salon/video").set(video()));
  });

  test("accepte Twitch (VOD, clip) et les fichiers vidéo des hébergeurs connus, avec un style", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    const ref = db.ref("relog/roomContent/salon/video");
    await assertSucceeds(ref.set(video({ source: "youtube", style: "kos", width: 1920 })));
    await assertSucceeds(ref.set(video({ source: "twitch-vod", videoId: "2213456789", style: "plain" })));
    await assertSucceeds(ref.set(video({ source: "twitch-clip", videoId: "FunnyClipSlug-abc123" })));
    await assertSucceeds(ref.set(video({ source: "file", videoId: "https://video.twimg.com/ext_tw_video/1/pu/vid/1280x720/a.mp4?tag=12" })));
    await assertSucceeds(ref.update({ style: "kos" }));
    await assertFails(ref.update({ style: "neon" }));
    await assertFails(ref.set(video({ source: "file", videoId: "https://evil.example/a.mp4" })));
    await assertFails(ref.set(video({ source: "twitch-vod", videoId: "dQw4w9WgXcQ" })));
    await assertFails(ref.set(video({ source: "vimeo" })));
    // Changer la source sans changer l'identifiant ne passe pas.
    await assertSucceeds(ref.set(video()));
    await assertFails(ref.update({ source: "file" }));
  });

  test("chacun règle le volume de la vidéo sur son propre stream", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/overlay/Reindal/videoVolume").set(35));
    await assertFails(db.ref("relog/overlay/Reindal/videoVolume").set(150));
    await assertFails(db.ref("relog/overlay/Titou/videoVolume").set(10));
  });
});

describe("watch-party séparée du salon", () => {
  const TS = { ".sv": "timestamp" };
  const video = (over = {}) => ({ videoId: "dQw4w9WgXcQ", by: "Reindal", state: "playing", position: 0, updatedAt: TS, cell: 4, width: 720, ...over });

  beforeEach(() =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.database().ref("relog/parties/soiree").set({ name: "Soirée film", by: "Kashiro", createdAt: 1 });
    }),
  );

  test("créer une watch-party, la rejoindre, lancer et piloter la vidéo", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/parties/neuve").set({ name: "Neuve", by: "Reindal", createdAt: TS }));
    await assertFails(db.ref("relog/parties/fausse").set({ name: "Fausse", by: "Kashiro", createdAt: TS }));
    await assertFails(db.ref("relog/partyContent/soiree/video").set(video())); // pas encore dedans
    await assertFails(db.ref("relog/overlay/Reindal/party").set("inexistante"));
    await assertSucceeds(db.ref("relog/overlay/Reindal/party").set("soiree"));
    await assertSucceeds(db.ref("relog/partyContent/soiree/video").set(video()));
    await assertSucceeds(db.ref("relog/partyContent/soiree/video").update({ state: "paused", position: 12, updatedAt: TS }));
    await assertFails(db.ref("relog/partyContent/soiree/video").set(video({ by: "Kashiro" })));
    await assertFails(db.ref("relog/partyContent/soiree/autre").set({ a: 1 }));
    await assertSucceeds(anon().ref("relog/partyContent/soiree/video").get()); // overlays et spectateurs
    await assertFails(anon().ref("relog/partyContent/soiree/video").set(video()));
    await assertSucceeds(db.ref("relog/partyContent/soiree/video").remove());
    await assertFails(db.ref("relog/parties/soiree").remove()); // créée par Kashiro
    await assertSucceeds(db.ref().update({ "relog/parties/neuve": null, "relog/partyContent/neuve": null }));
  });

  test("un membre du salon y attache une watch-party existante (ou la détache)", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref("relog/rooms/salon").set({ name: "Débat", by: "Kashiro", createdAt: 1 }));
    const db = as("r", REINDAL);
    await assertFails(db.ref("relog/roomContent/salon/party").set("soiree")); // pas dans le salon
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    await assertSucceeds(db.ref("relog/roomContent/salon/party").set("soiree"));
    await assertFails(db.ref("relog/roomContent/salon/party").set("inexistante"));
    await assertSucceeds(anon().ref("relog/roomContent/salon/party").get());
    await assertSucceeds(db.ref("relog/roomContent/salon/party").remove());
  });
});

describe("partage d'écran dans un salon", () => {
  const TS = { ".sv": "timestamp" };
  beforeEach(() =>
    env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.database().ref("relog/rooms/salon").set({ name: "Débat", by: "Kashiro", createdAt: 1 });
    }),
  );

  test("un membre du salon partage, un autre demande à voir, l'échange WebRTC passe", async () => {
    const db = as("r", REINDAL);
    await assertFails(db.ref("relog/roomContent/salon/screen").set({ by: "Reindal", startedAt: TS })); // pas dans le salon
    await assertSucceeds(db.ref("relog/overlay/Reindal/room").set("salon"));
    await assertSucceeds(db.ref("relog/roomContent/salon/screen").set({ by: "Reindal", startedAt: TS }));
    await assertFails(db.ref("relog/roomContent/salon/screen").set({ by: "Titou", startedAt: TS })); // usurpation
    await assertSucceeds(db.ref("relog/roomContent/salon/rtc/Kashiro").update({ req: TS, sharer: "Reindal", offer: "v=0 offre" }));
    await assertFails(db.ref("relog/roomContent/salon/rtc/Kashiro/offer").set("x".repeat(40000)));
    await assertFails(db.ref("relog/roomContent/salon/rtc/Kashiro/bidon").set(1));
    await assertFails(anon().ref("relog/roomContent/salon/rtc/Kashiro/answer").set("v=0"));
    // Overlay OBS (sans compte) : seulement sous "obs_…", et si le partage est ouvert aux streams.
    const obs = anon().ref("relog/roomContent/salon/rtc/obs_abc");
    await assertFails(obs.set({ req: TS, sharer: "Reindal" }));
    await assertSucceeds(db.ref("relog/roomContent/salon/screen/stream").set(true));
    await assertFails(db.ref("relog/roomContent/salon/screen/stream").set("oui"));
    await assertFails(anon().ref("relog/roomContent/salon/screen/stream").set(true));
    await assertSucceeds(obs.set({ req: TS, sharer: "Reindal" }));
    await assertFails(obs.set({ req: TS, sharer: "Titou" }));
    await assertFails(obs.child("offer").set("v=0 pirate"));
    await assertSucceeds(db.ref("relog/roomContent/salon/rtc/obs_abc/offer").set("v=0 offre"));
    await assertSucceeds(obs.child("answer").set("v=0 réponse"));
    await assertSucceeds(obs.remove());
    await assertSucceeds(db.ref("relog/roomContent/salon/screen/stream").set(false));
    await assertFails(obs.set({ req: TS, sharer: "Reindal" }));
    await assertSucceeds(db.ref("relog/roomContent/salon/screen").remove());
  });
});

describe("compte et préférences", () => {
  test("outils allumés : réglés par le membre, lisibles par l'overlay sans compte", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/prefs/Reindal/tools").set({ gif: true, knet: false }));
    await assertFails(db.ref("relog/prefs/Reindal/tools/bidon").set(true));
    await assertFails(db.ref("relog/prefs/Reindal/tools/gif").set("oui"));
    await assertFails(db.ref("relog/prefs/Reindal/tools").set(true));
    await assertFails(db.ref("relog/prefs/Titou/tools/gif").set(true));
    await assertSucceeds(anon().ref("relog/prefs/Reindal/tools").get());
  });

  test("style du compte : 9 styles, lisible par l'overlay sans compte, le reste des prefs reste privé", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/prefs/Reindal/theme").set("sobre"));
    await assertSucceeds(db.ref("relog/prefs/Reindal/theme").set("cozy"));
    await assertFails(db.ref("relog/prefs/Reindal/theme").set("bd"));
    await assertFails(db.ref("relog/prefs/Titou/theme").set("sobre"));
    await assertSucceeds(anon().ref("relog/prefs/Reindal/theme").get());
    await assertFails(anon().ref("relog/prefs/Reindal/sound").get());
    await assertFails(anon().ref("relog/prefs/Reindal").get());
  });

  test("chacun règle ses préférences et son nom / sa couleur, pas ceux des autres", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/prefs/Reindal").set({ theme: "terminal", sound: true, boot: false, motion: "reduced" }));
    await assertSucceeds(db.ref("relog/prefs/Reindal").get());
    await assertFails(db.ref("relog/prefs/Reindal/theme").set("rose"));
    await assertFails(db.ref("relog/prefs/Reindal/bidon").set(1));
    await assertFails(db.ref("relog/prefs/Titou").set({ theme: "holo" }));
    await assertFails(db.ref("relog/prefs/Titou").get());
    await assertFails(anon().ref("relog/prefs/Reindal").get());
    await assertSucceeds(db.ref("registry/users/Reindal/name").set("Reindal le Grand"));
    await assertSucceeds(db.ref("registry/users/Reindal/color").set("#ff00aa"));
    await assertFails(db.ref("registry/users/Reindal/color").set("rouge"));
    await assertFails(db.ref("registry/users/Reindal/name").set(""));
    await assertFails(db.ref("registry/users/Titou/name").set("Pirate"));
    await assertFails(db.ref("registry/users/Titou/currentMode").set("idle")); // pas le module des autres
  });
});

describe("protocoles (automatisations) et scène", () => {
  test("chacun gère ses protocoles en privé ; sa scène est lue par son overlay", async () => {
    const TS = { ".sv": "timestamp" };
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/protocols/Reindal/p1").set({ name: "Cookie TTS", steps: [{ type: "speak" }] }));
    await assertSucceeds(db.ref("relog/protocols/Reindal").get());
    await assertFails(db.ref("relog/protocols/Titou/p1").set({ name: "x" }));
    await assertFails(anon().ref("relog/protocols/Reindal").get());
    await assertSucceeds(db.ref("relog/stage/Reindal").set({ seq: 1, phase: "in", ts: TS, avatar: "cookie-sub", x: 67, y: 790, scale: 0.55, smoke: true, flip: true }));
    await assertSucceeds(db.ref("relog/stage/Reindal").update({ phase: "speak", text: "salut", who: "viewer", caption: true }));
    await assertFails(db.ref("relog/stage/Reindal").update({ phase: "danse" }));
    await assertFails(db.ref("relog/stage/Reindal").update({ flip: "oui" }));
    // Timeline (studio et mode simple traduit) : copie de la timeline, reprise, pause voix.
    const tl = { length: 3000, layers: [{ id: "l0", kind: "avatar", src: "cookie-sub", width: 700, keys: [{ t: 0, x: 400, y: 900, scale: 1, rot: 0, opacity: 1, ease: "back" }] }], actions: [{ id: "a0", t: 900, type: "speak", text: "{message}" }] };
    await assertSucceeds(db.ref("relog/stage/Reindal").set({ seq: 2, phase: "timeline", ts: TS, tl, seg: { from: 0, at: TS }, hold: false }));
    await assertSucceeds(db.ref("relog/stage/Reindal").update({ hold: true, seg: { from: 900, at: TS }, text: "salut", who: "viewer", caption: true }));
    await assertFails(db.ref("relog/stage/Reindal").update({ seg: { from: "début", at: TS } }));
    await assertFails(db.ref("relog/stage/Reindal").update({ seg: { from: 0 } }));
    await assertFails(db.ref("relog/stage/Reindal").update({ hold: "oui" }));
    // Médias (images/GIF des protocoles) : lecture publique, écriture par le membre seulement.
    const img = { name: "multikill", type: "image/gif", w: 400, h: 300, data: "data:image/gif;base64,R0lGODlh" };
    await assertSucceeds(db.ref("relog/media/Reindal/m1").set(img));
    await assertSucceeds(db.ref("relog/mediaIndex/Reindal/m1").set({ name: "multikill", type: "image/gif", w: 400, h: 300, size: 1200 }));
    await assertSucceeds(anon().ref("relog/media/Reindal/m1").get());
    await assertSucceeds(anon().ref("relog/mediaIndex/Reindal").get());
    await assertFails(db.ref("relog/media/Titou/m1").set(img));
    await assertFails(anon().ref("relog/media/Reindal/m2").set(img));
    await assertFails(db.ref("relog/media/Reindal/m2").set({ ...img, type: "text/html" }));
    await assertFails(db.ref("relog/media/Reindal/m2").set({ ...img, data: "javascript:alert(1)" }));
    await assertFails(db.ref("relog/media/Reindal/m2").set({ ...img, data: "data:image/gif;base64," + "A".repeat(2900001) }));
    await assertFails(db.ref("relog/mediaIndex/Reindal/m2").set({ name: "x", type: "image/png", w: 1, h: 1, size: 3000000 }));
    await assertSucceeds(db.ref("relog/media/Reindal/m1").remove());
    await assertFails(db.ref("relog/stage/Titou").set({ seq: 1, phase: "in", ts: TS }));
    await assertSucceeds(anon().ref("relog/stage/Reindal").get());
    await assertSucceeds(db.ref("registry/users/Reindal/twitch").set("reindal_test"));
    await assertFails(db.ref("registry/users/Reindal/twitch").set("Pas Une Chaîne!"));
  });
});

describe("Bureau K-OS", () => {
  const TS = { ".sv": "timestamp" };
  test("le membre règle son bureau ; sa source OBS le lit sans compte", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(
      db.ref("relog/desk/Reindal").set({
        layout: "game",
        titles: { game: "POKEMMO.EXE", cam: "CAM.FEED", chat: "CHAT.LOG" },
        show: { chat: true, taskbar: true },
        alerts: true,
        intensity: "normal",
        auto: { on: false, every: 15 },
      }),
    );
    await assertSucceeds(db.ref("relog/desk/Reindal").update({ layout: "focus", intensity: "reduced", "titles/game": "JEU.EXE", "auto/on": true }));
    await assertSucceeds(db.ref("relog/desk/Reindal/event").set({ seq: 1, kind: "bluescreen", at: TS }));
    await assertSucceeds(db.ref("relog/desk/Reindal/event").set({ seq: 2, kind: "slide", text: "cam", at: TS }));
    await assertSucceeds(db.ref("relog/desk/Reindal/event").set({ seq: 3, kind: "test", text: "raid", at: TS }));
    await assertSucceeds(anon().ref("relog/desk/Reindal").get());
  });
  test("refuse les valeurs inconnues, les champs en trop et le bureau des autres", async () => {
    const db = as("r", REINDAL);
    await assertFails(db.ref("relog/desk/Reindal/layout").set("plein-ecran"));
    await assertFails(db.ref("relog/desk/Reindal/intensity").set("max"));
    await assertFails(db.ref("relog/desk/Reindal/titles/game").set("x".repeat(33)));
    await assertFails(db.ref("relog/desk/Reindal/titles/game").set(""));
    await assertFails(db.ref("relog/desk/Reindal/titles/virus").set("VIRUS.EXE"));
    await assertFails(db.ref("relog/desk/Reindal/show/chat").set("oui"));
    await assertFails(db.ref("relog/desk/Reindal/auto/every").set(0));
    await assertFails(db.ref("relog/desk/Reindal/auto/every").set(500));
    await assertFails(db.ref("relog/desk/Reindal/pirate").set(true));
    await assertFails(db.ref("relog/desk/Reindal/event").set({ seq: 4, kind: "format_c", at: TS }));
    await assertFails(db.ref("relog/desk/Reindal/event").set({ seq: 4, kind: "virus" }));
    await assertFails(db.ref("relog/desk/Reindal/event").set({ seq: 4, kind: "virus", at: Date.now() + 3600000 }));
    await assertFails(db.ref("relog/desk/Reindal/event").set({ seq: 4, kind: "virus", at: TS, extra: 1 }));
    await assertFails(db.ref("relog/desk/Titou/layout").set("game"));
    await assertFails(anon().ref("relog/desk/Reindal/layout").set("game"));
    await assertFails(as("x", STRANGER).ref("relog/desk/Reindal/event").set({ seq: 9, kind: "bluescreen", at: TS }));
  });
});

describe("Barre K-OS", () => {
  const TS = { ".sv": "timestamp" };
  test("le membre règle sa barre ; sa source OBS la lit sans compte", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(
      db.ref("relog/barre/Reindal").set({
        current: { name: "Just Chatting", from: "twitch" },
        next: { n00: { name: "Lost Ark" }, n01: { name: "Game" } },
        intensity: "normal",
        rewards: { fakead: "abc" },
      }),
    );
    await assertSucceeds(db.ref("relog/barre/Reindal/event").set({ seq: 1, kind: "bug", text: "popups", user: "Agent", at: TS }));
    await assertSucceeds(db.ref("relog/barre/Reindal/event").set({ seq: 2, kind: "test", text: "raid", at: TS }));
    await assertSucceeds(db.ref("relog/barre/Reindal").update({ next: null, "current/from": "dock" }));
    for (const bug of ["fakead", "popups", "crash", "projectile", "ecranbleu", "scan"]) await assertSucceeds(db.ref(`relog/barre/Reindal/rewards/${bug}`).set("abc"));
    await assertSucceeds(anon().ref("relog/barre/Reindal").get());
  });
  const fault = (over = {}) => ({ kind: "popup", attack: "b1", user: "Bob", at: TS, n: 0, ...over });
  test("pannes et Défense : le membre les écrit, sa source les lit", async () => {
    const db = as("r", REINDAL);
    const many = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`faults/f0${i}`, fault({ n: i })]));
    await assertSucceeds(db.ref("relog/barre/Reindal").update({ event: { seq: 1, kind: "bug", text: "popups", user: "Bob", at: TS }, ...many }));
    await assertSucceeds(db.ref("relog/barre/Reindal/faults/f19").set(fault({ kind: "captcha", n: 11 })));
    await assertSucceeds(anon().ref("relog/barre/Reindal/faults").get());
    await assertSucceeds(db.ref("relog/barre/Reindal/faults/f00").remove());
    await assertSucceeds(db.ref("relog/barre/Reindal/faults").remove());
    await assertSucceeds(db.ref("relog/barre/Reindal/defense/seen").set(TS));
    await assertSucceeds(db.ref("relog/barre/Reindal/rewards/captcha").set("abc"));
  });
  const intrusion = (over = {}) => ({ user: "Bob", login: "bob", until: Date.now() + 90000, ...over });
  test("intrusion : le membre la mène de bout en bout, sa source la lit", async () => {
    const db = as("r", REINDAL);
    const barre = db.ref("relog/barre/Reindal");
    await assertSucceeds(barre.update({ event: { seq: 1, kind: "bug", text: "intrusion", user: "Bob", at: TS }, intrusion: intrusion() }));
    for (const [i, bug] of ["popups", "captcha", "scan", "ecranbleu"].entries())
      await assertSucceeds(barre.update({ event: { seq: 2 + i, kind: "hack", text: bug, user: "Bob", at: TS }, [`intrusion/attacks/a${i}`]: { bug, seq: 2 + i, at: TS }, [`faults/f0${i}`]: fault() }));
    await assertSucceeds(barre.update({ "intrusion/fullAt": TS }));
    await assertSucceeds(barre.update({ "intrusion/result": "pirate", "intrusion/endedAt": TS }));
    await assertSucceeds(anon().ref("relog/barre/Reindal/intrusion").get());
    await assertSucceeds(barre.update({ intrusion: null, faults: null }));
    await assertSucceeds(barre.update({ event: { seq: 9, kind: "info", text: "injoignable", user: "Bob", at: TS } }));
    await assertSucceeds(db.ref("relog/barre/Reindal/rewards/intrusion").set("abc"));
  });
  test("intrusion : refuse les inconnus et les valeurs fausses", async () => {
    const db = as("r", REINDAL);
    for (const who of [anon(), as("x", STRANGER)]) await assertFails(who.ref("relog/barre/Reindal/intrusion").set(intrusion()));
    for (const bad of [{ until: Date.now() + 200000 }, { pirate: 1 }, { user: "x".repeat(41) }, { login: "x".repeat(41) }, { login: null }]) await assertFails(db.ref("relog/barre/Reindal/intrusion").set(intrusion(bad)));
    await assertSucceeds(db.ref("relog/barre/Reindal/intrusion").set(intrusion()));
    const ok = { bug: "scan", seq: 1, at: TS };
    await assertFails(db.ref("relog/barre/Reindal/intrusion/attacks/a4").set(ok));
    for (const bad of [{ bug: "intrusion" }, { bug: "virus" }, { seq: null }, { at: Date.now() + 3600000 }, { pirate: 1 }]) await assertFails(db.ref("relog/barre/Reindal/intrusion/attacks/a0").set({ ...ok, ...bad }));
    await assertFails(db.ref("relog/barre/Reindal/intrusion/result").set("chat"));
  });
  test("intrusion effacée : une commande en retard ne recrée rien", async () => {
    const db = as("r", REINDAL);
    const barre = db.ref("relog/barre/Reindal");
    await assertSucceeds(barre.update({ intrusion: null, faults: null }));
    await assertFails(barre.update({ "intrusion/attacks/a0": { bug: "captcha", seq: 1, at: TS }, "faults/f00": fault({ kind: "captcha" }) }));
    await assertFails(barre.update({ "intrusion/fullAt": TS }));
    await assertFails(barre.update({ "intrusion/result": "kashiro", "intrusion/endedAt": TS }));
    const snap = await db.ref("relog/barre/Reindal/faults").get();
    if (snap.exists()) throw new Error("une panne a été créée");
  });
  test("pannes : le petit texte d'un viewer, copié avec sa création", async () => {
    const at = (id = "f00") => as("r", REINDAL).ref(`relog/barre/Reindal/faults/${id}`);
    const c = "cabcdefghij";
    const petit = { type: "popup", text: "Coucou", by: "Bob" };
    const q = { type: "captcha", text: "Que mange un virus ?", choices: ["a", "b", "c"], good: 1, by: "Bob" };
    await assertSucceeds(at().set(fault({ c, petit })));
    await assertSucceeds(at("f01").set(fault({ kind: "captcha", c, petit: q })));
    await assertSucceeds(anon().ref("relog/barre/Reindal/faults").get());
    for (const bad of [{ c }, { petit }, { c: "x", petit }, { c, petit: { ...petit, by: null } }, { c, petit: q }, { kind: "bouton", c, petit }, { kind: "captcha", c, petit: { ...q, good: null } }, { c, petit: { ...petit, text: "x".repeat(81) } }, { c, petit: { ...petit, more: ["a"] } }]) await assertFails(at("f02").set(fault(bad)));
    await assertFails(as("x", STRANGER).ref("relog/barre/Reindal/faults/f02").set(fault({ c, petit })));
  });
  test("pannes : refuse les inconnus, les places en trop et les valeurs fausses", async () => {
    const db = as("r", REINDAL);
    for (const who of [anon(), as("x", STRANGER)]) {
      await assertFails(who.ref("relog/barre/Reindal/faults/f00").set(fault()));
      await assertFails(who.ref("relog/barre/Reindal/defense/seen").set(TS));
    }
    await assertFails(db.ref("relog/barre/Titou/faults/f00").set(fault()));
    for (const id of ["f20", "f1", "f001", "pirate"]) await assertFails(db.ref(`relog/barre/Reindal/faults/${id}`).set(fault()));
    const { n: _n, ...partial } = fault();
    const bad = [partial, { n: 1 }, fault({ kind: "virus" }), fault({ at: Date.now() + 3600000 }), fault({ n: -1 }), fault({ n: 1.5 }), fault({ n: 100 }), fault({ user: "x".repeat(41) }), fault({ attack: "x".repeat(41) }), fault({ pirate: 1 })];
    for (const v of bad) await assertFails(db.ref("relog/barre/Reindal/faults/f00").set(v));
    await assertFails(db.ref("relog/barre/Reindal/defense/seen").set(Date.now() + 3600000));
    await assertFails(db.ref("relog/barre/Reindal/defense/pirate").set(1));
  });
  test("bugs v2 : fins, effets, son et pannes minutées", async () => {
    const db = as("r", REINDAL);
    const at = (p) => db.ref(`relog/barre/Reindal/${p}`);
    const now = Date.now();
    await assertSucceeds(at("rewards/maj").set("abc"));
    await assertSucceeds(at("event").set({ seq: 20, kind: "bug", text: "maj", user: "Bob", at: TS, variant: 4 }));
    await assertSucceeds(at("effets/patch").set({ n: 4, from: now + 12500, until: now + 72500 }));
    await assertSucceeds(at("effets/travers").set({ from: now, until: now + 30000 }));
    await assertSucceeds(at("effets/restes").set({ n: 10, user: "Bob", until: now + 30000 }));
    await assertSucceeds(at("effets").set({ stop: TS }));
    await assertSucceeds(at("son").set({ on: true, volume: 50, bugs: { scan: 0, maj: 100 } }));
    await assertSucceeds(at("faults/f00").set(fault({ until: now + 16100, ko: true })));
    await assertSucceeds(at("faults/f01").set(fault({ kind: "bouton", from: now + 5000, until: now + 20000 })));
    await assertSucceeds(at("intrusion").set(intrusion()));
    await assertSucceeds(at("intrusion/attacks/a0").set({ bug: "maj", seq: 1, at: TS }));
    await assertSucceeds(anon().ref("relog/barre/Reindal/effets").get());
    await assertSucceeds(anon().ref("relog/barre/Reindal/son").get());
  });
  test("bugs v2 : refuse les valeurs hors bornes et les autres personnes", async () => {
    const db = as("r", REINDAL);
    const now = Date.now();
    const ev = { seq: 21, kind: "bug", text: "maj", at: TS };
    const span = { from: now, until: now + 30000 };
    const bad = {
      event: [{ ...ev, variant: 10 }, { ...ev, variant: 1.5 }, { ...ev, variant: -1 }],
      "effets/patch": [{ n: 5, ...span }, { n: 1, from: now }, { n: 1, from: now, until: now + 200000 }, { n: 1, ...span, pirate: 1 }],
      "effets/travers": [{ from: now }, { from: now, until: now + 200000 }],
      "effets/restes": [{ n: 11, user: "Bob", until: now }, { n: 0, user: "Bob", until: now }, { n: 1, user: "x".repeat(41), until: now }],
      "effets/stop": [now + 3600000],
      "effets/pirate": [true],
      "son/on": ["oui"],
      "son/volume": [101, -1, 5.5],
      "son/bugs/virus": [5],
      "son/bugs/scan": [101],
      "son/pirate": [1],
      "faults/f00": [fault({ ko: false }), fault({ until: now + 200000 }), fault({ from: now + 200000 })],
    };
    for (const [path, values] of Object.entries(bad)) for (const v of values) await assertFails(db.ref(`relog/barre/Reindal/${path}`).set(v));
    for (const who of [anon(), as("x", STRANGER)]) {
      await assertFails(who.ref("relog/barre/Reindal/effets/travers").set(span));
      await assertFails(who.ref("relog/barre/Reindal/son/volume").set(5));
    }
    await assertFails(db.ref("relog/barre/Titou/son/volume").set(5));
  });
  test("surcharge et corruption : épreuve, bouclier, fusible et bords", async () => {
    const db = as("r", REINDAL);
    const at = (p) => db.ref(`relog/barre/Reindal/${p}`);
    const now = Date.now();
    const epreuve = { kind: "corruption", seq: 30, user: "Bob", login: "bob", at: TS, from: now + 4000, until: now + 19000, crans: 0, last: 0 };
    for (const bug of ["surcharge", "corruption"]) {
      await assertSucceeds(at(`rewards/${bug}`).set("abc"));
      await assertSucceeds(at(`son/bugs/${bug}`).set(80));
    }
    await assertSucceeds(at("").update({ event: { seq: 30, kind: "bug", text: "corruption", user: "Bob", at: TS, variant: 0, double: true }, epreuve }));
    await assertSucceeds(at("epreuve").set({ ...epreuve, crans: 6, last: now, result: "gagne", endedAt: now }));
    await assertSucceeds(at("").update({ "epreuve/result": "perdu", "epreuve/endedAt": TS, "effets/fusible": { from: now, until: now + 30000 }, "effets/bords": { from: now, until: now + 60000, user: "Bob" } }));
    await assertSucceeds(at("effets/boucliers/b4").set({ user: "Bob", login: "bob", until: now + 4 * 3600000 }));
    await assertSucceeds(at("effets/patch").set({ n: 4, from: now + 12500, until: now + 132500 }));
    await assertSucceeds(anon().ref("relog/barre/Reindal/epreuve").get());
    const bad = {
      "epreuve": [{ kind: "scan" }, { crans: 7 }, { crans: 1.5 }, { crans: -1 }, { user: "x".repeat(41) }, { login: "" }, { until: now + 200000 }, { until: null }, { at: now + 3600000 }, { last: now + 3600000 }, { result: "nul" }, { endedAt: now + 3600000 }, { pirate: 1 }].map((x) => ({ ...epreuve, ...x })),
      "event/double": [false, "oui"],
      "effets/fusible": [{ from: now }, { from: now, until: now + 200000 }, { from: now, until: now, pirate: 1 }],
      "effets/bords": [{ from: now, until: now }, { from: now, until: now + 200000, user: "Bob" }, { from: now, until: now, user: "x".repeat(41) }],
      "effets/boucliers/b5": [{ user: "Bob", login: "bob", until: now }],
      "effets/boucliers/b0": [{ user: "Bob", login: "", until: now }, { user: "Bob", login: "bob", until: now + 5 * 3600000 }, { user: "Bob", login: "bob", until: now, pirate: 1 }],
    };
    for (const [path, values] of Object.entries(bad)) for (const v of values) await assertFails(at(path).set(v));
    for (const who of [anon(), as("x", STRANGER)]) {
      await assertFails(who.ref("relog/barre/Reindal/epreuve").set(epreuve));
      await assertFails(who.ref("relog/barre/Reindal/effets/boucliers/b0").remove());
    }
    // Effacée par « Tout arrêter » : un résultat en retard ne la recrée pas.
    await assertSucceeds(at("epreuve").remove());
    await assertFails(at("").update({ "epreuve/result": "perdu", "epreuve/endedAt": TS }));
  });
  test("refuse les valeurs inconnues, les champs en trop et la barre des autres", async () => {
    const db = as("r", REINDAL);
    await assertFails(db.ref("relog/barre/Reindal/current").set({ name: "x", from: "chat" }));
    await assertFails(db.ref("relog/barre/Reindal/current").set({ name: "x".repeat(41), from: "dock" }));
    await assertFails(db.ref("relog/barre/Reindal/next/n00/name").set(""));
    await assertFails(db.ref("relog/barre/Reindal/next/n00").set({ name: "ok", pirate: 1 }));
    await assertFails(db.ref("relog/barre/Reindal/intensity").set("max"));
    await assertFails(db.ref("relog/barre/Reindal/rewards/virus").set("abc"));
    for (const bug of ["projectile", "ecranbleu", "scan"]) await assertFails(db.ref(`relog/barre/Reindal/rewards/${bug}`).set("x".repeat(65)));
    await assertFails(db.ref("relog/barre/Reindal/event").set({ seq: 3, kind: "bug", text: "popups" }));
    await assertFails(db.ref("relog/barre/Reindal/event").set({ seq: 3, kind: "format", text: "x", at: TS }));
    await assertFails(db.ref("relog/barre/Reindal/event").set({ seq: 3, kind: "bug", text: "x", at: Date.now() + 3600000 }));
    await assertFails(db.ref("relog/barre/Reindal/pirate").set(true));
    await assertFails(db.ref("relog/barre/Titou/intensity").set("normal"));
    await assertFails(anon().ref("relog/barre/Reindal/intensity").set("normal"));
    await assertFails(as("x", STRANGER).ref("relog/barre/Reindal/event").set({ seq: 9, kind: "bug", text: "crash", at: TS }));
  });
});

describe("lien d'invitation (nouveau streamer)", () => {
  const FRIEND = { email: "Nouvel.Ami@gmail.com", email_verified: true };
  const FKEY = "nouvel,ami@gmail,com";
  const TS = { ".sv": "timestamp" };
  const code = (over = {}) => ({ createdAt: 1, expiresAt: Date.now() + 86400000, by: "kashiro@gmail,com", ...over });
  const claim = (c, actorId, key = FKEY, email = "nouvel.ami@gmail.com") => ({
    [`auth/inviteCodes/${c}/usedBy`]: key,
    [`auth/inviteCodes/${c}/usedAt`]: TS,
    [`auth/inviteCodes/${c}/actorId`]: actorId,
    [`auth/invites/${key}`]: { actorId, email, invitedAt: TS, code: c },
    [`registry/users/${actorId}`]: { id: actorId, name: "Nouvel Ami", color: "#33ccff", currentMode: "idle", status: "offline", twitch: "nouvel_ami" },
  });
  const seed = (codes) => env.withSecurityRulesDisabled((ctx) => ctx.database().ref("auth/inviteCodes").set(codes));

  test("le propriétaire crée, liste et révoque des liens ; personne d'autre", async () => {
    const k = as("k", OWNER);
    await assertSucceeds(k.ref("auth/inviteCodes/abc123").set(code({ note: "Pour Lili" })));
    await assertSucceeds(k.ref("auth/inviteCodes").get());
    await assertSucceeds(k.ref("auth/inviteCodes/abc123/revoked").set(true));
    await assertSucceeds(k.ref("auth/inviteCodes/abc123").remove());
    await assertFails(as("r", REINDAL).ref("auth/inviteCodes/zzz").set(code()));
    await assertFails(as("r", REINDAL).ref("auth/inviteCodes").get());
    await assertFails(as("s", STRANGER).ref("auth/inviteCodes/zzz").set(code()));
  });

  test("un ami connecté utilise un lien valide et devient membre en une fois", async () => {
    await seed({ abc123: code() });
    const f = as("f", FRIEND);
    await assertSucceeds(f.ref("auth/inviteCodes/abc123").get());
    await assertSucceeds(f.ref().update(claim("abc123", "nouvel_ami")));
    await assertSucceeds(f.ref("registry/users/nouvel_ami/name").set("Ami"));
    // Lien déjà utilisé : un deuxième compte ne peut plus s'en servir.
    await assertFails(as("s", STRANGER).ref().update(claim("abc123", "intrus", "inconnu@gmail,com", "inconnu@gmail.com")));
  });

  test("refuse les liens expirés, révoqués ou inexistants", async () => {
    await seed({ old: code({ expiresAt: 1000 }), rev: code({ revoked: true }) });
    const f = as("f", FRIEND);
    await assertFails(f.ref().update(claim("old", "nouvel_ami")));
    await assertFails(f.ref().update(claim("rev", "nouvel_ami")));
    await assertFails(f.ref().update(claim("nope", "nouvel_ami")));
  });

  test("impossible de prendre la place d'un membre existant ou de tricher", async () => {
    await seed({ abc123: code() });
    const f = as("f", FRIEND);
    await assertFails(f.ref().update(claim("abc123", "Reindal"))); // membre existant
    await assertFails(f.ref().update(claim("abc123", "Kashiro")));
    // Invitation au nom de quelqu'un d'autre.
    await assertFails(f.ref().update(claim("abc123", "ami2", "inconnu@gmail,com", "inconnu@gmail.com")));
    // Invitation sans fiche membre (pointerait vers un id libre sans le créer).
    const c = claim("abc123", "ami3");
    delete c["registry/users/ami3"];
    await assertFails(f.ref().update(c));
    // Fiche membre seule, sans lien.
    await assertFails(f.ref("registry/users/ami4").set({ id: "ami4", name: "x" }));
    // Se donner des permissions.
    const p = claim("abc123", "ami5");
    p["registry/users/ami5"].permissions = { can_control_obs: true };
    await assertFails(f.ref().update(p));
    // Un membre déjà invité ne peut pas se créer un second membre.
    await assertFails(as("r", REINDAL).ref().update(claim("abc123", "reindal2", "reindal,test@gmail,com", "reindal.test@gmail.com")));
    // Et le bon essai passe toujours.
    await assertSucceeds(f.ref().update(claim("abc123", "ami6")));
  });
});

describe("K-NET (réseau du collectif)", () => {
  const TS = { ".sv": "timestamp" };
  const post = (over = {}) => ({ n: 1, ch: "Reindal", user: "Viewer42", login: "viewer42", color: "#ff00aa", text: "le virus #infecte", at: TS, kind: "chat", state: "pending", ...over });

  test("le dock d'un membre publie les messages de SA chaîne ; tout le monde lit", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref("relog/knet/seq").set(1));
    await assertFails(r.ref("relog/knet/seq").set(5)); // +1 seulement
    await assertSucceeds(r.ref("relog/knet/posts/p1").set(post()));
    await assertFails(r.ref("relog/knet/posts/p2").set(post({ ch: "Titou" }))); // pas sa chaîne
    await assertFails(r.ref("relog/knet/posts/p3").set(post({ text: "x".repeat(300) })));
    await assertFails(r.ref("relog/knet/posts/p4").set(post({ kind: "pub" })));
    await assertFails(r.ref("relog/knet/posts/p5").set(post({ hack: 1 })));
    await assertFails(as("s", STRANGER).ref("relog/knet/posts/p6").set(post()));
    await assertFails(anon().ref("relog/knet/posts/p7").set(post()));
    await assertSucceeds(anon().ref("relog/knet/posts").get());
  });

  test("modération : le membre de la chaîne ou le propriétaire valide, épingle, supprime", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref("relog/knet/posts/p1").set({ ...post(), at: 1 }));
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref("relog/knet/posts/p1/state").set("live"));
    await assertSucceeds(r.ref("relog/knet/posts/p1/pinned").set(TS));
    await assertFails(r.ref("relog/knet/posts/p1/ch").set("Kashiro")); // pas de changement de souche
    await assertSucceeds(as("k", OWNER).ref("relog/knet/posts/p1/pinned").remove());
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref("relog/knet/posts/p9").set({ ...post({ ch: "Titou" }), at: 1 }));
    await assertFails(r.ref("relog/knet/posts/p9").remove()); // post d'une autre chaîne
    await assertSucceeds(as("k", OWNER).ref("relog/knet/posts/p9").remove());
    await assertSucceeds(r.ref("relog/knet/posts/p1").remove());
  });

  test("votes : un seul vote par pseudo, compteur +1", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref("relog/knet/posts/p1").set({ ...post({ ch: "Titou" }), at: 1 }));
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref("relog/knet/votes/p1/viewer42").set(true));
    await assertFails(r.ref("relog/knet/votes/p1/viewer42").set(true)); // déjà voté
    await assertSucceeds(r.ref("relog/knet/posts/p1/up").set(1));
    await assertFails(r.ref("relog/knet/posts/p1/up").set(10));
    await assertFails(r.ref("relog/knet/posts/inexistant/up").set(1));
    await assertFails(anon().ref("relog/knet/votes/p1/autre").set(true));
  });

  test("réglages K-NET : chacun les siens", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref("relog/knet/settings/Reindal").set({ validation: true, overlay: true, scope: "all", command: "!knet" }));
    await assertFails(r.ref("relog/knet/settings/Reindal/scope").set("monde"));
    await assertFails(r.ref("relog/knet/settings/Titou/overlay").set(false));
  });
});

describe("disposition de l'overlay", () => {
  test("chacun place ses blocs ; l'overlay lit sans compte", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref("relog/layout/Reindal/principal/knet").set({ x: 1400, y: 90, w: 470, h: 700, s: 1 }));
    await assertSucceeds(r.ref("relog/layout/Reindal/bureau/signal").set({ x: 0, y: 600, w: 1300, h: 400, s: 0.8, hidden: true }));
    await assertFails(r.ref("relog/layout/Reindal/principal/knet").set({ x: 1400, y: 90, w: 5000, h: 700, s: 1 }));
    await assertFails(r.ref("relog/layout/Reindal/principal/knet").set({ x: 1400, y: 90, w: 470, h: 700, s: 1, couleur: "rouge" }));
    await assertFails(r.ref("relog/layout/Reindal/Mauvais Profil/knet").set({ x: 0, y: 0, w: 470, h: 700, s: 1 }));
    await assertFails(r.ref("relog/layout/Titou/principal/knet").set({ x: 0, y: 0, w: 470, h: 700, s: 1 }));
    await assertFails(anon().ref("relog/layout/Reindal/principal/knet").set({ x: 0, y: 0, w: 470, h: 700, s: 1 }));
    await assertSucceeds(anon().ref("relog/layout/Reindal/principal").get());
  });
});

describe("Console agent (viewers anonymes)", () => {
  const TS = { ".sv": "timestamp" };
  const C = "relog/console/Reindal";
  const agent = (uid) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).database();
  const mission = (extra = {}) => ({ id: "m1abcdef", type: "vote", state: "live", title: "Quel Pokémon sacrifier ?", options: ["Rattata", "Roucool", "Chenipan"], startedAt: TS, ...extra });
  const launch = (extra) => as("r", REINDAL).ref(C).update({ mission: mission(extra), secret: { mid: "m1abcdef", correct: 1, code: "0123" }, results: { mid: "m1abcdef", total: 0 } });

  test("le membre gère sa mission ; l'overlay lit le public, pas le privé", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(launch());
    await assertSucceeds(r.ref(`${C}/display`).set({ qr: true, panel: true, pos: "br" }));
    await assertSucceeds(r.ref(`${C}/results`).set({ mid: "m1abcdef", total: 3, counts: { 0: 1, 1: 2 } }));
    await assertSucceeds(r.ref(`${C}/board`).set([{ name: "Ana", num: 451, pts: 120 }]));
    await assertSucceeds(r.ref(`${C}/mission`).update({ state: "closed", correct: 1 }));
    await assertFails(r.ref(`${C}/mission`).update({ state: "pause" }));
    await assertFails(r.ref(`${C}/mission`).update({ title: "x".repeat(121) }));
    await assertFails(r.ref(`${C}/mission`).update({ options: { 6: "septième" } }));
    await assertFails(r.ref(`${C}/mission`).update({ code: "0126" }));
    await assertFails(r.ref(`${C}/mission`).update({ pirate: true }));
    await assertFails(r.ref(`${C}/display`).update({ pos: "centre" }));
    await assertFails(as("k", OWNER).ref("relog/console/Reindal/mission/title").set("pas ma console"));
    await assertFails(agent("v1").ref(`${C}/mission/state`).set("closed"));
    await assertFails(anon().ref(`${C}/display/qr`).set(false));
    for (const p of ["mission", "display", "results", "board", "nodes", "mood", "taps/m1abcdef"]) await assertSucceeds(anon().ref(`${C}/${p}`).get());
    for (const p of ["secret", "agents", "answers", "guesses", "pts", "banned", ""]) await assertFails(agent("v1").ref(`${C}/${p}`).get());
    await assertSucceeds(r.ref(C).get());
  });

  test("un agent anonyme écrit son pseudo, sa présence et son humeur, rien d'autre", async () => {
    const v = agent("v1");
    await assertSucceeds(v.ref(`${C}/agents/v1`).set({ name: "Zoé", num: 451, at: TS }));
    await assertSucceeds(v.ref(`${C}/agents/v1`).get());
    await assertFails(v.ref(`${C}/agents/v1`).set({ name: "<script>", num: 451, at: TS }));
    await assertFails(v.ref(`${C}/agents/v1`).set({ name: "x".repeat(21), num: 451, at: TS }));
    await assertFails(v.ref(`${C}/agents/v1`).set({ name: "Zoé", num: 12345, at: TS }));
    await assertFails(v.ref(`${C}/agents/v1`).set({ name: "Zoé", num: 451, at: TS, admin: true }));
    await assertFails(v.ref(`${C}/agents/v2`).set({ name: "Usurpé", num: 1, at: TS }));
    await assertFails(v.ref(`${C}/agents/v2`).get());
    await assertSucceeds(v.ref(`${C}/nodes/v1`).set(TS));
    await assertFails(v.ref(`${C}/nodes/v1`).set(1));
    await assertFails(v.ref(`${C}/nodes/v2`).set(TS));
    await assertSucceeds(v.ref(`${C}/mood/v1`).set({ r: 2, at: TS }));
    await assertFails(v.ref(`${C}/mood/v1`).set({ r: 1, at: TS })); // moins d'une seconde après
    await assertFails(agent("v3").ref(`${C}/mood/v3`).set({ r: 7, at: TS }));
    for (const p of ["mission/state", "results/total", "board/0/pts", "pts/v1/m1abcdef", "feedback/m1abcdef/v1", "banned/v2", "secret/code", "display/qr"]) {
      await assertFails(v.ref(`${C}/${p}`).set(p.includes("state") ? "closed" : p.includes("qr") ? false : p.includes("code") ? "0000" : p.includes("feedback") ? "40" : 1));
    }
    await assertFails(anon().ref(`${C}/nodes/v1`).set(TS));
  });

  test("vote secret : réponse anonyme, modifiable, seulement pendant la mission", async () => {
    await launch();
    const v = agent("v1");
    await assertSucceeds(v.ref(`${C}/answers/m1abcdef/v1`).set({ c: 0, at: TS }));
    await assertSucceeds(v.ref(`${C}/answers/m1abcdef/v1`).set({ c: 2, at: TS }));
    await assertFails(v.ref(`${C}/answers/m1abcdef/v1`).set({ c: 3, at: TS })); // choix inexistant
    await assertFails(v.ref(`${C}/answers/m1abcdef/v1`).set({ c: 0.5, at: TS }));
    await assertFails(v.ref(`${C}/answers/autremid/v1`).set({ c: 0, at: TS }));
    await assertFails(v.ref(`${C}/answers/m1abcdef/v2`).set({ c: 0, at: TS }));
    await assertFails(agent("v2").ref(`${C}/answers/m1abcdef/v1`).get());
    await assertSucceeds(as("r", REINDAL).ref(`${C}/answers/m1abcdef`).get());
    await as("r", REINDAL).ref(`${C}/mission/state`).set("closed");
    await assertFails(v.ref(`${C}/answers/m1abcdef/v1`).set({ c: 1, at: TS }));
    await launch({ endsAt: Date.now() - 1000 });
    await assertFails(agent("v4").ref(`${C}/answers/m1abcdef/v4`).set({ c: 1, at: TS }));
    await assertFails(agent("v5").ref(`${C}/taps/m1abcdef/v5`).set({ n: 1, at: TS })); // pas une jauge
  });

  test("quiz : une seule réponse, impossible de l'effacer pour rejouer", async () => {
    await launch({ type: "quiz" });
    const v = agent("v1");
    await assertSucceeds(v.ref(`${C}/answers/m1abcdef/v1`).set({ c: 1, at: TS }));
    await assertFails(v.ref(`${C}/answers/m1abcdef/v1`).set({ c: 0, at: TS }));
    await assertFails(v.ref(`${C}/answers/m1abcdef/v1`).remove());
    await assertFails(v.ref(`${C}/secret`).get());
  });

  test("jauge collective : +8 taps au plus par envoi, pas deux envois collés", async () => {
    await launch({ type: "gauge", goal: 500, options: null });
    const v = agent("v1");
    await assertSucceeds(v.ref(`${C}/taps/m1abcdef/v1`).set({ n: 8, at: TS }));
    await assertFails(v.ref(`${C}/taps/m1abcdef/v1`).set({ n: 9, at: TS })); // moins de 400 ms après
    await assertFails(agent("v2").ref(`${C}/taps/m1abcdef/v2`).set({ n: 9, at: TS }));
    await assertFails(agent("v2").ref(`${C}/taps/m1abcdef/v2`).set({ n: 3, at: Date.now() - 60000 }));
    await assertFails(agent("v2").ref(`${C}/taps/m1abcdef/v1`).set({ n: 16, at: TS }));
    await assertSucceeds(anon().ref(`${C}/taps/m1abcdef`).get());
  });

  test("casse-code : essais enchaînés, historique honnête, recharge de 3 s", async () => {
    await launch({ type: "crack", options: null });
    const v = agent("v1");
    await assertFails(v.ref(`${C}/guesses/m1abcdef/v1`).set({ g: "0123", h: "0123", n: 2, at: TS }));
    await assertFails(v.ref(`${C}/guesses/m1abcdef/v1`).set({ g: "0126", h: "0126", n: 1, at: TS }));
    await assertFails(v.ref(`${C}/guesses/m1abcdef/v1`).set({ g: "0123", h: "4444", n: 1, at: TS }));
    await assertSucceeds(v.ref(`${C}/guesses/m1abcdef/v1`).set({ g: "0123", h: "0123", n: 1, at: TS }));
    await assertFails(v.ref(`${C}/guesses/m1abcdef/v1`).set({ g: "4512", h: "01234512", n: 2, at: TS })); // recharge
    await assertFails(v.ref(`${C}/guesses/m1abcdef/v1`).remove()); // pas de remise à zéro en cours de mission
    await assertSucceeds(v.ref(`${C}/guesses/m1abcdef/v1`).get());
    await assertFails(agent("v2").ref(`${C}/guesses/m1abcdef/v1`).get());
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref(`${C}/feedback/m1abcdef/v1`).set("21"));
    await assertFails(r.ref(`${C}/feedback/m1abcdef/v1`).set("<b>"));
    await assertSucceeds(v.ref(`${C}/feedback/m1abcdef/v1`).get());
    await assertSucceeds(r.ref(`${C}/results`).set({ mid: "m1abcdef", total: 1, best: [{ g: "0123", b: 2, w: 1 }] }));
    await assertSucceeds(r.ref(`${C}/mission`).update({ state: "closed", code: "0123", winner: { name: "Zoé", num: 451 } }));
    await assertSucceeds(v.ref(`${C}/guesses/m1abcdef/v1`).remove());
  });

  test("agent écarté : plus rien n'est accepté, mais il peut tout effacer", async () => {
    await launch();
    const v = agent("v1");
    await v.ref(`${C}/agents/v1`).set({ name: "Troll", num: 1, at: TS });
    await v.ref(`${C}/nodes/v1`).set(TS);
    await as("r", REINDAL).ref(`${C}/pts/v1/m0`).set(40);
    await assertSucceeds(as("r", REINDAL).ref(`${C}/banned/v1`).set(true));
    await assertSucceeds(v.ref(`${C}/banned/v1`).get());
    await assertFails(v.ref(`${C}/answers/m1abcdef/v1`).set({ c: 0, at: TS }));
    await assertFails(v.ref(`${C}/agents/v1`).set({ name: "Troll2", num: 1, at: TS }));
    await assertFails(v.ref(`${C}/banned/v1`).remove());
    // « Me retirer » : chaque nœud, un par un.
    for (const p of ["agents/v1", "nodes/v1", "pts/v1"]) await assertSucceeds(v.ref(`${C}/${p}`).remove());
  });
});

describe("accès des membres (modules et outils)", () => {
  test("seul le propriétaire règle les accès ; tout le monde les lit", async () => {
    await assertSucceeds(as("k", OWNER).ref("registry/access/group/tools/knet").set(false));
    await assertSucceeds(as("k", OWNER).ref("registry/access/members/Reindal/modules/pokemmo").set(true));
    await assertFails(as("k", OWNER).ref("registry/access/group/tools/knet").set("non"));
    await assertFails(as("r", REINDAL).ref("registry/access/members/Reindal/tools/knet").set(true));
    await assertSucceeds(anon().ref("registry/access").get());
  });

  test("le propriétaire publie son membre pour que son overlay ne subisse pas les verrous", async () => {
    await assertSucceeds(as("k", OWNER).ref("registry/access/owner").set("Kashiro"));
    await assertFails(as("k", OWNER).ref("registry/access/owner").set("pas valide !"));
    await assertFails(as("r", REINDAL).ref("registry/access/owner").set("Reindal"));
    await assertSucceeds(anon().ref("registry/access/owner").get());
  });

  test("un membre change son propre module, seulement parmi ceux ouverts", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref("registry/users/Reindal/currentMode").set("idle"));
    await assertSucceeds(r.ref("users/Reindal/currentMode").set("pokemmo"));
    await assertFails(r.ref("registry/users/Titou/currentMode").set("idle")); // pas le sien
    await assertFails(r.ref("registry/users/Reindal/currentMode").set("inconnu")); // module inexistant
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref("registry/access/group/modules/pokemmo").set(false));
    await assertFails(r.ref("registry/users/Reindal/currentMode").set("pokemmo")); // fermé au groupe
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref("registry/access/members/Reindal/modules/pokemmo").set(true));
    await assertSucceeds(r.ref("registry/users/Reindal/currentMode").set("pokemmo")); // exception pour lui
    await assertSucceeds(as("k", OWNER).ref("registry/users/Titou/currentMode").set("pokemmo")); // le propriétaire, toujours
  });

  test("terminal : signaux bloqués quand l'outil est fermé au membre", async () => {
    const r = as("r", REINDAL);
    const sig = { text: "salut", type: "TYPE", raid: false, skin: "classic", timestamp: 1, from: "Reindal" };
    await assertSucceeds(r.ref("terminal/live/Kashiro").set(sig));
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref("registry/access/members/Reindal/tools/terminal").set(false));
    await assertFails(r.ref("terminal/live/Kashiro").set(sig));
    await assertFails(r.ref("terminal/live/Reindal").set(sig));
    await assertSucceeds(as("k", OWNER).ref("terminal/live/Reindal").set(sig));
  });
});

describe("réactions du live", () => {
  test("chacun règle ses réactions ; l'overlay les lit sans compte", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref("relog/reactions/Reindal").set({ on: true, names: false, notify: true, emotes: true, phone: true }));
    await assertSucceeds(r.ref("relog/reactions/Reindal/test").set({ seq: 42, kind: "rire", at: { ".sv": "timestamp" } }));
    await assertFails(r.ref("relog/reactions/Reindal/on").set("oui"));
    await assertFails(r.ref("relog/reactions/Reindal/pirate").set(true));
    await assertFails(r.ref("relog/reactions/Titou/on").set(false));
    await assertFails(anon().ref("relog/reactions/Reindal/on").set(false));
    await assertSucceeds(anon().ref("relog/reactions/Reindal").get());
  });
});

describe("directives", () => {
  const prop = { kind: "defi", text: "sans sauter", by: "Bob", at: 1 };
  const live = { id: "abcdef", n: 1, text: "sans sauter", startedAt: 1, onZero: "lost", state: "live" };
  test("propositions privées ; défi et règles publics ; chacun chez soi", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref("relog/directives/Reindal/inbox/abc-123").set(prop));
    await assertSucceeds(r.ref("relog/directives/Reindal/settings").set({ mods: true, minutes: 10, defiReward: "x" }));
    await assertSucceeds(r.ref("relog/directives/Reindal/live").set(live));
    await assertSucceeds(r.ref("relog/directives/Reindal").update({ "rules/abc-123": { text: "chut", at: 1 }, "inbox/abc-123": null }));
    await assertFails(r.ref("relog/directives/Reindal/live/state").set("triche"));
    await assertFails(r.ref("relog/directives/Reindal/inbox/abc-124").set({ ...prop, text: "x".repeat(300) }));
    await assertFails(r.ref("relog/directives/Titou/live").set(live));
    await assertFails(anon().ref("relog/directives/Reindal/live").set(live));
    for (const p of ["live", "rules", "stats", "notice"]) await assertSucceeds(anon().ref(`relog/directives/Reindal/${p}`).get());
    await assertFails(anon().ref("relog/directives/Reindal/inbox").get());
    await assertFails(as("s", STRANGER).ref("relog/directives/Reindal/settings").get());
  });
  test("proposition EventSub : numéro de récompense, rangée sous l'id de la demande", async () => {
    const r = as("r", REINDAL);
    const rid = "17fa2df1-ad76-4804-bfa5-a40ef63efe63";
    await assertSucceeds(r.ref(`relog/directives/Reindal/inbox/${rid}`).set({ ...prop, reward: "92af127c-7326-4483-a52b-b0da0be61c01" }));
    await assertFails(r.ref("relog/directives/Reindal/inbox/abc-125").set({ ...prop, reward: "" }));
    await assertFails(r.ref("relog/directives/Reindal/inbox/abc-126").set({ ...prop, reward: "x".repeat(65) }));
    await assertFails(r.ref("relog/directives/Reindal/inbox/abc-127").set({ ...prop, reward: 5 }));
  });
});

describe("Instances viewer", () => {
  const TS = { ".sv": "timestamp" };
  const I = "relog/instances/Reindal";
  const viewer = (uid) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).database();
  const seed = (extra = {}) =>
    env.withSecurityRulesDisabled((ctx) =>
      ctx.database().ref(I).set({
        settings: { on: true, rewardId: "rw1", seconds: 60, slots: 3, gap: 2, aim: true, volume: 0.8, qr: true },
        open: { v1: { name: "Bob", login: "bob", startedAt: Date.now(), until: Date.now() + 60000, gifs: 1, clips: 1 } },
        results: { v1: { 0: { url: "https://media.giphy.com/media/abc/giphy.mp4", preview: "https://media.giphy.com/media/abc/200w.webp", title: "chat" } } },
        clipIndex: { c1: { name: "Bruh", kind: "link", url: "https://i.imgur.com/abc.mp4", dur: 3, vol: 1, size: 0 } },
        ...extra,
      }),
    );
  let thrown = {};
  const throwAct = (v, uid = "v1", item = "tomate", n = (thrown[uid] ?? 0) + 1) =>
    v.ref(I).update({ [`acts/${uid}/t${n}`]: { k: "throw", item, at: TS }, [`used/${uid}/last`]: TS, [`used/${uid}/throws`]: n }).then((r) => ((thrown[uid] = n), r));

  test("le membre règle son outil ; l'overlay lit le public, pas les demandes", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref(`${I}/settings`).set({ on: true, rewardId: "rw1", seconds: 60, slots: 3, gap: 2, aim: true, volume: 0.8, qr: true }));
    await assertFails(r.ref(`${I}/settings/slots`).set(4));
    await assertFails(r.ref(`${I}/settings/seconds`).set(301));
    await assertFails(r.ref(`${I}/settings/pirate`).set(true));
    await assertFails(as("k", OWNER).ref(`${I}/settings/on`).set(false));
    await assertSucceeds(r.ref(`${I}/open/v9`).set({ name: "Ana", login: "ana", startedAt: TS, until: Date.now() + 60000, gifs: 1, clips: 1 }));
    await assertFails(r.ref(`${I}/open/v9/until`).set(Date.now() + 400000));
    await assertFails(r.ref(`${I}/open/v9/name`).set("<b>"));
    await assertSucceeds(r.ref(`${I}/kill`).set({ at: TS }));
    await assertSucceeds(r.ref(`${I}/guard`).set(TS));
    await seed({ claims: { v1: { code: "K7RF", at: Date.now() } } });
    for (const p of ["settings", "open", "queue", "acts", "used", "results", "clipIndex", "guard", "kill"]) await assertSucceeds(anon().ref(`${I}/${p}`).get());
    for (const p of ["claims", "claims/v1", "search", "leave", "banned", ""]) await assertFails(anon().ref(`${I}/${p}`).get());
    await assertSucceeds(r.ref(I).get());
  });

  test("un viewer écrit sa demande de code, rien d'autre", async () => {
    const v = viewer("v1");
    await assertSucceeds(v.ref(`${I}/claims/v1`).set({ code: "K7RF", at: TS }));
    await assertSucceeds(v.ref(`${I}/claims/v1`).get());
    await assertFails(v.ref(`${I}/claims/v1`).set({ code: "K7QB", at: TS }));
    await assertFails(v.ref(`${I}/claims/v1`).set({ code: "K7RF", at: Date.now() - 60000 }));
    await assertFails(v.ref(`${I}/claims/v2`).set({ code: "K7RF", at: TS }));
    await assertFails(viewer("v2").ref(`${I}/claims/v1`).get());
    await assertSucceeds(v.ref(`${I}/claims/v1`).remove());
    await assertSucceeds(v.ref(`${I}/leave/v1`).set(TS));
    await assertFails(v.ref(`${I}/leave/v1`).set(1));
    await assertFails(v.ref(`${I}/leave/v2`).set(TS));
    for (const p of ["open/v1", "queue/v1", "results/v1", "settings/on", "banned/v1", "clipIndex/c9", "guard", "kill"]) {
      await assertFails(v.ref(`${I}/${p}`).set(p.includes("on") ? false : 1));
    }
  });

  test("projectiles : seulement pendant son instance, un toutes les 2 s, dans la liste", async () => {
    const v = viewer("v1");
    await assertFails(throwAct(v)); // pas d'instance
    await seed();
    await assertSucceeds(throwAct(v));
    await assertFails(throwAct(v)); // trop tôt
    await assertFails(throwAct(viewer("v2"), "v2")); // pas d'instance pour v2
    await assertFails(v.ref(I).update({ "acts/v1/t2": { k: "throw", item: "tomate", at: TS }, "used/v1/throws": 2 })); // sans used/last
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref(`${I}/used/v1/last`).set(Date.now() - 3000));
    await assertFails(throwAct(v, "v1", "bombe"));
    await assertSucceeds(v.ref(I).update({ "acts/v1/t2": { k: "throw", item: "oeuf", x: 0.5, y: 0.2, at: TS }, "used/v1/last": TS, "used/v1/throws": 2 }));
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref(`${I}/used/v1/last`).set(Date.now() - 3000));
    await assertFails(v.ref(I).update({ "acts/v1/t3": { k: "throw", item: "oeuf", x: 2, at: TS }, "used/v1/last": TS, "used/v1/throws": 3 }));
    await assertFails(v.ref(`${I}/acts/v1/t2`).remove()); // pas d'effacement par le viewer
  });

  test("une seule action par écriture, compteurs impossibles à remettre à zéro", async () => {
    await seed();
    const v = viewer("v1");
    // 2 projectiles dans la même écriture : refusé
    await assertFails(v.ref(I).update({ "acts/v1/t1": { k: "throw", item: "tomate", at: TS }, "acts/v1/t2": { k: "throw", item: "oeuf", at: TS }, "used/v1/last": TS, "used/v1/throws": 1 }));
    await assertFails(v.ref(I).update({ "acts/v1/zz": { k: "throw", item: "tomate", at: TS }, "used/v1/last": TS, "used/v1/throws": 1 })); // clé libre
    // 2 GIF dans la même écriture : refusé
    await assertFails(v.ref(I).update({ "acts/v1/g1": { k: "gif", item: "0", at: TS }, "acts/v1/g9": { k: "gif", item: "0", at: TS }, "used/v1/gif": 1 }));
    await assertSucceeds(v.ref(I).update({ "acts/v1/g1": { k: "gif", item: "0", at: TS }, "used/v1/gif": 1 }));
    // remise à zéro des compteurs : refusée
    await assertFails(v.ref(`${I}/used/v1`).set({ last: TS }));
    await assertFails(v.ref(`${I}/used/v1/gif`).remove());
    await assertSucceeds(throwAct(v, "v1", "tomate", 1));
    await assertFails(v.ref(`${I}/used/v1`).set({ gif: 1, throws: 1 })); // effacer last pour tirer plus vite
  });

  test("GIF et clip : un seul chacun, choisis dans les résultats et la liste", async () => {
    await seed();
    const v = viewer("v1");
    await assertFails(v.ref(I).update({ "acts/v1/g1": { k: "gif", item: "5", at: TS }, "used/v1/gif": 1 })); // résultat absent
    await assertSucceeds(v.ref(I).update({ "acts/v1/g1": { k: "gif", item: "0", at: TS }, "used/v1/gif": 1 }));
    await assertFails(v.ref(I).update({ "acts/v1/g2": { k: "gif", item: "0", at: TS }, "used/v1/gif": 2 })); // un seul
    await assertFails(v.ref(I).update({ "acts/v1/c1": { k: "clip", item: "c9", at: TS }, "used/v1/clip": 1 })); // clip inconnu
    await assertFails(v.ref(I).update({ "acts/v1/c1": { k: "clip", item: "c1", at: TS } })); // sans compteur
    await assertSucceeds(v.ref(I).update({ "acts/v1/c1": { k: "clip", item: "c1", at: TS }, "used/v1/clip": 1 }));
    await assertFails(v.ref(I).update({ "acts/v1/c2": { k: "clip", item: "c1", at: TS }, "used/v1/clip": 2 }));
  });

  test("un clip fichier n'est lisible que pendant qu'il est joué", async () => {
    await seed({ clipData: { c1: "data:video/webm;base64,AAAA" } });
    const v = viewer("v1");
    await assertFails(anon().ref(`${I}/clipData/c1`).get());
    await assertFails(anon().ref(`${I}/clipData`).get());
    await assertSucceeds(as("r", REINDAL).ref(`${I}/clipData/c1`).get()); // le membre (aperçu du dock)
    await assertFails(v.ref(`${I}/playing/c1`).set(TS)); // sans action clip
    await assertFails(v.ref(I).update({ "acts/v1/c1": { k: "clip", item: "c1", at: TS }, "used/v1/clip": 1, "playing/c9": TS })); // autre clip
    await assertSucceeds(v.ref(I).update({ "acts/v1/c1": { k: "clip", item: "c1", at: TS }, "used/v1/clip": 1, "playing/c1": TS }));
    await assertSucceeds(anon().ref(`${I}/clipData/c1`).get());
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref(`${I}/playing/c1`).set(Date.now() - 31000));
    await assertFails(anon().ref(`${I}/clipData/c1`).get());
  });

  test("recherche GIF : 4 au plus, pendant l'instance", async () => {
    const v = viewer("v1");
    await assertFails(v.ref(`${I}/search/v1`).set({ q: "chat", n: 1, at: TS }));
    await seed();
    await assertSucceeds(v.ref(`${I}/search/v1`).set({ q: "chat", n: 1, at: TS }));
    await assertFails(v.ref(`${I}/search/v1`).set({ q: "chien", n: 3, at: TS }));
    await assertSucceeds(v.ref(`${I}/search/v1`).set({ q: "chien", n: 2, at: TS }));
    await assertFails(v.ref(`${I}/search/v1`).set({ q: "x".repeat(41), n: 3, at: TS }));
    await env.withSecurityRulesDisabled((ctx) => ctx.database().ref(`${I}/search/v1/n`).set(4));
    await assertFails(v.ref(`${I}/search/v1`).set({ q: "chat", n: 5, at: TS }));
    await assertFails(v.ref(`${I}/search/v1`).remove()); // effacer pour repartir à 1 : refusé
    await assertFails(v.ref(`${I}/results/v1/1`).set({ url: "https://media.giphy.com/media/x/giphy.mp4", preview: "", title: "" }));
    await assertSucceeds(as("r", REINDAL).ref(`${I}/results/v1/1`).set({ url: "https://media.giphy.com/media/x/giphy.mp4", preview: "", title: "x" }));
    await assertFails(as("r", REINDAL).ref(`${I}/results/v1/2`).set({ url: "https://evil.com/x.mp4", preview: "", title: "x" }));
  });

  test("instance finie, outil coupé ou viewer banni : plus rien ne passe", async () => {
    const v = viewer("v1");
    await seed({ open: { v1: { name: "Bob", login: "bob", startedAt: Date.now() - 70000, until: Date.now() - 10000, gifs: 1, clips: 1 } } });
    await assertFails(throwAct(v));
    await seed({ settings: { on: false, rewardId: "rw1", seconds: 60, slots: 3, gap: 2, aim: true, volume: 0.8, qr: true } });
    await assertFails(throwAct(v));
    await assertFails(v.ref(I).update({ "acts/v1/g1": { k: "gif", item: "0", at: TS }, "used/v1/gif": 1 }));
    await seed({ banned: { v1: true } });
    thrown = {};
    await assertFails(throwAct(v));
    await assertFails(v.ref(`${I}/claims/v1`).set({ code: "K7RF", at: TS }));
    await assertSucceeds(v.ref(`${I}/banned/v1`).get());
    await assertFails(viewer("v2").ref(`${I}/banned/v1`).get());
  });

  test("bibliothèque de clips : le membre seul, vidéo encodée ou lien", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref(`${I}/clipIndex/c2`).set({ name: "Vine boom", kind: "file", dur: 2.5, vol: 0.6, size: 120000 }));
    await assertSucceeds(r.ref(`${I}/clipData/c2`).set("data:video/mp4;base64,AAAA"));
    await assertFails(r.ref(`${I}/clipData/c3`).set("data:text/html;base64,AAAA"));
    await assertFails(r.ref(`${I}/clipIndex/c3`).set({ name: "Trop long", kind: "file", dur: 11, vol: 1, size: 1000 }));
    await assertFails(r.ref(`${I}/clipIndex/c3`).set({ name: "Lien", kind: "link", url: "https://evil.com/a.mp4", dur: 3, vol: 1, size: 0 }));
    await assertFails(viewer("v1").ref(`${I}/clipIndex/c4`).set({ name: "x", kind: "file", dur: 1, vol: 1, size: 1 }));
    await assertSucceeds(r.ref(`${I}/bannedLogins/bob`).set(true));
    await assertSucceeds(r.ref(`${I}/banned/v1`).set(true));
  });
});

describe("mode, pluie et tempo (Protocoles tranche 4)", () => {
  const TS = { ".sv": "timestamp" };
  const tl = { length: 4000, layers: [{ id: "l0", kind: "crowd", width: 1600, keys: [{ t: 0, x: 960, y: 780, scale: 1, rot: 0, opacity: 1, ease: "linear" }] }], actions: [] };

  test("le mode : écrit par le membre, lu par tous, tempo jamais dans le futur", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/mode/Reindal").set({ seq: 1, on: true, ts: TS, name: "Club", tl, tempo: { bpm: 124, anchor: TS } }));
    await assertSucceeds(db.ref("relog/mode/Reindal/stopAt").set(TS));
    await assertFails(db.ref("relog/mode/Reindal/stopAt").set(Date.now() + 60000));
    await assertFails(db.ref("relog/mode/Reindal/stopAt").set("bientôt"));
    await assertSucceeds(db.ref("relog/mode/Reindal").set({ seq: 2, on: false, ts: TS }));
    await assertFails(db.ref("relog/mode/Reindal").set({ seq: 3, on: "oui", ts: TS }));
    await assertFails(db.ref("relog/mode/Reindal").set({ seq: 3, on: true, ts: TS, extra: 1 }));
    await assertFails(db.ref("relog/mode/Reindal").set({ seq: 3, on: true, ts: TS, tempo: { bpm: 124, anchor: Date.now() + 60000 } }));
    await assertFails(db.ref("relog/mode/Reindal").set({ seq: 3, on: true, ts: TS, tempo: { bpm: 500, anchor: TS } }));
    await assertFails(db.ref("relog/mode/Reindal").set({ seq: 3, on: true, ts: TS, name: "x".repeat(61) }));
    await assertFails(as("t", STRANGER).ref("relog/mode/Reindal").set({ seq: 1, on: false, ts: TS }));
    await assertFails(anon().ref("relog/mode/Reindal").set({ seq: 1, on: false, ts: TS }));
    await assertSucceeds(anon().ref("relog/mode/Reindal").get());
  });

  test("tempo dans la scène de la file", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref("relog/stage/Reindal").set({ seq: 1, phase: "timeline", ts: TS, tl, seg: { from: 0, at: TS }, hold: false }));
    await assertSucceeds(db.ref("relog/stage/Reindal").update({ tempo: { bpm: 128, anchor: TS } }));
    await assertFails(db.ref("relog/stage/Reindal").update({ tempo: { bpm: 128 } }));
    await assertFails(db.ref("relog/stage/Reindal").update({ tempo: { bpm: 128, anchor: TS, x: 1 } }));
  });

  test("la pluie d'emotes : bornes", async () => {
    const db = as("r", REINDAL);
    const rain = { seq: 1, ts: TS, emote: "25", count: 30, durationMs: 4000, size: 1 };
    await assertSucceeds(db.ref("relog/rain/Reindal").set(rain));
    await assertSucceeds(anon().ref("relog/rain/Reindal").get());
    await assertFails(db.ref("relog/rain/Reindal").set({ ...rain, count: 200 }));
    await assertFails(db.ref("relog/rain/Reindal").set({ ...rain, size: 4 }));
    await assertFails(db.ref("relog/rain/Reindal").set({ ...rain, durationMs: 500 }));
    await assertFails(db.ref("relog/rain/Reindal").set({ ...rain, emote: "" }));
    await assertSucceeds(db.ref("relog/rain/Reindal").set({ ...rain, emote: "emotesv2_dc24652ada1e4c84a5e3ceebae4de709" }));
    await assertFails(db.ref("relog/rain/Reindal").set({ ...rain, autre: true }));
    await assertFails(as("t", STRANGER).ref("relog/rain/Reindal").set(rain));
  });
});

describe("éléments vivants", () => {
  const TS = { ".sv": "timestamp" };
  const tl = { length: 4000, layers: [{ id: "l0", kind: "avatar", width: 360, keys: [{ t: 0, x: 960, y: 780, scale: 1, rot: 0, opacity: 1, ease: "linear" }] }] };
  const E = "relog/elements/Reindal/p";
  const el = { name: "Plante", x: 0, y: -40, scale: 1, seed: 7, ts: TS, states: [{ id: "a", kind: "idle", stay: false, tl }, { id: "r", kind: "reaction", stay: true, tl }] };

  test("écrit par le membre, lu par tous, valeurs bornées", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref(E).set(el));
    await assertSucceeds(anon().ref("relog/elements/Reindal").get());
    await assertFails(as("t", STRANGER).ref(E).set(el));
    await assertFails(anon().ref(E).set(el));
    await assertFails(db.ref(E).set({ ...el, name: "x".repeat(61) }));
    await assertFails(db.ref(E).set({ ...el, scale: 5 }));
    await assertFails(db.ref(E).set({ ...el, x: 1921 }));
    await assertFails(db.ref(E).set({ ...el, ts: Date.now() + 60000 }));
    await assertFails(db.ref(E).set({ ...el, extra: 1 }));
    await assertFails(db.ref(E).set({ ...el, states: null }));
    await assertSucceeds(db.ref(E).remove());
  });

  test("réaction : publiée, puis effacée avec la remise au repos", async () => {
    const db = as("r", REINDAL);
    await assertSucceeds(db.ref(E).set(el));
    await assertSucceeds(db.ref(`${E}/reaction`).set({ state: "r", seq: 1, ts: TS, texts: { i0: "Bob" } }));
    await assertFails(db.ref(`${E}/reaction`).set({ seq: 2, ts: TS }));
    await assertFails(db.ref(`${E}/reaction`).set({ state: "r", seq: 2, ts: Date.now() + 60000 }));
    await assertFails(db.ref(`${E}/reaction`).set({ state: "r", seq: 2, ts: TS, texts: { i0: "x".repeat(501) } }));
    await assertFails(db.ref(`${E}/reaction`).set({ state: "r", seq: 2, ts: TS, autre: 1 }));
    await assertFails(as("t", STRANGER).ref(`${E}/reaction`).set({ state: "r", seq: 2, ts: TS }));
    await assertSucceeds(db.ref(E).update({ reaction: null, ts: TS }));
    await assertSucceeds(db.ref(E).remove());
    // Un élément retiré ne revient pas à cause d'une réaction arrivée en retard.
    await assertFails(db.ref(`${E}/reaction`).set({ state: "r", seq: 3, ts: TS }));
  });
});

describe("Atelier des viewers", () => {
  const TS = { ".sv": "timestamp" };
  const A = "relog/atelier/Reindal";
  const viewer = (uid) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).database();
  const member = () => as("r", REINDAL);
  const AD = { look: "gold", title: "Mon titre", text: "Ma blague", cta: "Clique" };
  const draft = (ad = {}, over = {}) => ({ code: "K7RF", at: TS, ad: { ...AD, ...ad }, ...over });
  const pending = { uid: "v1", cid: "cabcdefghij", user: "Bob", login: "bob", rewardId: "R", at: 5, ad: AD };
  const creation = { ad: { ...AD, bits: ["un"] }, by: "Bob", at: 5, on: true };
  const open = () => member().ref(`${A}/settings`).set({ on: true, rewardId: "R" });

  const Q = { type: "captcha", text: "Que mange un virus ?", choices: ["Des cookies", "Tes fichiers", "Rien"], good: 1 };
  test("petits textes : chaque type, ou une pub, jamais les deux", async () => {
    await open();
    const w = (o) => viewer("v1").ref(`${A}/drafts/v1`).set({ code: "K7RF", at: TS, ...o });
    for (const type of ["popup", "maj", "bleu"]) await assertSucceeds(w({ petit: { type, text: "x".repeat(80) } }));
    await assertSucceeds(w({ petit: { ...Q, text: "x".repeat(80), choices: ["x", "y", "z"].map((c) => c.repeat(30)) } }));
    await assertSucceeds(w({ ad: AD }));
    await assertSucceeds(w({ ad: { ...AD, star: "x".repeat(16), face: "coeur" } }));
    for (const o of [{ star: "x".repeat(17) }, { star: "" }, { face: "pirate" }]) await assertFails(w({ ad: { ...AD, ...o } }));
    const maj = { type: "maj", text: "a", more: ["b", "c"], loads: ["1", "2", "x".repeat(36)], patch: 4 };
    for (const petit of [maj, { type: "bleu", text: "a", more: ["1", "2", "3", "4"] }, { type: "scan", text: "a", more: ["b"] }]) await assertSucceeds(w({ petit }));
    for (const o of [{ patch: 5 }, { patch: 1.5 }, { patch: "1" }, { loads: ["1", "2", "3", "4"] }, { loads: ["x".repeat(37)] }, { more: ["x".repeat(61)] }, { more: ["1", "2", "3", "4", "5"] }, { more: "a" }, { type: "bleu" }]) await assertFails(w({ petit: { ...maj, ...o } }));
    await assertFails(w({ petit: { ...Q, more: ["a"] } }));
    await assertFails(w({ ad: AD, petit: Q }));
    await assertFails(w({}));
    const bad = [{ type: "pirate" }, { type: null }, { text: "" }, { text: null }, { text: 3 }, { text: "x".repeat(81) }, { good: null }, { good: 3 }, { good: "1" }, { choices: null }, { choices: ["a", "b"] }, { choices: ["a", "b", "c", "d"] }, { choices: ["a", "b", ""] }, { choices: ["a", "b", "x".repeat(31)] }, { type: "popup" }, { image: "x" }];
    for (const o of bad) await assertFails(w({ petit: { ...Q, ...o } }));
    const { ad: _a, ...pend } = pending;
    const { ad: _b, ...made } = creation;
    await assertSucceeds(member().ref(A).update({ "pending/r1": { ...pend, petit: Q }, "pool/cabcdefghij": { ...made, petit: Q } }));
    for (const [path, v] of [["pending/r2", pend], ["pending/r2", { ...pending, petit: Q }], ["pool/cabcdefghik", made], ["pool/cabcdefghik", { ...creation, petit: Q }], ["pool/cabcdefghik", { ...made, petit: { ...Q, good: 3 } }]]) await assertFails(member().ref(`${A}/${path}`).set(v));
  });

  test("brouillon : écrit et relu par son auteur seul", async () => {
    await assertSucceeds(open());
    await assertSucceeds(viewer("v1").ref(`${A}/drafts/v1`).set(draft()));
    await assertSucceeds(viewer("v1").ref(`${A}/drafts/v1`).get());
    await assertSucceeds(member().ref(`${A}/drafts`).get());
    await assertFails(viewer("v2").ref(`${A}/drafts/v1`).get());
    await assertFails(viewer("v2").ref(`${A}/drafts/v1`).set(draft()));
    await assertFails(anon().ref(`${A}/drafts/v1`).set(draft()));
    await assertFails(viewer("v1").ref(`${A}/drafts/v1`).set(draft({}, { at: 5 })));
    await assertFails(viewer("v1").ref(`${A}/drafts/v1`).set(draft({}, { at: Date.now() + 3600000 })));
    await assertFails(viewer("v1").ref(`${A}/drafts/v1`).set(draft({}, { code: "K7QB" })));
    await assertFails(viewer("v1").ref(`${A}/drafts/v1`).set(draft({}, { autre: 1 })));
    await assertFails(viewer("v1").ref(`${A}/drafts/v1`).set({ code: "K7RF", at: TS }));
  });

  test("brouillon : contenu borné", async () => {
    await open();
    const w = (ad) => viewer("v1").ref(`${A}/drafts/v1`).set(draft(ad));
    await assertSucceeds(w({ title: "x".repeat(40), text: "x".repeat(140), cta: "x".repeat(24), bits: Array(6).fill("x".repeat(28)) }));
    await assertSucceeds(w({}));
    for (const bad of [{ title: "x".repeat(41) }, { title: "" }, { title: null }, { title: 3 }, { text: "x".repeat(141) }, { text: null }, { cta: "x".repeat(25) }, { cta: null }, { bits: ["x".repeat(29)] }, { bits: Array(7).fill("x") }, { bits: "x" }, { look: "pirate" }, { look: null }, { image: "https://x" }])
      await assertFails(w(bad));
  });

  test("brouillon : Atelier ouvert, viewer libre, rien en attente", async () => {
    const w = () => viewer("v1").ref(`${A}/drafts/v1`).set(draft());
    await assertFails(w());
    await open();
    await assertSucceeds(w());
    await member().ref(`${A}/status/v1`).set({ state: "pending", at: TS });
    await assertFails(w());
    await member().ref(`${A}/status/v1`).set({ state: "no", at: TS });
    await assertSucceeds(w());
    await member().ref("relog/instances/Reindal/banned/v1").set(true);
    await assertFails(w());
    await member().ref("relog/instances/Reindal/banned/v1").remove();
    await member().ref(`${A}/settings/on`).set(false);
    await assertFails(w());
  });

  test("vie privée : seuls réglages et créations acceptées sont publics", async () => {
    await env.withSecurityRulesDisabled((c) => c.database().ref(A).set({ settings: { on: true, rewardId: "R" }, drafts: { v1: { code: "K7RF", at: 5, ad: AD } }, pending: { r1: pending }, status: { v1: { state: "no", at: 5 } }, pool: { cabcdefghij: creation }, play: { cabcdefghij: 5 } }));
    for (const db of [anon(), viewer("v2")]) {
      await assertSucceeds(db.ref(`${A}/settings`).get());
      await assertSucceeds(db.ref(`${A}/pool`).get());
      for (const path of ["drafts", "drafts/v1", "pending", "pending/r1", "play", "status", "status/v1", ""]) await assertFails(db.ref(path ? `${A}/${path}` : A).get());
    }
    await assertSucceeds(viewer("v1").ref(`${A}/status/v1`).get());
    await assertSucceeds(member().ref(A).get());
    await assertFails(as("o", OWNER).ref(`${A}/pending`).get());
  });

  test("pouvoirs : le membre décide, personne d'autre", async () => {
    await open();
    const all = { "pending/r1": pending, "status/v1": { state: "pending", at: TS }, "drafts/v1": null, "pool/cabcdefghij": creation, "play/cabcdefghij": TS };
    await assertSucceeds(member().ref(A).update(all));
    await assertSucceeds(member().ref(A).update({ "pending/r1/decision": "ok", "status/v1": { state: "refund", at: TS, why: "dup" } }));
    await assertFails(member().ref(`${A}/pending/r1/decision`).set("no")); // une décision ne change plus
    await assertSucceeds(member().ref(`${A}/pending/r1/decision`).set("ok"));
    await assertSucceeds(member().ref(A).update({ "status/v1/back": false }));
    await assertFails(member().ref(A).update({ "status/v1/back": "oui" }));
    await assertSucceeds(member().ref(`${A}/status/v1`).set({ state: "ok", at: TS, live: true }));
    await assertFails(member().ref(`${A}/status/v1`).set({ state: "ok", at: TS, live: "oui" }));
    for (const db of [viewer("v1"), as("o", OWNER), as("t", STRANGER), anon()]) {
      for (const [path, v] of Object.entries({ ...all, "drafts/v2": draft(), "settings/on": true })) if (v) await assertFails(db.ref(`${A}/${path}`).set(v));
    }
    await assertSucceeds(member().ref(A).update({ "pending/r1": null, "play/cabcdefghij": null, "pool/cabcdefghij/on": false }));
  });

  test("données du membre : formes refusées", async () => {
    await open();
    const db = member();
    for (const [path, v] of [
      ["pool/x", creation],
      ["pool/cabcdefghij", { ...creation, by: "" }],
      ["pool/cabcdefghij", { ...creation, by: "x".repeat(41) }],
      ["pool/cabcdefghij", { ...creation, uid: "v1" }],
      ["pool/cabcdefghij", { ...creation, ad: { ...AD, title: "x".repeat(41) } }],
      ["pending/a b", pending],
      ["pending/r1", { ...pending, cid: "x" }],
      ["pending/r1", { ...pending, decision: "peut-être" }],
      ["pending/r1", { ...pending, at: null }],
      ["pending/r1/decision", "ok"],
      ["status/v1", { state: "autre", at: TS }],
      ["status/v1", { state: "refund", at: TS, why: "autre" }],
      ["play/x", TS],
      ["play/cabcdefghij", Date.now() + 3600000],
      ["settings/autre", 1],
      ["autre", 1],
    ]) await assertFails(db.ref(`${A}/${path}`).set(v));
  });

  test("Barre : l'événement nomme la création à jouer", async () => {
    const db = member();
    const ev = { seq: 1, kind: "bug", text: "fakead", user: "Bob", at: TS };
    await assertSucceeds(db.ref("relog/barre/Reindal/event").set({ ...ev, creation: "cabcdefghij" }));
    await assertFails(db.ref("relog/barre/Reindal/event").set({ ...ev, creation: "<b>" }));
    await assertFails(db.ref("relog/barre/Reindal/event").set({ ...ev, creation: "c".repeat(41) }));
  });
});

describe("images privées (relog/visages)", () => {
  const KEY = "a1B2".repeat(8);
  const IMG = "data:image/webp;base64,UklGRg==";
  const A = "relog/visages/Reindal";
  beforeEach(() => env.withSecurityRulesDisabled((ctx) => ctx.database().ref(`${A}/${KEY}`).set({ coeur: IMG })));

  test("sans la clé, personne ne trouve ni la clé ni les images", async () => {
    for (const db of [anon(), as("s", STRANGER), as("k", OWNER)]) {
      await assertFails(db.ref(A).get());
      await assertFails(db.ref("relog/visages").get());
      await assertFails(db.ref("relog").get());
      await assertFails(db.ref(A).orderByKey().limitToFirst(1).get());
    }
    assert.equal((await anon().ref(`${A}/${"z".repeat(32)}`).get()).val(), null);
  });
  test("la source OBS lit avec la clé, le membre lit tout, chacun chez soi", async () => {
    assert.equal((await anon().ref(`${A}/${KEY}/coeur`).get()).val(), IMG);
    await assertSucceeds(as("r", REINDAL).ref(A).get());
  });
  test("le membre seul écrit, et seulement des images webp", async () => {
    const r = as("r", REINDAL);
    await assertSucceeds(r.ref(`${A}/${KEY}/yeux`).set(IMG));
    await assertFails(anon().ref(`${A}/${KEY}/yeux`).set(IMG));
    await assertFails(as("k", OWNER).ref(`${A}/${KEY}/yeux`).set(IMG));
    for (const bad of ["https://x/a.webp", `${IMG});x`, "data:image/svg+xml;base64,AA==", `data:image/webp;base64,${"A".repeat(200001)}`, 3]) await assertFails(r.ref(`${A}/${KEY}/yeux`).set(bad));
    await assertFails(r.ref(`${A}/${KEY}/autre`).set(IMG));
    await assertFails(r.ref(`${A}/court/yeux`).set(IMG));
    await assertSucceeds(r.ref(`${A}/${KEY}`).remove());
  });
});

describe("moteur unique et Tout couper", () => {
  const now = () => ({ ".sv": "timestamp" });
  const bail = (o = {}) => ({ id: "abc", type: "programme", at: now(), ...o });

  test("le membre écrit chez lui, les autres et les anonymes non", async () => {
    await assertSucceeds(as("k", OWNER).ref("relog/moteur/Kashiro/live").set(bail()));
    await assertSucceeds(as("k", OWNER).ref("relog/moteur/Kashiro/voix").set(bail({ type: "page" })));
    await assertSucceeds(as("k", OWNER).ref("relog/coupe/Kashiro").set({ on: true, at: now() }));
    for (const db of [as("r", REINDAL), as("s", STRANGER), as("u", UNVERIFIED_OWNER), anon()]) {
      await assertFails(db.ref("relog/moteur/Kashiro/live").set(bail()));
      await assertFails(db.ref("relog/coupe/Kashiro").set({ on: false, at: now() }));
    }
  });

  test("tout le monde lit : les sources OBS ne sont pas connectées", async () => {
    await assertSucceeds(anon().ref("relog/moteur/Kashiro/live").get());
    await assertSucceeds(anon().ref("relog/coupe/Kashiro").get());
  });

  test("rend la main", async () => {
    const db = as("k", OWNER);
    await assertSucceeds(db.ref("relog/moteur/Kashiro/live").set(bail()));
    await assertSucceeds(db.ref("relog/moteur/Kashiro/live").remove());
  });

  test("refuse ce qui n'est pas prévu", async () => {
    const db = as("k", OWNER);
    for (const v of [bail({ mdp: "x" }), bail({ type: "autre" }), bail({ id: "x".repeat(41) }), bail({ at: Date.now() + 600000 }), { id: "abc" }]) await assertFails(db.ref("relog/moteur/Kashiro/live").set(v));
    await assertFails(db.ref("relog/moteur/Kashiro/autre").set(bail()));
    for (const v of [{ on: "oui", at: now() }, { on: true }, { on: true, at: now(), x: 1 }]) await assertFails(db.ref("relog/coupe/Kashiro").set(v));
  });
});

describe("Visualiseur", () => {
  const now = () => ({ ".sv": "timestamp" });
  const visu = (o = {}) => ({ id: "0123456789abcdef", genre: "video", state: "playing", position: 0, updatedAt: now(), cell: 4, width: 960, cadre: "fenetre", volume: 80, ...o });

  test("le membre montre, un anonyme lit, il retire", async () => {
    const db = as("k", OWNER);
    await assertSucceeds(db.ref("relog/visu/Kashiro").set(visu()));
    await assertSucceeds(db.ref("relog/visu/Kashiro").set(visu({ genre: "image", state: "paused", position: 3.5, cell: 0, width: 1920, cadre: "coins", volume: 0 })));
    await assertSucceeds(anon().ref("relog/visu/Kashiro").get());
    await assertSucceeds(db.ref("relog/visu/Kashiro/state").set("paused"));
    await assertSucceeds(db.ref("relog/visu/Kashiro").remove());
  });

  test("les autres n'écrivent pas chez lui", async () => {
    for (const db of [as("r", REINDAL), as("s", STRANGER), as("u", UNVERIFIED_OWNER), anon()]) {
      await assertFails(db.ref("relog/visu/Kashiro").set(visu()));
    }
  });

  test("refuse ce qui n'est pas prévu, et tout nom de fichier", async () => {
    const db = as("k", OWNER);
    const refus = [
      visu({ id: "../x" }),
      visu({ id: "0123456789ABCDEF" }),
      visu({ width: 700 }),
      visu({ cadre: "kos" }),
      visu({ volume: 101 }),
      visu({ cell: 9 }),
      visu({ position: -1 }),
      visu({ genre: "son" }),
      visu({ state: "stop" }),
      visu({ nom: "Annonce.mp4" }),
      visu({ updatedAt: Date.now() + 600000 }),
      { id: "0123456789abcdef" },
    ];
    for (const v of refus) await assertFails(db.ref("relog/visu/Kashiro").set(v));
  });
});
