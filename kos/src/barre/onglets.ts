/** Onglets de la page Barre : un panneau caché reste dans la page, le chat et les achats continuent. */
export function monterOnglets(liste: HTMLElement): void {
  const onglets = [...liste.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const ouvrir = (choisi: HTMLButtonElement) => {
    for (const t of onglets) {
      const on = t === choisi;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")!)!.hidden = !on;
    }
  };
  onglets.forEach((t, i) => {
    t.addEventListener("click", () => ouvrir(t));
    t.addEventListener("keydown", (e) => {
      const pas = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!pas) return;
      e.preventDefault();
      const suivant = onglets[(i + pas + onglets.length) % onglets.length];
      suivant.focus();
      ouvrir(suivant);
    });
  });
  ouvrir(onglets[0]);
}
