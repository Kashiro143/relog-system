import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { appUrl } from "../appUrl";
import { el } from "../app/dom";
import { creerAffichage, type Mode } from "../chat/affichage";
import { decouper } from "../chat/decoupe";
import { SERVICES, chargerEmotes, fusionner, type Recues, type Service } from "../chat/emotes";
import { Journal, visible, type Ligne } from "../chat/journal";
import { CLE_CHAINE, CLE_REGLAGES, lireChaine, lireReglages } from "../chat/reglages";
import { connectChat, type ChatConnection } from "../twitch/chat";
import { onAnyRedemption } from "../twitch/eventsub";

// La fenêtre du chat. Elle lit seulement : le mode et le raccourci sont tenus par le
// programme (chat.rs), et les réglages par la fenêtre principale. Sans Firebase, pour rester légère.

interface Etat {
  mode: Mode;
  raccourci_ok: boolean;
}

const $ = (id: string) => document.getElementById(id)!;
const natif = isTauri();
let reglages = lireReglages();
let chaine = lireChaine();
let emotes: ReadonlyMap<string, string> = new Map();
let mode: Mode = "souris";

const creerJournal = () => new Journal({ bots: () => reglages.bots, noms: () => chaine?.noms ?? [] });
let journal = creerJournal();
const vue = creerAffichage($("liste"), {
  morceaux: (l) => decouper(l.texte, l.message?.emotes, emotes),
  personne: (l) => vue.personne(l.user, journal.de(l.login)),
});

// ---------- Avis : une seule zone, chaque raison à sa place ----------

const avis = new Map<string, string>();
function dire(cle: string, texte: string) {
  if (texte) avis.set(cle, texte);
  else avis.delete(cle);
  $("avis").textContent = [...avis.values()].join(" ");
  $("avis").hidden = !avis.size;
}

// ---------- Son ----------

const son = new Audio(appUrl("barre/sons/computerNoise_000.ogg"));
let dernierSon = 0;
function sonner(l: Ligne) {
  if (reglages.son === "aucun" || (reglages.son === "mentions" && !l.cite) || Date.now() - dernierSon < 1500) return;
  dernierSon = Date.now();
  // 50 % s'entend comme la moitié.
  son.volume = (reglages.volume / 100) ** 2;
  son.currentTime = 0;
  son.play().catch(() => {});
}

// ---------- Lignes ----------

const minuteurs = new Map<number, ReturnType<typeof setTimeout>>();
/** Un minuteur par ligne : rien ne tourne quand le chat est calme. */
function programmer(l: Ligne) {
  clearTimeout(minuteurs.get(l.cle));
  minuteurs.delete(l.cle);
  const reste = l.at + reglages.effacer * 1000 - Date.now();
  vue.passer(l.cle, !visible({ ...l, supprime: false }, reglages.effacer, Date.now()));
  if (reglages.effacer && reste > 0)
    minuteurs.set(l.cle, setTimeout(() => (minuteurs.delete(l.cle), vue.passer(l.cle, true)), reste));
}
let plusAncienne = 1;
function montrer(l: Ligne | null) {
  if (journal.changee) vue.maj([journal.changee]);
  if (!l) return;
  vue.ajouter(l);
  programmer(l);
  sonner(l);
  for (const premiere = journal.lignes[0].cle; plusAncienne < premiere; plusAncienne++) {
    vue.retirer(plusAncienne);
    clearTimeout(minuteurs.get(plusAncienne));
    minuteurs.delete(plusAncienne);
  }
}

// ---------- Emotes ----------

let salon = "";
let essaiEmotes: ReturnType<typeof setTimeout> | undefined;
let recues: Recues = {};
/** Un service en panne est réessayé seul, de moins en moins souvent (1 à 10 min). */
async function lireEmotes(id: string, services: Service[] = SERVICES, attente = 60_000) {
  clearTimeout(essaiEmotes);
  const r = await chargerEmotes(id, services);
  if (id !== salon) return;
  if (r.rates.length < services.length) {
    emotes = fusionner(Object.assign(recues, r.recues));
    vue.maj(journal.lignes);
  }
  if (r.rates.length) essaiEmotes = setTimeout(() => void lireEmotes(id, r.rates, Math.min(attente * 2, 600_000)), attente);
}

// ---------- Chat ----------

let chat: ChatConnection | null = null;
let coupure: ReturnType<typeof setTimeout> | undefined;
function etatChat(ok: boolean) {
  clearTimeout(coupure);
  if (ok) dire("chat", "");
  // Une reconnexion rapide ne mérite pas d'alerte.
  else coupure = setTimeout(() => dire("chat", "Chat coupé, reconnexion…"), 2_000);
}
function relier() {
  chat?.close();
  chat = null;
  dire("chaine", chaine ? "" : "Aucune chaîne Twitch : relie Twitch dans les Réglages de K-OS.");
  if (!chaine) return etatChat(true);
  let moi: ChatConnection | null = null;
  // Une ancienne connexion qui finit de se fermer ne parle plus au nom de la nouvelle.
  const actuelle = () => chat === moi;
  moi = chat = connectChat(chaine.login, {
    onMessage: (m) => montrer(journal.message(m, Date.now())),
    onEvent: (e) => montrer(journal.evenement(e, Date.now())),
    onControl(c) {
      if (c.kind === "salon") {
        if (c.id !== salon) void lireEmotes((salon = c.id));
        return;
      }
      vue.barrer(c.kind === "supprime" ? journal.supprimer(c.id) : c.kind === "exclu" ? journal.exclure(c.login) : journal.vider());
    },
    // « connecting » arrive pendant connectChat, avant que `moi` existe.
    onStatus: (s) => actuelle() && etatChat(s === "connected"),
  });
}
relier();
// Sans internet, la connexion peut rester ouverte dans le vide : on repart de zéro au retour.
addEventListener("offline", () => etatChat(false));
addEventListener("online", relier);

onAnyRedemption((r) => {
  if (chaine) montrer(journal.achat(r, Date.now()));
});

// ---------- Mode et fenêtre ----------

function appliquer(e: Etat) {
  mode = e.mode;
  vue.mode(mode);
  if (mode === "jeu") vue.fermerPersonne();
  dire("raccourci", e.raccourci_ok ? "" : "Raccourci déjà pris par un autre programme. Choisis-en un autre dans les Réglages de K-OS.");
}
const auJeu = () => natif && void invoke("chat_jeu");
$("jeu").addEventListener("click", auJeu);
$("personne-fermer").addEventListener("click", () => vue.fermerPersonne());
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && mode === "souris" && !vue.fermerPersonne()) auJeu();
});
if (natif) {
  const fenetre = getCurrentWindow();
  $("bandeau").addEventListener("mousedown", (e) => e.button === 0 && void fenetre.startDragging());
  for (const d of ["North", "South", "East", "West", "NorthEast", "NorthWest", "SouthEast", "SouthWest"] as const) {
    const p = el("div", "poignee");
    p.dataset.d = d;
    p.addEventListener("mousedown", (e) => e.button === 0 && void fenetre.startResizeDragging(d));
    document.body.append(p);
  }
  await listen<Etat>("chat:mode", (e) => appliquer(e.payload));
  appliquer(await invoke<Etat>("chat_etat"));
} else $("jeu").hidden = true;

// ---------- Réglages changés dans la fenêtre principale ----------

const habiller = () => (document.body.dataset.taille = reglages.taille);
habiller();
addEventListener("storage", (e) => {
  if (e.key === CLE_REGLAGES) {
    reglages = lireReglages();
    habiller();
    journal.lignes.forEach(programmer);
  }
  if (e.key === CLE_CHAINE) {
    const avant = chaine?.login;
    chaine = lireChaine();
    if (chaine?.login === avant) return;
    minuteurs.forEach((t) => clearTimeout(t));
    minuteurs.clear();
    vue.fermerPersonne();
    vue.vider();
    journal = creerJournal();
    plusAncienne = 1;
    salon = "";
    emotes = new Map();
    recues = {};
    relier();
  }
});
