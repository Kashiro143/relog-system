import { watchMission } from "../console/data";
import type { Mission } from "../console/model";
import { addRule, dropProposal, endDefi, startDefi, watchInbox, watchLive, watchRules, watchSettings } from "../directives/data";
import { LIMITS, DEFAULT_SETTINGS, activeRules, clock, type Live, type Proposal, type Rule } from "../directives/model";
import { watchOpen, watchQueue } from "../instances/data";
import { approve, removePost, watchPosts, type PostMap } from "../knet/knet";
import { BUGS, type BarreState } from "../barre/model";
import { serverNow } from "../relog/serverTime";
import type { ToolId } from "../tools";
import { resolveRedemption } from "../twitch/rewards";
import { lireManuels, noterManuel, viderManuels, watchManuels } from "./coupeLive";
import { bouton, el } from "./dom";
import { aTraiter, ajouter, type Evenement, type Ligne, type Voyant } from "./live";

// Le tableau de bord, sous la Défense : ce qui bloque, ce qui attend une décision, ce
// qui tourne, ce qui vient de se passer. Aucun réglage ici.

export interface VueLive {
  defense: HTMLElement;
  /** Barre change (reçue par la Défense). */
  barre(s: BarreState): void;
  outils(allume: (id: ToolId) => boolean): void;
  voyants(v: Voyant[]): void;
  noter(e: Evenement): void;
  message(lignes: string[], ton: "ok" | "err"): void;
}

export function monterLive(vue: HTMLElement, membre: string, on: { action(id: NonNullable<Voyant["action"]>["id"]): unknown; compter(n: number): void; passer(): Promise<{ ok: boolean; texte: string }> }): VueLive {
  const partie = (titre: string) => {
    const liste = el("div", "lv-liste");
    const s = el("section", "lv-part", "", el("h2", "", titre), liste);
    s.hidden = true;
    return { s, liste, poser: (n: Node[]) => (liste.replaceChildren(...n), (s.hidden = !n.length)) };
  };
  const mot = el("div", "lv-mot");
  mot.setAttribute("role", "status");
  const alertes = el("div", "lv-alertes");
  const defense = el("section", "df");
  defense.hidden = true;
  const attente = partie("À traiter");
  const manuel = partie("À rembourser à la main sur Twitch");
  const enCours = partie("En cours");
  const passe = partie("Vient de se passer");
  // Ces deux parties restent en place : l'écran ne saute pas quand elles se remplissent.
  const calme = el("p", "lv-calme", "Rien à traiter pour le moment.");
  attente.s.append(calme);
  const rien = el("p", "lv-calme", "Les subs, les bits, les raids et les bugs s'inscriront ici.");
  passe.s.append(rien);
  attente.s.hidden = passe.s.hidden = false;
  vue.replaceChildren(el("h1", "rg-titre", "Tableau de bord"), defense, mot, alertes, el("div", "lv-cols", "", el("div", "", "", attente.s, manuel.s, enCours.s), passe.s));

  let allume: (id: ToolId) => boolean = () => false;
  let inbox: Record<string, Proposal> = {};
  let posts: PostMap = {};
  let regles: Record<string, Rule> = {};
  let minutes = DEFAULT_SETTINGS.minutes;
  let defi: Live | null = null;
  let mission: Mission | null = null;
  let instances = { ouvertes: 0, attente: 0 };
  let barre: BarreState | null = null;
  let journal: Evenement[] = [];

  function message(lignes: string[], ton: "ok" | "err") {
    mot.replaceChildren(...lignes.map((l) => el("p", `feedback ${ton}`, l)));
  }
  const essayer = async (p: () => Promise<unknown>, bien: string) => {
    try {
      await p();
      message(bien ? [bien] : [], "ok");
      return true;
    } catch (e) {
      message([`Refusé : ${(e as Error).message}`], "err");
      return false;
    }
  };

  // ---------- À traiter ----------

  async function accepter(l: Ligne) {
    if (l.source === "knet") return void (await essayer(() => approve(l.id), "Message publié."));
    const p = inbox[l.id];
    if (!p) return;
    if (p.kind === "regle" && activeRules(regles, serverNow()).length >= LIMITS.rules) return message([`${LIMITS.rules} règles au plus : retires-en une dans Directives.`], "err");
    const duree = p.minutes ?? (p.kind === "defi" ? minutes : 0);
    const fait = await essayer(
      () => (p.kind === "defi" ? startDefi(membre, l.id, { text: p.text, by: p.by, minutes: duree, onZero: "lost" }) : addRule(membre, l.id, { text: p.text, by: p.by, minutes: duree })),
      p.kind === "defi" ? "Défi lancé." : "Règle affichée.",
    );
    if (fait && p.reward) resolveRedemption(p.reward, l.id, "FULFILLED").catch(() => {});
  }

  async function refuser(l: Ligne) {
    if (l.source === "knet") return void (await essayer(() => removePost(l.id), "Message refusé."));
    const p = inbox[l.id];
    if (!p || !(await essayer(() => dropProposal(membre, l.id), "Refusé.")) || p.mod) return;
    try {
      if (!p.reward) throw new Error();
      await resolveRedemption(p.reward, l.id, "CANCELED");
      message(["Refusé, points remboursés ✓"], "ok");
    } catch {
      noterManuel(membre, p.by, p.kind === "defi" ? "Défi" : "Règle");
    }
  }

  const lignes = new Map<string, HTMLElement>();
  function dessinerAttente() {
    const liste = aTraiter(allume("directives") ? inbox : {}, allume("knet") ? posts : {}, membre);
    const cles = new Set(liste.map((l) => l.source + l.id));
    for (const k of lignes.keys()) if (!cles.has(k)) lignes.delete(k);
    const occupe = defi?.state === "live";
    const noeuds = liste.map((l) => {
      const k = l.source + l.id;
      let n = lignes.get(k);
      if (!n) {
        const oui = bouton("Accepter", "primary btn-sm", () => accepter(l));
        oui.dataset.sorte = l.source === "directives" ? inbox[l.id].kind : "";
        n = el("div", "lv-ligne", "", el("p", "", "", el("b", "", l.qui), ` ${l.sorte} : « ${l.texte} »`), el("div", "btn-row", "", oui, bouton("Refuser", "btn-sm", () => refuser(l))));
        lignes.set(k, n);
      }
      // Un seul défi à la fois.
      const oui = n.querySelector<HTMLButtonElement>("[data-sorte]")!;
      const bloque = occupe && oui.dataset.sorte === "defi";
      oui.setAttribute("aria-disabled", String(bloque));
      oui.title = bloque ? "Termine d'abord le défi en cours" : "";
      return n;
    });
    // Même liste : on ne touche à rien, pour garder le bouton choisi au clavier.
    if (noeuds.length !== attente.liste.children.length || noeuds.some((n, i) => n !== attente.liste.children[i])) attente.liste.replaceChildren(...noeuds);
    attente.s.querySelector("h2")!.textContent = liste.length ? `À traiter (${liste.length})` : "À traiter";
    calme.hidden = liste.length > 0;
    on.compter(liste.length);
  }

  // ---------- En cours ----------

  async function passer() {
    const r = await on.passer().catch((e) => ({ ok: false, texte: `Le jeu n'a pas changé : ${(e as Error).message}` }));
    message([r.texte], r.ok ? "ok" : "err");
  }

  let cleEnCours = "";
  function dessinerEnCours() {
    const l: [string, string, Node[]][] = [];
    if (allume("barre") && barre?.current.name) {
      const suite = barre.next[0]?.name;
      l.push(["Jeu", `${barre.current.name}${suite ? `, ensuite ${suite}` : ""}`, suite ? [bouton("Passer au suivant", "btn-sm", passer)] : []]);
    }
    if (allume("directives") && defi?.state === "live") {
      const { id } = defi;
      l.push(["Défi", defi.text, [bouton("Réussi", "btn-sm", () => essayer(() => endDefi(membre, id, "won"), "")), bouton("Échoué", "btn-sm", () => essayer(() => endDefi(membre, id, "lost"), ""))]]);
    }
    if (allume("console") && mission?.state === "live") l.push(["Mission", mission.title, []]);
    if (allume("instances") && instances.ouvertes + instances.attente) l.push(["Instances", `${instances.ouvertes} ouverte${instances.ouvertes > 1 ? "s" : ""}${instances.attente ? `, ${instances.attente} en attente` : ""}`, []]);
    const cle = JSON.stringify([l.map(([a, b]) => [a, b]), defi?.id]);
    if (cle !== cleEnCours) {
      cleEnCours = cle;
      enCours.poser(l.map(([nom, texte, actions]) => el("div", "lv-ligne", "", el("p", "", "", el("b", "", nom), ` ${texte} `, ...(nom === "Défi" ? [el("time")] : [])), ...(actions.length ? [el("div", "btn-row", "", ...actions)] : []))));
    }
    const t = enCours.liste.querySelector("time");
    if (t) t.textContent = defi?.endsAt ? clock(defi.endsAt - serverNow()) : "";
  }

  // ---------- Le reste ----------

  function noter(e: Evenement) {
    journal = ajouter(journal, e);
    rien.hidden = true;
    passe.liste.replaceChildren(...journal.map((x) => el("p", "lv-passe", "", el("time", "", new Date(x.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })), ` ${x.texte}`)));
  }

  watchManuels(membre, () => {
    const l = lireManuels(membre);
    manuel.poser(
      l.length
        ? [
            ...l.map((m) => el("p", "lv-ligne", "", el("span", "", "", el("b", "", m.pseudo), ` : ${m.recompense}`))),
            bouton("C'est fait, vider la liste", "btn-sm", () => viderManuels(membre)),
          ]
        : [],
    );
  });
  watchInbox(membre, (i) => ((inbox = i), dessinerAttente()));
  watchPosts((p) => ((posts = p), dessinerAttente()));
  watchRules(membre, (r) => (regles = r));
  watchSettings(membre, (s) => (minutes = s.minutes));
  watchLive(membre, (l) => {
    defi = l;
    if (l && l.state !== "live" && l.endedAt) noter({ id: `defi-${l.id}`, at: l.endedAt, texte: `Défi ${l.state === "won" ? "réussi" : "échoué"} : « ${l.text} »` });
    dessinerAttente();
    dessinerEnCours();
  });
  watchMission(membre, (m) => ((mission = m), dessinerEnCours()));
  watchOpen(membre, (o) => {
    instances.ouvertes = Object.keys(o).length;
    for (const [uid, i] of Object.entries(o)) noter({ id: `inst-${uid}-${i.startedAt}`, at: i.startedAt, texte: `${i.name} a ouvert une instance` });
    dessinerEnCours();
  });
  watchQueue(membre, (q) => ((instances.attente = Object.keys(q).length), dessinerEnCours()));
  setInterval(dessinerEnCours, 1000);

  return {
    defense,
    barre(s) {
      barre = s;
      const e = s.event;
      const bug = e && (e.kind === "bug" || e.kind === "hack") && BUGS.find((b) => b.id === e.text);
      if (bug) noter({ id: `barre-${e.seq}`, at: e.at, texte: `${e.user ?? "Un essai"} a lancé « ${bug.title} »` });
      dessinerEnCours();
    },
    outils(f) {
      allume = f;
      dessinerAttente();
      dessinerEnCours();
    },
    voyants(v) {
      const cle = JSON.stringify(v);
      if (alertes.dataset.cle === cle) return;
      alertes.dataset.cle = cle;
      alertes.replaceChildren(
        ...v
          .filter((x) => x.ton === "bad" || x.id === "moteur")
          .map((x) => el("div", `lv-alerte ${x.ton}`, "", el("span", "", x.texte), ...(x.action ? [bouton(x.action.texte, "btn-sm", () => on.action(x.action!.id))] : []))),
      );
    },
    noter,
    message,
  };
}
