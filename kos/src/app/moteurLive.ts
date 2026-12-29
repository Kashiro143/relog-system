import { onDisconnect, onValue, ref, runTransaction, serverTimestamp } from "firebase/database";
import { startHeartbeat } from "../barre/heartbeat";
import { db } from "../firebase";
import { serverNow } from "../relog/serverTime";
import { BATTEMENT_MS, avis, type Avis, type Bail, type Role } from "./moteur";
import { tenirVerrou } from "../verrou";
import { dansProgramme } from "./programme";

// Prise de main, renouvelée toutes les 20 s. Voir moteur.ts pour les règles.

/** attente : quelqu'un d'autre pilote ; sans-regles : la base refuse, on démarre comme avant. */
export type EtatMoteur = "attente" | "pilote" | "sans-regles";

/** Une main libérée peut être aussitôt reprise par son propriétaire : une page lui laisse ce temps. */
const POLITESSE_MS = 3_000;
const ID_PAGE = "kos.moteur.id";

/** Toutes les pages d'un même navigateur comptent pour une : leurs verrous évitent déjà les doublons. */
function idPage(): string {
  try {
    const garde = localStorage.getItem(ID_PAGE) ?? crypto.randomUUID();
    localStorage.setItem(ID_PAGE, garde);
    return garde;
  } catch {
    return crypto.randomUUID();
  }
}

/** Suit la main et la prend quand c'est permis. `cb` est appelé à chaque changement. */
export function tenirMoteur(membre: string, role: Role, type: Bail["type"], cb: (etat: EtatMoteur, bail: Bail | null) => void): void {
  const chemin = ref(db, `relog/moteur/${membre}/${role}`);
  const moi = { id: type === "programme" ? crypto.randomUUID() : idPage(), type, pilote: false, ouvre: true };
  let bail: Bail | null = null;
  let lu = false;
  let joignable = false;
  let refuse = false;
  let enCours = false;
  let politesse: ReturnType<typeof setTimeout> | undefined;
  let dernier = "";

  const dire = () => {
    const etat: EtatMoteur = refuse ? "sans-regles" : moi.pilote ? "pilote" : "attente";
    const cle = `${etat}/${etat === "attente" ? bail?.type : ""}`;
    if (cle === dernier) return;
    dernier = cle;
    cb(etat, bail);
  };
  const refuser = () => {
    refuse = true;
    dire();
  };

  async function tour() {
    if (refuse || enCours || !lu) return;
    const prevu = avis(bail, moi, serverNow(), joignable);
    if (!joignable || prevu === "attendre") return dire();
    enCours = true;
    let fait: Avis = prevu;
    try {
      // La décision est reprise sur la valeur du serveur : deux programmes ne gagnent jamais ensemble.
      const r = await runTransaction(
        chemin,
        (cur: Bail | null) => {
          fait = avis(cur, moi, serverNow(), true);
          return fait === "prendre" || fait === "garder" ? { id: moi.id, type: moi.type, at: serverTimestamp() } : undefined;
        },
        { applyLocally: false },
      );
      moi.ouvre = false;
      const avant = moi.pilote;
      moi.pilote = r.committed;
      if (r.committed && !avant) void onDisconnect(chemin).remove().catch(() => {});
      if (!r.committed && avant) void onDisconnect(chemin).cancel().catch(() => {});
      if (!r.committed) bail = (r.snapshot.val() as Bail | null) ?? bail;
      dire();
    } catch (e) {
      // Coupure pendant l'écriture : on réessaie au battement suivant. Refus des règles : comme avant.
      if (/permission/i.test((e as Error).message)) refuser();
    } finally {
      enCours = false;
    }
  }

  const reagir = () => {
    if (!lu) return;
    const a = avis(bail, moi, serverNow(), joignable);
    if (a === "prendre" && moi.type === "page" && !moi.pilote && !moi.ouvre) {
      politesse ??= setTimeout(() => {
        politesse = undefined;
        void tour();
      }, POLITESSE_MS);
      return;
    }
    if (a === "garder" && moi.pilote) return; // renouvelé par le battement
    if (a === "attendre") moi.ouvre = false;
    void tour();
  };

  onValue(ref(db, ".info/connected"), (s) => {
    joignable = s.val() === true;
    // L'annulation posée avant une coupure a servi : on la repose.
    if (joignable && moi.pilote) void onDisconnect(chemin).remove().catch(() => {});
    reagir();
  });
  onValue(
    chemin,
    (s) => {
      bail = s.val() as Bail | null;
      lu = true;
      reagir();
    },
    refuser,
  );
  startHeartbeat(() => {
    if (moi.pilote) void tour();
    else reagir();
  }, BATTEMENT_MS);
}

const VOIX_AILLEURS = "Une autre fenêtre lit déjà Protocoles. Celle-ci attend.";

function bandeau(texte: string | null) {
  let el = document.getElementById("kos-moteur");
  if (!texte) return el?.remove();
  if (!el) {
    el = document.createElement("div");
    el.id = "kos-moteur";
    el.setAttribute("role", "status");
    el.style.cssText = "position:sticky;top:0;z-index:60;padding:8px 14px;background:#ffd34d;color:#00102a;font:600 13px/1.4 system-ui,sans-serif;text-align:center";
    document.body.prepend(el);
  }
  el.textContent = texte;
}

/**
 * Lance `demarrer` une seule fois, quand cette page a la main. Dans le programme,
 * c'est lui qui la tient et qui n'ouvre les outils qu'à ce moment-là.
 * Céder la main recharge la page : tout ce qui tournait s'arrête proprement.
 */
export function quandJePilote(membre: string, role: Role, demarrer: () => void): void {
  if (role === "live" && dansProgramme()) return demarrer();
  if (role === "voix" && "locks" in navigator) {
    // Deux onglets du même navigateur portent le même nom : un verrou les départage. Il se libère à la fermeture.
    const patience = setTimeout(() => bandeau(VOIX_AILLEURS), 500);
    tenirVerrou(`kos.voix.${membre}`, () => {
      clearTimeout(patience);
      bandeau(null);
      suivreMain(membre, role, demarrer);
    });
    return;
  }
  suivreMain(membre, role, demarrer);
}

function suivreMain(membre: string, role: Role, demarrer: () => void): void {
  let lance = false;
  tenirMoteur(membre, role, dansProgramme() ? "programme" : "page", (etat, bail) => {
    if (etat === "attente") {
      if (lance) return location.reload();
      return bandeau(role === "voix" ? VOIX_AILLEURS : bail?.type === "programme" ? "Le programme K-OS pilote ton live. Ici, tu peux seulement régler." : "Une autre page K-OS pilote déjà ton live. Ici, tu peux seulement régler.");
    }
    bandeau(null);
    if (lance) return;
    lance = true;
    demarrer();
  });
}
