import type { ToolId } from "../tools";
import { bouton, el } from "./dom";
import { ENVOYE, GROUPES, avertissement, type Banc, type Groupe, type ResultatTest, type TestK } from "./tests";

// « Tester » : tous les tests au même endroit, rangés par ce que fait le viewer.
// Rien n'est réécrit ici : chaque test est lancé par la page de son outil.

const OUTILS = ["barre", "protocoles"] as const;
type Outil = (typeof OUTILS)[number];

export interface VueTesterCtx {
  banc(outil: Outil): Banc | null;
  allume(id: ToolId): boolean;
  emojis: { id: string; emoji: string; nom: string }[];
  emoji(id: string): Promise<unknown>;
  /** Adresse de la barre, sans le son. */
  apercu: string;
}

const RELIRE_MS = 1000;
const W = 1920;

export function monterTester(vue: HTMLElement, d: VueTesterCtx) {
  const alerte = el("p", "ts-alerte");
  alerte.setAttribute("role", "status");
  const groupes = el("div");
  const ecran = el("div", "ts-ecran");
  const cote = el("aside", "cote", "", el("section", "rg-part", "", el("h2", "", "Aperçu de la barre"), ecran));
  vue.replaceChildren(el("h1", "rg-titre", "Tester"), alerte, el("div", "layout", "", groupes, cote));

  const taille = () => ecran.style.setProperty("--z", String(ecran.clientWidth / W));
  new ResizeObserver(taille).observe(ecran);

  let minuterie: ReturnType<typeof setInterval> | undefined;
  let cle = "";
  /** Dernier résultat de chaque test, gardé si la liste se redessine. */
  const resultats = new Map<string, ResultatTest>();
  const lignes = new Map<string, HTMLElement>();

  function dire(k: string, r: ResultatTest) {
    resultats.set(k, r);
    const p = lignes.get(k);
    if (!p) return;
    p.className = `feedback ${r.ok ? "ok" : "err"}`;
    p.textContent = r.texte;
  }
  const lancer = (outil: Outil, t: TestK, k: string, fin?: () => number | undefined) => async () => {
    const banc = d.banc(outil);
    if (!banc) return dire(k, { ok: false, texte: "Cet outil n'est pas prêt. Réessaie dans un instant." });
    dire(k, await banc.lancer(t.id, fin?.()).catch((e) => ({ ok: false, texte: `Test non envoyé : ${(e as Error).message}` })));
  };
  function retour(k: string) {
    const p = el("p", "feedback");
    p.setAttribute("role", "status");
    lignes.set(k, p);
    const r = resultats.get(k);
    if (r) dire(k, r);
    return p;
  }

  function petits(k: string, boutons: HTMLElement[]) {
    return el("div", "rg-ligne", "", el("div", "ts-petits", "", ...boutons), retour(k));
  }
  function ligne(outil: Outil, t: TestK) {
    const k = `${outil}/${t.id}`;
    const actions = el("div", "btn-row");
    let choix: HTMLSelectElement | undefined;
    if (t.fins?.length) {
      choix = el("select");
      choix.setAttribute("aria-label", `Fin de ${t.nom}`);
      choix.append(new Option("Au hasard", ""), ...t.fins.map((f, i) => new Option(f, String(i))));
      actions.append(choix);
    }
    const b = bouton("Tester", "btn-sm", lancer(outil, t, k, () => (choix?.value ? Number(choix.value) : undefined)));
    b.setAttribute("aria-label", `Tester : ${t.nom}`);
    actions.append(b);
    return el("div", "rg-ligne", "", el("div", "rg-texte", "", el("h3", "", t.nom), el("p", "rg-aide", t.dit)), actions, retour(k));
  }

  function dessiner() {
    const bancs = OUTILS.filter((o) => d.allume(o)).map((o) => ({ o, tests: d.banc(o)?.liste() ?? null }));
    const emojis = d.allume("reactions");
    const neuve = JSON.stringify([bancs, emojis]);
    if (neuve === cle) return;
    cle = neuve;
    lignes.clear();
    const de: Record<Groupe, Outil> = { chat: "barre", bug: "barre", reaction: "protocoles" };
    const parts = GROUPES.flatMap((g) => {
      const banc = bancs.find((b) => b.o === de[g.id]);
      const contenu: HTMLElement[] = [];
      if (banc && !banc.tests) contenu.push(el("p", "rg-ligne rg-aide", "Chargement…"));
      const tests = banc?.tests?.filter((t) => t.groupe === g.id) ?? [];
      if (tests.length && g.id === "chat") contenu.push(petits(g.id, tests.map((t) => bouton(t.nom, "btn-sm", lancer(banc!.o, t, g.id)))));
      else contenu.push(...tests.map((t) => ligne(banc!.o, t)));
      if (g.id === "reaction" && emojis)
        contenu.push(
          petits(
            "emojis",
            d.emojis.map((e) => {
              const b = bouton(`${e.emoji} ${e.nom}`, "btn-sm", async () => dire("emojis", await d.emoji(e.id).then(() => ({ ok: true, texte: ENVOYE }), (x) => ({ ok: false, texte: `Test non envoyé : ${(x as Error).message}` }))));
              return b;
            }),
          ),
        );
      if (!contenu.length) return [];
      return [el("section", "rg-part", "", el("h2", "", g.titre), el("p", "rg-aide ts-ou", g.ou), el("div", "rg-liste", "", ...contenu))];
    });
    groupes.replaceChildren(...(parts.length ? parts : [el("p", "rg-aide", "Rien à tester ici : aucun outil n'est allumé, ou K-OS pilote ton live depuis une autre fenêtre.")]));
    cote.hidden = !d.allume("barre");
  }

  return {
    ouvrir() {
      if (minuterie) return;
      dessiner();
      minuterie = setInterval(dessiner, RELIRE_MS);
      const f = el("iframe");
      f.title = "Aperçu de la barre";
      f.tabIndex = -1;
      f.src = d.apercu;
      ecran.replaceChildren(f);
      taille();
    },
    /** L'aperçu s'arrête : rien ne tourne derrière le jeu. */
    fermer() {
      clearInterval(minuterie);
      minuterie = undefined;
      ecran.replaceChildren();
    },
    outils() {
      if (minuterie) dessiner();
    },
    etat(e: { stream: boolean | null; coupe: boolean }) {
      const texte = avertissement(e);
      if (alerte.textContent !== texte) alerte.textContent = texte;
      alerte.hidden = !texte;
    },
  };
}
