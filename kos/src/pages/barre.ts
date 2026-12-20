import { mountBarre } from "../barre/barreDisplay";
import { demoFaultStore } from "../barre/faultStore";
import { startHeartbeat } from "../barre/heartbeat";
import { parseHack } from "../barre/intrusion";
import { DEFAULT_BARRE, bugNotif, infoNotif, normalizeBarre, type BugId } from "../barre/model";
import { watchActorTools } from "../toolsLive";

// Source OBS « Barre K-OS » : barre.html?u={membre}, 1920 × 1080, anonyme.
// &jeu=1 : scène de jeu, sans la barre, seulement les notifications et les bugs.
// ?demo=1 : aperçu sans Firebase ni chat. kosBarre.fire("popups", "Bob") lance un bug ;
// avec defense.html?demo=1 ouvert dans un autre onglet, il crée des pannes à réparer.

const q = new URLSearchParams(location.search);
const actorId = q.get("u") ?? "";
const demo = q.get("demo") === "1" || !actorId;
const root = document.getElementById("barre")!;
const barre = mountBarre(root, actorId, { live: !demo, jeu: q.get("jeu") === "1" });

if (demo) {
  const base = normalizeBarre({ ...DEFAULT_BARRE, current: { name: "Just Chatting", from: "dock" }, next: { n00: { name: "Lost Ark" }, n01: { name: "Game" } }, intensity: q.get("intensity") ?? "normal" });
  const store = demoFaultStore();
  store.watch((s) => barre.apply({ ...base, faults: s.faults, defenseSeen: s.defenseSeen, intrusion: s.intrusion }));
  const fire = (bug: BugId, user: string) => {
    barre.notify(bugNotif(bug, user));
    if (!store.fire(bug, user)) barre.bug(bug, user);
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
    if (res === "go" && hack && hack !== "popups" && hack !== "captcha") barre.bug(hack, login, true);
    return res;
  };
  startHeartbeat(() => void store.driver.tick(), 1000);
  (window as unknown as { kosBarre: object }).kosBarre = { ...barre, fire, intrusion, chat };
} else {
  // Outil éteint (ou fermé par le propriétaire) : la source reste dans OBS mais n'affiche rien.
  watchActorTools(actorId, (active) => (root.style.display = active("barre") ? "" : "none"));
}
