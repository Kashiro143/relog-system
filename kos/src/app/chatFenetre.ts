import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { get, ref } from "firebase/database";
import { garderChaine, garderReglages, lireReglages, type ReglagesChat } from "../chat/reglages";
import { db } from "../firebase";
import { current, onTwitchChange } from "../twitch/auth";

// Allume et éteint la fenêtre du chat (chat.rs), et lui dit quelle chaîne lire.
// Elle s'ouvre même si K-OS pilote ailleurs : elle ne fait que lire.

export interface EtatChat {
  ouvert: boolean;
  mode: "jeu" | "souris";
  raccourci_ok: boolean;
}
export interface ChatFenetre {
  /** Garde les réglages et les applique. Rejette si la fenêtre n'a pas pu s'ouvrir. */
  regler(r: ReglagesChat): Promise<void>;
  basculer(): Promise<void>;
  onEtat(cb: (e: EtatChat) => void): void;
}

const CLE_PLACE = "kos.chat.place";

export function suivreChat(membre: string): ChatFenetre {
  let etat: EtatChat = { ouvert: false, mode: "jeu", raccourci_ok: true };
  const ecoutes = new Set<(e: EtatChat) => void>();
  const dire = (e: EtatChat) => {
    etat = e;
    for (const cb of ecoutes) cb(e);
  };

  /** Fermetures demandées ici : les autres viennent de Kashiro (Alt+F4). */
  let fermetures = 0;
  void listen<EtatChat>("chat:mode", ({ payload: e }) => {
    if (!e.ouvert) {
      if (fermetures) return void fermetures--;
      garderReglages({ ...lireReglages(), on: false });
    }
    dire(e);
  });
  void listen("chat:place", ({ payload }) => localStorage.setItem(CLE_PLACE, JSON.stringify(payload)));
  const place = () => {
    try {
      return JSON.parse(localStorage.getItem(CLE_PLACE) ?? "null");
    } catch {
      return null;
    }
  };

  async function appliquer() {
    const r = lireReglages();
    if (r.on) return dire(await invoke<EtatChat>("chat_ouvrir", { raccourci: r.raccourci, place: place() }));
    if (!etat.ouvert) return;
    fermetures++;
    await invoke("chat_fermer");
    dire({ ...etat, ouvert: false });
  }
  /** Un geste à la fois : éteindre puis rallumer vite ne se croise pas. */
  let file: Promise<void> = Promise.resolve();
  const suivant = () => {
    const p = file.then(appliquer);
    file = p.catch(() => {});
    return p;
  };

  async function chercherChaine() {
    const s = current();
    const noms = await get(ref(db, `registry/users/${membre}`)).then((x) => x.val() as { name?: string; twitch?: string } | null, () => null);
    const login = (s?.login ?? noms?.twitch ?? "").trim().replace(/^[@#]/, "").toLowerCase();
    if (login) garderChaine({ login, noms: [...new Set([login, s?.name, noms?.name].filter((n): n is string => !!n))] });
    // Fiche illisible (pas d'internet) : on garde la dernière chaîne connue.
    else if (noms) garderChaine(null);
  }

  onTwitchChange(() => void chercherChaine());
  void chercherChaine().finally(() => suivant().catch((e) => console.warn("chat", e)));

  return {
    regler(r) {
      garderReglages(r);
      return suivant();
    },
    basculer: () => invoke("chat_basculer"),
    onEtat(cb) {
      ecoutes.add(cb);
      cb(etat);
    },
  };
}
