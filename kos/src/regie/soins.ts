import { startHeartbeat } from "../barre/heartbeat";
import { checkAutoRevive, watchTeam, type Team } from "../modules/pokemmo/data";
import { watchActors } from "../registry";

/** Remet en forme les blessés dont le temps est écoulé, même quand la Régie n'est pas ouverte. */
export function tenirSoins(moi: string, proprietaire: boolean): () => void {
  const suivis = new Map<string, { team: Team; stop: () => void }>();
  const arret = watchActors((actors) => {
    const voulus = Object.values(actors).filter((a) => a?.id && a.currentMode === "pokemmo" && (proprietaire || a.id === moi)).map((a) => a.id);
    for (const [id, s] of suivis) if (!voulus.includes(id)) (s.stop(), suivis.delete(id));
    for (const id of voulus) {
      if (suivis.has(id)) continue;
      const s = { team: {} as Team, stop: () => {} };
      suivis.set(id, s);
      s.stop = watchTeam(id, (t) => (s.team = t));
    }
  });
  const horloge = startHeartbeat(() => {
    for (const [id, s] of suivis) checkAutoRevive(id, s.team).catch(() => {});
  }, 5000);
  return () => {
    horloge();
    arret();
    for (const s of suivis.values()) s.stop();
    suivis.clear();
  };
}
