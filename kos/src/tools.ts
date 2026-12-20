// Catalogue unique des outils du K-OS : chaque outil est défini une seule fois
// ici, et le menu, le Cockpit, l'Accueil, l'overlay, la Disposition, les accès
// et l'installation OBS lisent cette liste. Aucun import Firebase (testé avec node --test).

export type ToolId =
  | "gif"
  | "room"
  | "watch"
  | "reactions"
  | "knet"
  | "directives"
  | "console"
  | "instances"
  | "protocoles"
  | "recompenses"
  | "bureau"
  | "terminal"
  | "startingsoon"
  | "barre";

export type ToolGroup = "live" | "creer" | "ecran" | "groupe";

export interface ToolDef {
  id: ToolId;
  label: string;
  icon: string;
  /** Une seule phrase : à quoi sert l'outil. */
  line: string;
  group: ToolGroup;
  /** Allumé au départ pour un membre. */
  defaultOn: boolean;
  /** Lien du menu et de la tuile. */
  href: string;
  /** Pages HTML (sans .html) couvertes par l'accès. */
  pages: string[];
  /** Onglet du Cockpit ; engine = tourne en fond. */
  cockpit?: { href: string; engine?: boolean };
  /** Couches de overlay.html (id des éléments). */
  layers?: string[];
  /** Blocs déplaçables de la Disposition (layout.ts). */
  blocks?: string[];
}

/** Familles d'outils, dans l'ordre du menu, de l'Accueil et du Cockpit. */
export const TOOL_GROUPS: { id: ToolGroup; icon: string; label: string }[] = [
  { id: "live", icon: "🔴", label: "Live" },
  { id: "creer", icon: "✨", label: "Créer" },
  { id: "ecran", icon: "🖥", label: "Écran" },
  { id: "groupe", icon: "🤝", label: "Groupe" },
];

export const CATALOG: ToolDef[] = [
  { id: "directives", icon: "📜", label: "Directives", line: "Le chat propose des défis", group: "live", defaultOn: false, href: "directives.html", pages: ["directives"], cockpit: { href: "directives.html", engine: true }, layers: ["directives-layer"], blocks: ["directives"] },
  { id: "knet", icon: "📡", label: "K-NET", line: "Le chat poste, tu valides", group: "live", defaultOn: false, href: "knet.html", pages: ["knet"], cockpit: { href: "knet.html", engine: true }, layers: ["knet-layer"], blocks: ["knet"] },
  { id: "instances", icon: "🎟", label: "Instances", line: "Le chat paie pour agir sur le live", group: "live", defaultOn: false, href: "instances.html", pages: ["instances"], cockpit: { href: "instances.html", engine: true }, layers: ["inst-layer", "inst-fx-layer", "inst-target-layer"], blocks: ["instances", "avatar"] },
  { id: "console", icon: "🛰", label: "Console agent", line: "Le chat joue sur son téléphone", group: "live", defaultOn: false, href: "console.html", pages: ["console"], cockpit: { href: "console.html", engine: true }, layers: ["console-layer"], blocks: ["console"] },
  { id: "reactions", icon: "😂", label: "Réactions", line: "Le chat lance des emojis", group: "live", defaultOn: false, href: "master.html#rx-panel", pages: [], layers: ["react-layer"], blocks: ["reactions"] },
  { id: "protocoles", icon: "⚙", label: "Protocoles", line: "Commandes et mises en scène", group: "creer", defaultOn: false, href: "protocoles.html", pages: ["protocoles"], cockpit: { href: "protocoles.html" }, layers: ["stage-layer"] },
  { id: "recompenses", icon: "🎁", label: "Récompenses", line: "Tes récompenses de points de chaîne", group: "creer", defaultOn: false, href: "recompenses.html", pages: ["recompenses"], cockpit: { href: "recompenses.html" } },
  { id: "barre", icon: "▭", label: "Barre", line: "Le programme du stream et les notifications", group: "ecran", defaultOn: false, href: "barre-dock.html", pages: ["barre-dock", "notifs", "defense"], cockpit: { href: "barre-dock.html", engine: true } },
  { id: "bureau", icon: "🖥", label: "Bureau", line: "Fenêtres autour du jeu", group: "ecran", defaultOn: false, href: "bureau.html", pages: ["bureau"], cockpit: { href: "bureau.html", engine: true } },
  { id: "terminal", icon: "💻", label: "Terminal", line: "Messages du virus", group: "ecran", defaultOn: false, href: "kashiro-terminal.html", pages: ["kashiro-terminal"], cockpit: { href: "kashiro-terminal.html" }, layers: ["signal-layer"], blocks: ["signal"] },
  { id: "startingsoon", icon: "⏳", label: "Starting soon", line: "Écran d'attente", group: "ecran", defaultOn: false, href: "starting-soon/controller.html", pages: [], cockpit: { href: "starting-soon/controller.html" } },
  { id: "gif", icon: "💬", label: "GIF", line: "Envoyer un GIF chez les autres", group: "groupe", defaultOn: true, href: "relog.html", pages: ["relog"], cockpit: { href: "relog.html" }, layers: ["gif-layer"], blocks: ["gifs"] },
  { id: "room", icon: "🎨", label: "Salons", line: "Dessiner ensemble", group: "groupe", defaultOn: true, href: "room.html", pages: ["room"], cockpit: { href: "room.html" }, layers: ["room-layer", "room-screen"] },
  { id: "watch", icon: "📺", label: "Watch-party", line: "Regarder une vidéo ensemble", group: "groupe", defaultOn: false, href: "watch.html", pages: ["watch"], cockpit: { href: "watch.html" }, layers: ["video-layer"] },
];

/** null = aucun choix enregistré (ancien compte, ou overlay qui lit avant la première connexion). */
export type ToolChoice = Partial<Record<ToolId, boolean>> | null;
export type ToolState = "on" | "off" | "locked";

export function toolById(id: ToolId): ToolDef {
  return CATALOG.find((t) => t.id === id)!;
}

/**
 * Sans choix enregistré, tout reste allumé : rien ne disparaît d'un live existant.
 * Pour le propriétaire, un outil absent de son choix (ajouté plus tard au catalogue) est allumé.
 */
export function isOn(choice: ToolChoice, id: ToolId, isOwner = false): boolean {
  if (!choice) return true;
  return choice[id] ?? (isOwner || toolById(id).defaultOn);
}

/** Choix écrit à la première connexion : tout pour le propriétaire, GIF + Salons pour un membre. */
export function seedChoice(isOwner: boolean): Record<ToolId, boolean> {
  return Object.fromEntries(CATALOG.map((t) => [t.id, isOwner || t.defaultOn])) as Record<ToolId, boolean>;
}

/** open = accès ouvert par le propriétaire ; son verrou l'emporte sur le choix du membre. */
export function toolState(choice: ToolChoice, id: ToolId, open: boolean, isOwner = false): ToolState {
  if (!open) return "locked";
  return isOn(choice, id, isOwner) ? "on" : "off";
}

export function toolOfPage(page: string): ToolDef | undefined {
  return CATALOG.find((t) => t.pages.includes(page));
}

export function toolOfBlock(block: string): ToolDef | undefined {
  return CATALOG.find((t) => t.blocks?.includes(block));
}

export type ObsItemId = "overlay" | "module" | "bureau" | "startingsoon" | "barre";
export interface ObsItem {
  id: ObsItemId;
  wanted: boolean;
  reason: string;
}

/** Ce que l'installation OBS doit poser, d'après les outils actifs. */
export function obsItems(active: (id: ToolId) => boolean, hasModule: boolean): ObsItem[] {
  const item = (id: ObsItemId, wanted: boolean, why: string): ObsItem => ({ id, wanted, reason: wanted ? "" : why });
  return [
    item("overlay", CATALOG.some((t) => t.layers?.length && active(t.id)), "aucun outil allumé"),
    item("module", hasModule, "aucun module choisi"),
    item("bureau", active("bureau"), "outil éteint"),
    item("startingsoon", active("startingsoon"), "outil éteint"),
    item("barre", active("barre"), "outil éteint"),
  ];
}
