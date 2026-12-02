// Carte du réseau de la Salle de contrôle : un nœud par membre (à sa couleur,
// halo s'il est en direct), un losange par salon ou watch-party occupé(e),
// reliés aux membres présents ; les raids entre membres tracent une flèche.

import { esc } from "../knet/knetDisplay";

export interface MapMember {
  id: string;
  name: string;
  color: string;
  live: boolean;
  kos: boolean;
  room?: string;
  party?: string;
}
export interface MapHub {
  id: string;
  kind: "room" | "party";
  name: string;
}

const W = 400;
const H = 300;

export function renderMap(svg: SVGSVGElement, members: MapMember[], hubs: MapHub[], raids: [string, string][]) {
  const pos = new Map<string, { x: number; y: number }>();
  const cx = W / 2;
  const cy = H / 2;
  const n = members.length;
  members.forEach((m, i) => {
    const a = -Math.PI / 2 + (i / Math.max(n, 1)) * Math.PI * 2;
    pos.set(m.id, { x: cx + Math.cos(a) * 128, y: cy + Math.sin(a) * 104 });
  });
  // Chaque salon / watch-party se place au barycentre de ses membres, tiré vers le centre.
  const used = hubs.filter((h) => members.some((m) => (h.kind === "room" ? m.room : m.party) === h.id));
  used.forEach((h, i) => {
    const ms = members.filter((m) => (h.kind === "room" ? m.room : m.party) === h.id);
    const x = ms.reduce((s, m) => s + pos.get(m.id)!.x, 0) / ms.length;
    const y = ms.reduce((s, m) => s + pos.get(m.id)!.y, 0) / ms.length;
    const off = (i - (used.length - 1) / 2) * 26;
    pos.set(`hub:${h.id}`, { x: cx + (x - cx) * 0.35 + off, y: cy + (y - cy) * 0.35 + (h.kind === "party" ? 14 : -14) });
  });

  const links: string[] = [];
  for (const m of members) {
    const p = pos.get(m.id)!;
    for (const [kind, hubId] of [["room", m.room], ["party", m.party]] as const) {
      if (!hubId || !pos.has(`hub:${hubId}`)) continue;
      const q = pos.get(`hub:${hubId}`)!;
      links.push(`<line class="ln ${kind}" x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}" style="--c:${m.color}"/>`);
    }
  }
  for (const [from, to] of raids) {
    const p = pos.get(from);
    const q = pos.get(to);
    if (!p || !q || from === to) continue;
    // Flèche raccourcie pour s'arrêter au bord du nœud d'arrivée.
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const d = Math.hypot(dx, dy) || 1;
    links.push(`<line class="ln raid" x1="${p.x + (dx / d) * 18}" y1="${p.y + (dy / d) * 18}" x2="${q.x - (dx / d) * 22}" y2="${q.y - (dy / d) * 22}" marker-end="url(#ctl-arrow)"/>`);
  }

  const hubSvg = used.map((h) => {
    const q = pos.get(`hub:${h.id}`)!;
    const icon = h.kind === "room" ? "🎨" : "📺";
    return `<g class="hub ${h.kind}" transform="translate(${q.x} ${q.y})"><title>${h.kind === "room" ? "Salon" : "Watch-party"} : ${esc(h.name)}</title>
      <rect x="-9" y="-9" width="18" height="18" transform="rotate(45)"/><text class="hi" y="4">${icon}</text>
      <text class="hl" y="24">${esc(h.name.slice(0, 18))}</text></g>`;
  });

  const nodeSvg = members.map((m) => {
    const p = pos.get(m.id)!;
    const below = p.y > cy;
    return `<g class="node${m.live ? " live" : ""}" transform="translate(${p.x} ${p.y})" style="--c:${m.color}">
      <title>${esc(m.name)}${m.live ? " · en direct" : " · hors ligne"}${m.kos ? " · K-OS actif" : ""}</title>
      ${m.live ? `<circle class="halo" r="20"/>` : ""}<circle class="dot" r="13"/>
      ${m.kos ? `<circle class="kos" r="3.5" cx="10" cy="-10"/>` : ""}
      <text class="nl" y="${below ? 30 : -22}">${esc(m.name.slice(0, 16))}</text>
      ${m.live ? `<text class="lv" y="${below ? 41 : -33}">● LIVE</text>` : ""}</g>`;
  });

  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = `<defs><marker id="ctl-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--warn)"/></marker></defs>
    <circle class="ring" cx="${cx}" cy="${cy}" r="70"/>${links.join("")}${hubSvg.join("")}${nodeSvg.join("")}
    ${members.length ? "" : `<text class="nl" x="${cx}" y="${cy}">Aucun membre</text>`}`;
}
