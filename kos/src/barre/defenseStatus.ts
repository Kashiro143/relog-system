// La ligne d'état de K-OS Défense : le résultat d'une réparation, ou ce qui se
// passe à l'écran sans rien à réparer. Logique pure (defenseStatus.test.ts).

import { epreuvePhase } from "./epreuve.ts";
import { BUTTONS, attackOf, diffFaults, isLive, isVisible } from "./faults.ts";
import { EFFECT_MS } from "./intrusion.ts";
import { BUGS, type BarreState } from "./model.ts";
import { activeEffets } from "./variants.ts";

export interface Status {
  title: string;
  text: string;
  tone: "ok" | "bad" | "info";
  until: number;
}

const RESULT_MS = 5_000;

/** `prev` : état d'avant, pour repérer ce qui vient de changer. null : seulement ce qui est en cours. */
export function defenseStatus(prev: BarreState | null, s: BarreState, now: number): Status | null {
  const result = (tone: "ok" | "bad", title: string, text: string): Status => ({ tone, title, text, until: now + RESULT_MS });
  if (prev) {
    if (s.effets.stop > prev.effets.stop) return result("ok", "Tout est arrêté", "Plus aucun bug en cours.");
    const t = s.epreuve;
    if (t?.result && !(prev.epreuve?.seq === t.seq && prev.epreuve.result)) {
      if (t.kind === "surcharge") return t.result === "gagne" ? result("ok", "Énergie délestée", `Bouclier prêt : le prochain bug de ${t.user} sera bloqué.`) : result("bad", "Fusible grillé", "Les bugs comptent double pendant 30 s.");
      return t.result === "gagne" ? result("ok", "Corruption chassée", "Le K-OS est rechargé.") : result("bad", "La corruption s'installe", "Elle garde les bords du stream un moment.");
    }
    if (s.event?.kind === "info" && s.event.text === "bouclier" && s.event.seq !== prev.event?.seq) return result("ok", "Bug bloqué", `Le bouclier a renvoyé le bug de ${s.event.user ?? "ce viewer"}.`);
    // Pendant une intrusion, le bandeau et la jauge parlent déjà.
    const d = diffFaults(prev.faults.filter((f) => f.until), s.faults, now);
    const captcha = (list: typeof d.failed) => list.some((f) => f.kind === "captcha");
    if (captcha(d.failed)) return result("bad", "Accès refusé", "Le virus se répand sur le stream.");
    if (captcha(d.expired)) return result("bad", "Trop lent", "Le virus se répand sur le stream.");
    const r = s.effets.restes;
    if (r && r.until > (prev.effets.restes?.until ?? 0)) return result("bad", "Débordement", `${r.n} fenêtre${r.n > 1 ? "s" : ""} de ${r.user} reste${r.n > 1 ? "nt" : ""} 30 s sur le stream.`);
    if (captcha(d.repaired)) return result("ok", "Accès autorisé", "Tu n'es pas un robot. Juste un virus.");
    const button = d.repaired.find((f) => f.kind === "bouton");
    if (button) return result("ok", BUTTONS[button.n]?.done || "Réparé", "Bien joué, le stream l'a vu.");
    if (d.repaired.length && !s.faults.some((f) => isLive(f, now))) return result("ok", "Bureau propre", "Tout est fermé à temps.");
  }
  if (s.faults.some((f) => isVisible(f, now))) return null;
  const trial = epreuvePhase(s.epreuve, now);
  if (trial === "joue") return null;
  if (trial === "arrive") return { tone: "info", title: s.epreuve!.kind === "surcharge" ? "Surcharge" : "Corruption", text: `Lancée par ${s.epreuve!.user}. Prépare-toi : un bouton arrive.`, until: s.epreuve!.from };
  const e = s.event;
  const ms = e && e.text in EFFECT_MS ? EFFECT_MS[e.text as keyof typeof EFFECT_MS] : 0;
  const soon = e && s.faults.find((f) => f.kind === "bouton" && f.attack === attackOf(e.seq) && isLive(f, now));
  if (e && soon) return { tone: "info", title: BUGS.find((b) => b.id === e.text)?.title ?? "Bug en cours", text: `Lancé par ${soon.user}. Prépare-toi : un bouton arrive.`, until: soon.from ?? now };
  if (e && ms && now < e.at + ms) return { tone: "info", title: BUGS.find((b) => b.id === e.text)!.title, text: `Lancé par ${e.user ?? "Agent_Test"}. Rien à réparer, ça passe tout seul.`, until: e.at + ms };
  const a = activeEffets(s.effets, now);
  if (a.fusible) return { tone: "bad", title: "Bugs doublés", text: "Le fusible a sauté. Il se répare tout seul.", until: s.effets.fusible!.until };
  if (a.bords) return { tone: "bad", title: "Bords corrompus", text: "La corruption finit par partir toute seule.", until: s.effets.bords!.until };
  if (a.patch !== null) return { tone: "info", title: "Patch installé", text: "Ta barre redevient normale toute seule.", until: s.effets.patch!.until };
  if (a.travers) return { tone: "info", title: "Barre de travers", text: "Elle se redresse toute seule.", until: s.effets.travers!.until };
  return null;
}
