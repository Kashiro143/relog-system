import qrcode from "qrcode-generator";
import { siteUrl } from "../app/siteUrl";

// QR code généré sur place (aucun service externe) : un SVG net à toute taille.

export function agentUrl(actor: string): string {
  return `${siteUrl("agent.html")}?u=${encodeURIComponent(actor)}`;
}

export function qrSvg(text: string, dark = "#00102a", light = "#ffffff"): string {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const m = 4; // marge blanche standard (4 modules), pour les lecteurs exigeants
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  const s = n + m * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${s}" height="${s}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}
