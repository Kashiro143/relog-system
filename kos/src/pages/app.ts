import "../prefs";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { onAuthStateChanged } from "firebase/auth";
import { onValue, ref } from "firebase/database";
import { auth, blockPage, requireMember } from "../auth";
import { GiftBombFilter } from "../barre/model";
import { firebaseFaultStore } from "../barre/faultStore";
import { startHeartbeat } from "../barre/heartbeat";
import { clearMission } from "../console/data";
import { db } from "../firebase";
import { killAll, saveSettings, watchSettings } from "../instances/data";
import { ObsClient } from "../obs/obsClient";
import { loadObsLogin } from "../obs/obsRemember";
import { watchMuted, unmute } from "../relog/overlayControl";
import { serverNow } from "../relog/serverTime";
import { watchMyTools, type MyTools } from "../toolsLive";
import { current, missingTwitchScopes, onTwitchChange } from "../twitch/auth";
import type { MoteurVoix } from "../protocols/voix";
import { connectChat, type ChatConnection } from "../twitch/chat";
import { onEventSubStatus, onRedemption } from "../twitch/eventsub";
import { appUrl } from "../appUrl";
import { creerCadres } from "../app/cadres";
import { suivreChat } from "../app/chatFenetre";
import { monterChat } from "../app/chatReglages";
import { SITE_PUBLIC, phrases, reprendre, toutCouper, type Bilan, type CoupeCtx } from "../app/coupe";
import { garderAvant, lireAvant, renvoyerSignal, signaler, watchCoupe } from "../app/coupeLive";
import { listerSources, montrerSource } from "../app/coupeObs";
import { monterDefense } from "../app/defense";
import { bouton, el } from "../app/dom";
import { direBits, direChat, voyants, type Etats } from "../app/live";
import { tenirMoteur } from "../app/moteurLive";
import { ObsLien, type Reglages as ReglagesObs } from "../app/obsLien";
import { choixObs, monterReglages } from "../app/reglages";
import { monterLive } from "../app/vueLive";
import { monterTester } from "../app/vueTester";
import { REACTIONS, testReaction } from "../reactions/reactions";
import { moduleDansObs } from "../obs/installer";
import { tenirSoins } from "../regie/soins";
import { open as ouvrirFichiers } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { retirerVisu } from "../visu/data";
import { tenirVisu, type KosVisu } from "../visu/tenir";

// Le programme K-OS : tableau de bord, outils dans des cadres, et lui seul aux commandes.

const membre = await requireMember();
if (!membre.actorId) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}
const moi: string = membre.actorId;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const natif = isTauri();

const cadres = creerCadres($("nav"), $("stage"));
const etats: Etats = { internet: true, twitch: "absent", obs: "absent", stream: null, moteur: "attente", overlay: null };
let outils: MyTools | null = null;

// ---------- OBS ----------

const lireObs = async (): Promise<ReglagesObs | null> => {
  const choix = choixObs();
  if (choix === "auto" && natif) return invoke<ReglagesObs>("obs_reglages");
  const l = choix === "main" ? loadObsLogin(localStorage) : null;
  return l && { trouve: true, actif: true, port: l.port, mot_de_passe: l.password };
};
const obs = new ObsLien(new ObsClient(), lireObs);
// Protocoles, dans son cadre, se relie à OBS avec les mêmes réglages.
Object.assign(window, { kosObs: lireObs });
// La Régie prévient quand la source des équipes manque dans OBS (null : OBS pas relié).
Object.assign(window, { kosModuleObs: () => moduleDansObs(obs.client, moi).catch(() => null) });
if (natif) {
  // « Installer dans OBS » copie les scènes avant d'y toucher.
  Object.assign(window, { kosObsCopie: (collection: string, moment: string) => invoke("obs_copie", { collection, moment }) });
  const kosVoix: MoteurVoix = {
    charger: () => invoke("voix_charger"),
    couper: (texte) => invoke<string[]>("voix_couper", { texte }),
    dire: (texte, voix, vitesse) => invoke<ArrayBuffer>("voix_dire", { texte, voix, vitesse }),
  };
  Object.assign(window, { kosVoix });
  // Visualiseur : la page choisit et montre, le programme tient la suite (fin, enchaînement).
  const kosVisu: KosVisu = {
    async choisir() {
      const r = await ouvrirFichiers({
        multiple: true,
        directory: false,
        filters: [{ name: "Vidéos et images", extensions: ["mp4", "webm", "png", "jpg", "jpeg", "gif", "webp"] }],
      });
      return r === null ? [] : Array.isArray(r) ? r : [r];
    },
    montrer: (i, chemin) => (visuTenu ? visuTenu.montrer(i, chemin) : Promise.resolve("K-OS pilote ton live depuis une autre fenêtre : montre-le depuis là-bas.")),
    surDepot(cb) {
      let off: (() => void) | null = null;
      let fini = false;
      void getCurrentWebview()
        .onDragDropEvent((e) => {
          if (e.payload.type === "drop") cb(e.payload.paths);
        })
        .then((f) => (fini ? f() : (off = f)));
      return () => {
        fini = true;
        off?.();
      };
    },
  };
  Object.assign(window, { kosVisu });
}
/** Le Visualiseur, tenu seulement par la fenêtre qui pilote. */
let visuTenu: ReturnType<typeof tenirVisu> | null = null;

// ---------- Écrans ----------

const live = monterLive($("view-live"), moi, {
  compter: cadres.compter,
  async passer() {
    // Au démarrage, la page Barre met quelques secondes à s'ouvrir.
    for (let i = 0; i < 40; i++) {
      const f = cadres.fenetre("barre")?.kosPasser;
      if (f) return f();
      await new Promise((r) => setTimeout(r, 250));
    }
    return { ok: false, texte: "La Barre ne répond pas : ouvre-la dans le menu pour voir ce qui bloque." };
  },
  action(id) {
    if (id === "twitch") return cadres.ouvrirPage(appUrl("compte.html"));
    if (id === "overlay") return unmute(moi).catch((e) => live.message([`Overlay pas rallumé : ${(e as Error).message}`], "err"));
    cadres.montrer("reglages");
    reglages.versObs();
  },
});
const reglages = monterReglages($("view-reglages"), { ...membre, actorId: moi }, {
  natif,
  chat: natif ? monterChat(suivreChat(moi)) : undefined,
  ouvrir: (href) => cadres.ouvrirPage(appUrl(href)),
  obsChange() {
    obs.client.close();
    void obs.essayer().then(peindre);
  },
});
/** Cette fenêtre pilote le live. Sinon, aucun outil ne tourne ici. */
let pilote = false;
const tester = monterTester($("view-tester"), {
  banc: (outil) => cadres.fenetre(outil)?.kosTests ?? null,
  allume: (id) => pilote && !!outils?.active(id),
  emojis: REACTIONS.map((r) => ({ id: r.id, emoji: r.emoji, nom: r.label })),
  emoji: (id) => testReaction(moi, id),
  apercu: `${appUrl("barre.html")}?u=${encodeURIComponent(moi)}&muet=1`,
});
cadres.surMontrer((id) => (id === "tester" ? tester.ouvrir() : tester.fermer()));
const boutique = firebaseFaultStore(moi);
const defense = await monterDefense(live.defense, boutique, live.barre);

// ---------- Voyants ----------

let coupe = false;
const pastilles = new Map<string, HTMLButtonElement>();
function peindre() {
  const v = voyants(etats);
  live.voyants(v);
  tester.etat({ stream: etats.stream, coupe });
  reglages.etats(v, etats.obs);
  const vus = new Set(["internet", "twitch", "obs", "stream", "overlay"].filter((id) => v.some((x) => x.id === id)));
  for (const [id, b] of pastilles) if (!vus.has(id)) (b.remove(), pastilles.delete(id));
  for (const x of v) {
    if (!vus.has(x.id)) continue;
    let b = pastilles.get(x.id);
    if (!b) {
      // Le détail et le bouton sont dans le tableau de bord.
      b = bouton("", "ap-pill", () => cadres.montrer("live"));
      pastilles.set(x.id, b);
      $("pills").append(b);
    }
    b.dataset.ton = x.ton;
    if (b.title !== x.texte) {
      b.title = x.texte;
      b.replaceChildren(el("span", "dot"), { internet: "Internet", twitch: "Twitch", obs: "OBS", stream: "Stream", overlay: "Overlay" }[x.id as "obs"] ?? "", el("span", "ap-sr", ` : ${x.texte}`));
    }
  }
}

/** Le programme demande confirmation avant de fermer pendant un stream, ou tant que tout est coupé. */
let streamDit = false;
function direStream(encore = false) {
  const on = !!etats.stream || coupe;
  if (!natif || (on === streamDit && !encore)) return;
  streamDit = on;
  void invoke("stream", { enCours: on });
}

obs.onEtat((e) => {
  etats.obs = e;
  if (e !== "ok") etats.stream = null;
  direStream();
  peindre();
  if (e === "ok") void rattraperObs();
});
obs.demarrer();
startHeartbeat(async () => {
  if (etats.obs !== "ok") return;
  etats.stream = await obs.streamEnCours();
  direStream();
  peindre();
}, 5_000);

let ecoute = "off";
const direTwitch = () => {
  const s = current();
  etats.twitch = !s ? "absent" : missingTwitchScopes(s).length ? "droits" : ecoute === "error" ? "refus" : "ok";
  peindre();
};
onTwitchChange(direTwitch);
onEventSubStatus((s) => ((ecoute = s), direTwitch()));

let connecte: boolean | null = null;
onValue(ref(db, ".info/connected"), (s) => {
  const ok = s.val() === true;
  // Toujours « non » au tout premier instant : on n'alarme pas pour ça.
  if (connecte === null && !ok) {
    connecte = false;
    setTimeout(() => ((etats.internet = connecte === true), peindre()), 5_000);
    return;
  }
  connecte = ok;
  etats.internet = ok;
  if (ok) {
    defense.signaler();
    renvoyerSignal(moi).catch(() => {});
  }
  peindre();
});

// ---------- Overlay et chat ----------

let ouvert: boolean | null = null;
let muet = false;
const direOverlay = () => {
  etats.overlay = muet ? "coupe" : ouvert === null ? null : ouvert ? "ouvert" : "ferme";
  peindre();
};
watchMuted(moi, (m) => ((muet = m), direOverlay()));
onValue(ref(db, `registry/users/${moi}/status`), (s) => ((ouvert = s.val() === "online"), direOverlay()));

/** Subs, bits et raids, pour « Vient de se passer ». Seule la fenêtre qui pilote écoute. */
let chat: ChatConnection | null = null;
let chaine = "";
let vus = 0;
function ecouterChat() {
  const veut = pilote ? chaine : "";
  if ((chat?.channel ?? "") === veut.toLowerCase().replace(/^#/, "")) return;
  chat?.close();
  chat = null;
  if (!veut) return;
  const noter = (texte: string) => live.noter({ id: `chat-${++vus}`, at: serverNow(), texte });
  const cadeaux = new GiftBombFilter();
  chat = connectChat(veut, {
    onMessage: (m) => m.bits && noter(direBits(m.user, m.bits)),
    onEvent: (e) => cadeaux.keep(e) && noter(direChat(e)),
  });
}
onValue(ref(db, `registry/users/${moi}/twitch`), (s) => {
  const v = s.val();
  chaine = typeof v === "string" ? v : "";
  ecouterChat();
});

// ---------- Un seul moteur ----------

const appliquer = () => {
  if (!outils) return;
  const allume = outils.active;
  cadres.appliquer(outils);
  live.outils(allume);
  tester.outils();
  defense.activer(pilote && allume("barre"));
  peindre();
};
watchMyTools(membre, (t) => ((outils = t), appliquer()));

/** Les Pokémon blessés se remettent même quand la Régie est fermée. */
let arreterSoins: (() => void) | null = null;
const autre = $("autre");
tenirMoteur(moi, "live", "programme", (etat, bail) => {
  etats.moteur = etat;
  if (etat === "attente") {
    if (!pilote && bail?.type !== "programme") return peindre();
    pilote = false;
    ecouterChat();
    arreterSoins?.();
    arreterSoins = null;
    visuTenu?.stop();
    visuTenu = null;
    cadres.arreter();
    appliquer();
    autre.hidden = false;
    autre.replaceChildren(
      el("p", "", "K-OS est ouvert ailleurs et pilote ton live. Ici, tout est arrêté pour ne rien faire en double."),
      bouton("Reprendre la main ici", "primary", () => location.reload()),
    );
    return;
  }
  autre.hidden = true;
  if (pilote) return peindre();
  pilote = true;
  ecouterChat();
  // La fenêtre principale, toujours ouverte, écoute Twitch pour toutes les pages.
  onRedemption(() => {});
  arreterSoins = tenirSoins(moi, membre.isOwner);
  if (natif) visuTenu = tenirVisu(moi, (chemin) => invoke<string>("visu_inscrire", { chemin }));
  cadres.piloter();
  appliquer();
});

// ---------- Tout couper ----------

let occupe = false;
let instancesOn = false;
watchSettings(moi, (s) => (instancesOn = s.on));
const ctx: CoupeCtx = {
  lireAvant: () => lireAvant(moi),
  garderAvant: (a) => garderAvant(moi, a),
  signaler: (on) => signaler(moi, on),
  etapes: [
    { nom: "Bugs", faire: () => boutique.stopAll() },
    { nom: "Instances", faire: () => killAll(moi) },
    { nom: "Mission", faire: () => clearMission(moi) },
    { nom: "Visualiseur", faire: () => retirerVisu(moi) },
  ],
  dejaCoupe: () => coupe,
  instancesOn: () => instancesOn,
  rallumerInstances: () => saveSettings(moi, { on: true }),
  sources: () => listerSources(obs.client),
  montrer: (m, visible) => montrerSource(obs.client, m, visible),
  hotes: [appUrl(""), SITE_PUBLIC],
};
const btnCoupe = $<HTMLButtonElement>("coupe");
function peindreCoupe() {
  btnCoupe.textContent = occupe ? "…" : coupe ? "REPRENDRE" : "TOUT COUPER";
  btnCoupe.disabled = occupe;
  btnCoupe.classList.toggle("coupe", coupe);
  document.body.classList.toggle("est-coupe", coupe);
}
async function geste(fn: (c: CoupeCtx) => Promise<Bilan>, bien: ((b: Bilan) => string) | null): Promise<boolean> {
  if (occupe) return false;
  occupe = true;
  peindreCoupe();
  try {
    const b = await fn(ctx);
    if (b.rate.length) live.message(phrases(b), "err");
    else if (bien) live.message([bien(b)], "ok");
    return !b.rate.length;
  } finally {
    occupe = false;
    peindreCoupe();
  }
}
const DIT_COUPE = (b: Bilan) =>
  b.fait.some((f) => f.endsWith("masquée")) ? "Tout est coupé, et tes sources K-OS sont masquées dans OBS." : "Tout est coupé. La barre au repos, l'écran d'attente et le module restent.";
btnCoupe.addEventListener("click", () => {
  cadres.montrer("live");
  const on = !coupe;
  live.noter({ id: `coupe-${Date.now()}`, at: serverNow(), texte: on ? "Tout est coupé" : "Reprise" });
  void geste(on ? toutCouper : reprendre, on ? DIT_COUPE : () => "C'est reparti.");
});
watchCoupe(moi, (on) => ((coupe = on), peindreCoupe(), direStream(), peindre()));

/** OBS revient : masquer ce qui n'avait pas pu l'être, ou remontrer ce qui l'est resté. */
async function rattraperObs() {
  if (coupe) return geste(toutCouper, null);
  if (lireAvant(moi)) return geste(reprendre, null);
}

// ---------- Fermeture, déconnexion ----------

onAuthStateChanged(auth, (u) => {
  if (!u) location.replace(`${appUrl("login.html")}?next=${encodeURIComponent(location.pathname)}`);
});

if (natif) {
  const question = $<HTMLDialogElement>("fermer");
  question.addEventListener("close", () => direStream(true));
  $("rester").addEventListener("click", () => question.close());
  $("partir").addEventListener("click", () => void getCurrentWindow().destroy());
  $("reprendre-partir").addEventListener("click", async () => {
    question.close();
    cadres.montrer("live");
    // Une source pas encore remontrée : on reste ouvert, le message dit laquelle.
    if (await geste(reprendre, null)) void getCurrentWindow().destroy();
  });
  void listen("fermer", () => {
    if (question.open) return;
    $("fermer-t").textContent = coupe ? "Tout est encore coupé. Si tu fermes maintenant, tes sources K-OS restent cachées et les outils restent éteints." : "Ton stream est en cours. Fermer K-OS arrête les bugs et la Défense.";
    $("reprendre-partir").hidden = !coupe;
    question.showModal();
  });
}
peindre();
peindreCoupe();
