// Onglets de la page Protocoles. Un panneau caché reste dans la page : le chat,
// la file, OBS et la musique continuent quand on change d'onglet.

export type ProtoTab = "reactions" | "ecran" | "medias" | "reglages";

const KEY = "kos.protocoles.tab";
const TABS: ProtoTab[] = ["reactions", "ecran", "medias", "reglages"];

export const parseTab = (raw: string | null): ProtoTab => (TABS.includes(raw as ProtoTab) ? (raw as ProtoTab) : "reactions");

/** Boutons [data-tab] et panneaux [data-tabpanel] ; l'onglet ouvert est retenu. */
export function mountTabs(root: ParentNode, store: Storage | null): { open(t: ProtoTab, focusId?: string): void } {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-tab]")];
  const panels = [...root.querySelectorAll<HTMLElement>("[data-tabpanel]")];

  function open(t: ProtoTab, focusId?: string) {
    for (const b of buttons) {
      const on = b.dataset.tab === t;
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    }
    for (const p of panels) p.hidden = p.dataset.tabpanel !== t;
    try {
      store?.setItem(KEY, t);
    } catch {
      /* stockage refusé : l'onglet n'est pas retenu */
    }
    if (!focusId) return;
    const el = document.getElementById(focusId);
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  }

  buttons.forEach((b, i) => {
    b.addEventListener("click", () => open(parseTab(b.dataset.tab ?? null)));
    b.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const next = buttons[(i + step + buttons.length) % buttons.length];
      next.focus();
      open(parseTab(next.dataset.tab ?? null));
    });
  });

  let saved: string | null = null;
  try {
    saved = store?.getItem(KEY) ?? null;
  } catch {
    /* stockage refusé */
  }
  open(parseTab(saved));
  return { open };
}
