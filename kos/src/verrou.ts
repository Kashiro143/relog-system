/**
 * Un seul onglet à la fois : `faire` démarre quand le verrou `nom` est obtenu, et il
 * est tenu tant que la page est ouverte.
 *
 * Une page quittée peut rester en mémoire, verrou compris, et la suivante attendrait
 * pour rien : il est rendu en partant. Si la page revient de la mémoire, elle se recharge.
 */
export function tenirVerrou(nom: string, faire: () => void): void {
  let rendre = () => {};
  const parti = new Promise<void>((ok) => (rendre = ok));
  addEventListener("pagehide", () => rendre());
  addEventListener("pageshow", (e) => e.persisted && location.reload());
  void navigator.locks.request(nom, () => {
    faire();
    return parti;
  });
}
