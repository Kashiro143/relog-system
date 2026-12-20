import { CATALOG, TOOL_GROUPS, toolOfPage, type ToolDef, type ToolGroup, type ToolId } from "./tools.ts";

// Les 5 familles du menu : Live, Créer, Écran, Groupe (celles du catalogue) et Réglages.
// Aucun import Firebase ni DOM (testé avec node --test).

export type FamilyId = ToolGroup | "reglages";

export interface NavPage {
  page: string;
  href: string;
  icon: string;
  label: string;
  /** Une phrase, affichée au survol. */
  title: string;
  /** Outil du catalogue : caché s'il est éteint ou fermé. */
  tool?: ToolId;
  /** Page sans menu K-OS : jamais choisie d'office en cliquant sur la famille. */
  bare?: boolean;
}

export interface NavFamily {
  id: FamilyId;
  icon: string;
  label: string;
  pages: NavPage[];
}

/** Ce que la personne connectée a le droit de voir. */
export interface NavViewer {
  /** Compte relié à un membre Re:log. */
  linked: boolean;
  isOwner: boolean;
}

const toolPage = (t: ToolDef): NavPage => ({
  page: t.pages[0] ?? `tool-${t.id}`,
  href: t.href,
  icon: t.icon,
  label: t.label,
  title: t.line,
  tool: t.id,
  bare: !t.pages.length,
});

/** Outils d'une famille. Réactions se règle dans le Tableau de bord : pas d'entrée à part. */
const toolPages = (group: ToolGroup) => CATALOG.filter((t) => t.group === group && t.id !== "reactions").map(toolPage);

export function navFamilies({ linked, isOwner }: NavViewer): NavFamily[] {
  // Sans membre relié, seuls les outils du groupe ont un sens (les autres lisent ta chaîne).
  const pages: Record<FamilyId, NavPage[]> = {
    live: [
      { page: "master", href: "master.html", icon: "📊", label: "Tableau de bord", title: "Ton stream, ton bouton panique, les signaux" },
      ...(linked ? toolPages("live") : []),
    ],
    creer: linked ? toolPages("creer") : [],
    ecran: linked
      ? [...toolPages("ecran"), { page: "disposition", href: "disposition.html", icon: "🧭", label: "Disposition", title: "Placer chaque bloc de l'overlay sur ton stream" }]
      : [],
    groupe: [
      ...toolPages("groupe"),
      ...(isOwner ? [{ page: "controle", href: "controle.html", icon: "🛰", label: "Salle de contrôle", title: "Page publique à partager : tous les streams du collectif en direct", bare: true }] : []),
    ],
    reglages: [
      ...(linked ? [{ page: "obs", href: "obs.html", icon: "🧩", label: "Installer OBS", title: "Ajouter le K-OS et le Cockpit dans OBS" }] : []),
      { page: "compte", href: "compte.html", icon: "👤", label: "Mon compte", title: "Profil, style du K-OS, préférences" },
      ...(isOwner ? [{ page: "forge", href: "forge.html", icon: "👥", label: "Membres", title: "Membres, invitations, modes, clé GIPHY" }] : []),
    ],
  };
  return [...TOOL_GROUPS, { id: "reglages" as const, icon: "⚙", label: "Réglages" }]
    .map((g) => ({ ...g, pages: pages[g.id] }))
    .filter((f) => f.pages.length);
}

/** Entrée du menu qui correspond à une page (defense.html et notifs.html → Barre). */
export function navPlace(families: NavFamily[], page: string): { family: NavFamily; entry: NavPage } | null {
  const tool = toolOfPage(page)?.id;
  for (const family of families) {
    const entry = family.pages.find((p) => p.page === page || (!!tool && p.tool === tool));
    if (entry) return { family, entry };
  }
  return null;
}

/** Page ouverte en cliquant sur une famille : la dernière utilisée si elle est encore là, sinon la première. */
export function familyTarget(family: NavFamily, isVisible: (p: NavPage) => boolean, last?: string): NavPage | null {
  const shown = family.pages.filter(isVisible);
  return shown.find((p) => p.page === last && !p.bare) ?? shown.find((p) => !p.bare) ?? shown[0] ?? null;
}
