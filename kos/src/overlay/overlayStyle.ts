import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { cleanStyle, fontHref, type StyleId } from "../styles";
import "./ovStyles.css";

// Style de l'overlay : celui du PROPRIÉTAIRE de l'overlay (relog/prefs/{acteur}/theme,
// lisible sans compte), jamais celui de la personne connectée au navigateur.
// N'importe pas prefs.ts exprès. Pose <html data-ov-style="…"> : les panneaux
// lisent les variables --ov-* définies dans ovStyles.css (repli = Cockpit).

export const OV_STYLE_EVENT = "kos-ov-style";

function setFont(id: StyleId) {
  const href = fontHref(id);
  let link = document.getElementById("ov-style-font") as HTMLLinkElement | null;
  if (!href) return link?.remove();
  if (!link) {
    link = document.createElement("link");
    link.id = "ov-style-font";
    link.rel = "stylesheet";
    document.head.appendChild(link);
  }
  if (link.href !== href) link.href = href;
}

export function applyOvStyle(id: StyleId) {
  document.documentElement.dataset.ovStyle = id;
  setFont(id);
  window.dispatchEvent(new CustomEvent(OV_STYLE_EVENT, { detail: id }));
}

export function mountOverlayStyle(actorId: string): () => void {
  applyOvStyle("cockpit");
  return onValue(
    ref(db, `relog/prefs/${actorId}/theme`),
    (snap) => applyOvStyle(cleanStyle(snap.val())),
    () => applyOvStyle("cockpit"), // règles pas encore publiées : on reste en Cockpit
  );
}
