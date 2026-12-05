// Classe du panneau Terminal sur l'overlay, d'après le skin choisi à l'envoi et
// le style du compte (data-ov-style). Aucun import Firebase (testé avec node --test).

export function termSkinClass(skin: string | undefined, ovStyle: string | undefined): string {
  if (skin === "techwear") return "skin-techwear";
  if (skin === "auto" && ovStyle && ovStyle !== "cockpit") return "skin-ov";
  return "skin-classic";
}
