import { garderLHeure } from "../barre/minuteries";
import { petitOf, typeInfo, type Contenu, type Creation } from "../atelier/model";
import { mountBarre } from "../barre/barreDisplay";
import { demoFaultStore } from "../barre/faultStore";
import { startHeartbeat } from "../barre/heartbeat";
import { parseHack } from "../barre/intrusion";
import type { EpreuveKind } from "../barre/epreuve";
import { DEFAULT_BARRE, bugNotif, infoNotif, normalizeBarre, type BugId } from "../barre/model";
import { drawVariant } from "../barre/variants";
import { setImages } from "../barre/identite";
import { keyOf } from "../barre/visages";
import { loadVisages } from "../barre/visagesData";
import { watchCoupe } from "../app/coupeLive";
import { watchActorTools } from "../toolsLive";

// Source OBS « Barre K-OS » : barre.html?u={membre}, 1920 × 1080, anonyme.
// #k={clé} : les images privées du personnage ; sans elle, le logo power.
// &muet=1 : aperçu, sans le son.
// &jeu=1 : scène de jeu, sans la barre, seulement les notifications et les bugs.
// ?demo=1 : aperçu sans Firebase ni chat. kosBarre.fire("popups", "Bob") lance un bug ;
// avec defense.html?demo=1 ouvert dans un autre onglet, il crée des pannes à réparer.

garderLHeure();
const q = new URLSearchParams(location.search);
const actorId = q.get("u") ?? "";
const demo = q.get("demo") === "1" || !actorId;
const root = document.getElementById("barre")!;
const barre = mountBarre(root, actorId, { live: !demo, jeu: q.get("jeu") === "1", son: q.get("muet") !== "1" });
// Hors d'OBS, le navigateur attend un clic avant le premier son.
if (!("obsstudio" in window)) addEventListener("pointerdown", () => void barre.son.unlock());

if (demo) {
  // Sur le PC de Kashiro seulement : les images du dossier prive/, jamais publié.
  if (import.meta.env.DEV && q.get("visages") !== "0") setImages({ yeux: "/prive/yeux.webp", coeur: "/prive/coeur.webp", salut: "/prive/salut.webp", boit: "/prive/boit.webp" });
  const base = normalizeBarre({ ...DEFAULT_BARRE, current: { name: "Just Chatting", from: "dock" }, next: { n00: { name: "Lost Ark" }, n01: { name: "Game" } }, intensity: q.get("intensity") ?? "normal" });
  const store = demoFaultStore();
  store.watch((s) => barre.apply({ ...base, faults: s.faults, defenseSeen: s.defenseSeen, intrusion: s.intrusion, epreuve: s.epreuve, effets: s.effets, son: s.son }));
  const fire = (bug: BugId, user = "Bob", variant = drawVariant(bug), made?: { cid: string; c: Creation }) => {
    barre.notify(bugNotif(bug, user));
    const petit = petitOf(made?.c) ?? undefined;
    const { faults, attack, double } = store.fire(bug, user, variant, petit && { cid: made!.cid, petit });
    if (!faults) barre.bug(bug, user, { variant, attack, double, creation: made?.cid });
  };
  // Intrusion de démo : kosBarre.intrusion("Bob"), puis kosBarre.chat("bob", "!popups").
  const intrusion = async (user: string) => {
    const res = await store.driver.start(user, user);
    barre.notify(res === "started" ? bugNotif("intrusion", user) : infoNotif(res === "busy" ? "occupee" : "injoignable", user));
    return res;
  };
  const chat = async (login: string, text: string) => {
    const res = await store.driver.command(login, text);
    const hack = parseHack(text);
    if (res === "go" && hack && hack !== "popups" && hack !== "captcha") barre.bug(hack, login, { quiet: true, variant: normalizeBarre(store.raw()).event?.variant });
    return res;
  };
  // Épreuve de démo : kosBarre.epreuve("surcharge", "Bob"), à jouer dans defense.html?demo=1.
  const epreuve = async (kind: EpreuveKind, user = "Bob") => {
    const res = await store.epreuveDriver.start(kind, user, user);
    if (res === "started" || res === "prolongee") barre.notify(bugNotif(kind, user));
    return res;
  };
  // Un bug bloqué : kosBarre.bloque("Bob").
  const bloque = (user = "Bob") => (barre.notify(infoNotif("bouclier", user)), barre.blocked(user));
  // kosBarre.creation({ petit: { type: "popup", text: "…" } }, "Bob") ou { ad: { look: "love", title: "…", … } } ; kosBarre.creations({}) la retire.
  const creation = (what: Contenu, by = "Bob", variant?: number, user = "Zed") => {
    const cid = "cdemodemo00";
    const c = { ...what, by, at: 0, on: true } as Creation;
    barre.creations({ [cid]: c });
    fire(typeInfo(c).bug, user, variant ?? c.petit?.patch, { cid, c });
  };
  startHeartbeat(() => (void store.driver.tick(), void store.faultDriver.tick(), void store.epreuveDriver.tick()), 1000);
  (window as unknown as { kosBarre: object }).kosBarre = { ...barre, fire, epreuve, bloque, creation, intrusion, chat, stopAll: store.stopAll, effets: (e: object) => store.patch({ effets: { stop: 0, ...e } }), reglages: (son: object) => store.patch({ son }) };
} else {
  const key = keyOf(location.hash);
  if (key) loadVisages(actorId, key).catch((e) => console.warn("Images privées :", (e as Error).message));
  // Outil éteint (ou fermé par le propriétaire) : la source reste dans OBS mais n'affiche rien.
  watchActorTools(actorId, (active) => (root.style.display = active("barre") ? "" : "none"));
  watchCoupe(actorId, barre.coupe);
}
