// Catalogue des styles du K-OS : un seul choix par compte, qui habille à la
// fois l'interface (theme.css, data-kos-theme) et l'overlay du stream
// (overlay/ovStyles.css, data-ov-style). Aucun import Firebase (testé avec node --test).

export type StyleId = "cockpit" | "terminal" | "holo" | "fantasy" | "sobre" | "cloudy" | "minimal" | "arcade" | "cozy";

export interface StyleDef {
  id: StyleId;
  label: string;
  hint: string;
  /** Fond clair : textes sombres. */
  light: boolean;
  /** Paramètre family=… de Google Fonts, ou null si aucune police à charger. */
  fonts: string | null;
}

export const STYLES: StyleDef[] = [
  { id: "cockpit", label: "Cockpit", hint: "Néon cyan et bleu nuit, comme les overlays de Kashiro.", light: false, fonts: null },
  { id: "terminal", label: "Terminal", hint: "Vieux PC : phosphore vert, tout en terminal.", light: false, fonts: "family=VT323" },
  { id: "holo", label: "Holo verre", hint: "Verre translucide, coins ronds, calme.", light: false, fonts: null },
  { id: "fantasy", label: "Fantasy", hint: "Violet profond, filets d'or et néon rose.", light: false, fonts: "family=Cinzel:wght@500;700" },
  { id: "sobre", label: "Sobre", hint: "Laque sombre, filets dorés, sceau rouge. Posé et solennel.", light: false, fonts: "family=Shippori+Mincho:wght@500;700" },
  { id: "cloudy", label: "Cloudy", hint: "Blanc nacré et ciel pastel, doux et aérien.", light: true, fonts: "family=Quicksand:wght@400;600" },
  { id: "minimal", label: "Minimal", hint: "Blanc et noir, net, sans effet. Passe partout.", light: true, fonts: "family=Inter:wght@600;800" },
  { id: "arcade", label: "Arcade rétro", hint: "Pixels, jaune et cyan, bords épais.", light: false, fonts: "family=Pixelify+Sans:wght@400;600;700&family=Press+Start+2P" },
  { id: "cozy", label: "Cozy", hint: "Pêche et crème, tout arrondi. Pour les streams chill.", light: true, fonts: "family=Fredoka:wght@500;600" },
];

export const isStyle = (v: unknown): v is StyleId => STYLES.some((s) => s.id === v);

export const cleanStyle = (v: unknown): StyleId => (isStyle(v) ? v : "cockpit");

export function fontHref(id: StyleId): string | null {
  const f = STYLES.find((s) => s.id === id)?.fonts;
  return f ? `https://fonts.googleapis.com/css2?${f}&display=swap` : null;
}
