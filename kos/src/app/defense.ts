import { isTauri } from "@tauri-apps/api/core";
import { defenseStatus, type Status } from "../barre/defenseStatus";
import { BEAT_MS, isVisible, secondsLeft, type Fault } from "../barre/faults";
import type { FaultStore } from "../barre/faultStore";
import { createFaultView, injectTheme, type FaultView } from "../barre/faultView";
import { startHeartbeat } from "../barre/heartbeat";
import { GRACE_MS, flux, phase } from "../barre/intrusion";
import { DEFAULT_BARRE, type BarreState } from "../barre/model";
import { serverNow } from "../relog/serverTime";
import { bouton, el } from "./dom";

// K-OS Défense en haut de l'écran Live, avec les mêmes briques que defense.ts.
// Au calme : une ligne. Pendant une attaque : toute la largeur.

interface Panne {
  f: Fault;
  vue: FaultView;
  busy: boolean;
}

export interface Defense {
  /** Barre allumée et programme aux commandes : la Défense compte les pannes et se signale. */
  activer(on: boolean): void;
  /** Internet revenu : on se signale tout de suite. */
  signaler(): void;
}

export async function monterDefense(box: HTMLElement, store: FaultStore, suivi: (s: BarreState) => void): Promise<Defense> {
  injectTheme();
  const natif = isTauri() ? (await import("../barre/shell")).createShell(store, serverNow, () => dessiner()) : null;

  const resume = el("span", "df-resume");
  resume.setAttribute("role", "status");
  const erreur = el("p", "feedback err");
  const dire = (t: string) => (erreur.textContent = t);
  const arreter = bouton("Arrêter les bugs", "btn-sm", () => store.stopAll().then(() => dire(""), (e) => dire(`Arrêt impossible : ${(e as Error).message}`)));
  const jauge = el("div", "df-flux");
  const qui = el("b");
  const temps = el("time");
  const barres = Array.from({ length: 5 }, () => el("i"));
  const taux = el("span");
  jauge.append(qui, el("span", "df-gauge", "FLUX", ...barres, taux), temps);
  jauge.hidden = true;
  const pannesEl = el("div", "df-pannes");
  box.append(el("div", "df-tete", "", el("h2", "", "Défense"), resume, arreter), erreur, jauge, pannesEl);

  const pannes = new Map<string, Panne>();
  let monde: BarreState = DEFAULT_BARRE;
  let garde: Status | null = null;
  let premier = true;
  let actif = false;
  let arrets: (() => void)[] = [];
  const cle = (f: Fault) => `${f.id}:${f.attack}`;

  async function agir(p: Panne, fn: (f: Fault) => Promise<void>) {
    if (p.busy) return;
    p.busy = true;
    dessiner();
    try {
      await fn(p.f);
      dire("");
    } catch (e) {
      dire(`Réparation non envoyée : ${(e as Error).message}. Réessaie.`);
    }
    p.busy = false;
    dessiner();
  }

  function intrusion(now: number): boolean {
    const i = monde.intrusion;
    const ph = phase(i, now);
    jauge.hidden = !i || ph === "none";
    if (!i || ph === "none") return false;
    const f = flux(monde, now);
    const fini = ph === "result";
    jauge.classList.toggle("bad", fini ? i.result === "pirate" : f <= 60);
    qui.textContent = !fini ? `${ph === "repair" ? "Répare tout : " : "Intrusion : "}${i.user}.exe` : i.result === "kashiro" ? "Flux rétabli. Tu as gagné." : `Flux perdu. ${i.user}.exe a gagné.`;
    temps.textContent = fini ? "" : `${Math.max(0, Math.ceil(((ph === "open" ? i.until : i.until + GRACE_MS) - now) / 1000))} s`;
    barres.forEach((b, k) => b.classList.toggle("off", f <= k * 20));
    taux.textContent = `${f} %`;
    return true;
  }

  function dessiner() {
    const now = serverNow();
    const enCours = actif ? monde.faults.filter((f) => isVisible(f, now)) : [];
    // Dans le programme, chaque panne a sa fenêtre ; ici restent celles qui n'ont pas pu s'ouvrir.
    const ici = natif ? natif.sync(enCours) : enCours;
    const cles = new Set(ici.map(cle));
    for (const [k, p] of pannes)
      if (!cles.has(k)) {
        p.vue.el.remove();
        pannes.delete(k);
      }
    for (const f of ici) {
      let p = pannes.get(cle(f));
      if (!p) {
        const neuf: Panne = (p = {
          f,
          busy: false,
          vue: createFaultView(f, { close: () => void agir(neuf, (x) => store.close(x)), answer: (picks) => void agir(neuf, (x) => store.answer(x, picks)) }),
        });
        pannes.set(cle(f), p);
        pannesEl.append(p.vue.el);
      }
      p.f = f;
      p.vue.update(f, secondsLeft(f, now), p.busy, "");
    }
    const attaque = intrusion(now);
    const s = garde && now < garde.until ? garde : defenseStatus(null, monde, now);
    const n = enCours.length;
    const texte = n ? `${n} panne${n > 1 ? "s" : ""} à réparer` : s ? `${s.title}. ${s.text}` : "Aucune panne";
    // Le lecteur d'écran lit chaque changement : on n'écrit que ce qui change.
    if (resume.textContent !== texte) resume.textContent = texte;
    box.classList.toggle("attaque", n > 0 || attaque);
    box.classList.toggle("bad", n > 0 || s?.tone === "bad");
    arreter.hidden = !n && !attaque && s?.tone !== "info";
  }

  const battre = () => void store.beat().then(() => dire(""), (e) => dire(`Les bugs ne voient pas la Défense : ${(e as Error).message}`));

  // Pour les pannes restées dans la page : 1 à 9 cochent, Entrée valide ou appuie sur le gros bouton.
  addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || !box.closest(".on")) return;
    const a = document.activeElement;
    if (a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || (e.key === "Enter" && a instanceof HTMLButtonElement)) return;
    const ancienne = (kind: Fault["kind"]) => [...pannes.values()].filter((p) => p.f.kind === kind && !p.busy).sort((x, y) => x.f.at - y.f.at)[0];
    if ((ancienne("captcha") ?? ancienne("bouton"))?.vue.key(e.key)) e.preventDefault();
  });

  return {
    activer(on) {
      if (on === actif) return;
      actif = on;
      box.hidden = !on;
      if (!on) {
        for (const a of arrets.splice(0)) a();
        monde = DEFAULT_BARRE;
        premier = true;
        garde = null;
        return dessiner();
      }
      arrets = [
        store.watch((s) => {
          garde = (premier ? null : defenseStatus(monde, s, serverNow())) ?? garde;
          if (garde?.tone === "info" || s.faults.some((f) => !monde.faults.some((o) => o.attack === f.attack))) garde = null;
          premier = false;
          monde = s;
          dessiner();
          suivi(s);
        }),
        // Web Worker : à l'heure même quand la fenêtre est réduite ou cachée par le jeu.
        startHeartbeat(dessiner, 1000),
        startHeartbeat(battre, BEAT_MS),
      ];
    },
    signaler: () => actif && battre(),
  };
}
