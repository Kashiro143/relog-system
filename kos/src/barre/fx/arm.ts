// La corruption : la matière du bras de Kashiro. Masses noires puis bleues, longues
// facettes, carrés décalés. Elle entre par les bords et y reste accrochée.

const W = 1920;
const H = 1080;
const R = (a: number, b: number) => a + Math.random() * (b - a);

interface Spike {
  x: number;
  y: number;
  /** Base repoussée hors de l'écran. */
  px: number;
  py: number;
  ang: number;
  bend: number;
  phase: number;
  dx: number;
  dy: number;
  ex: number;
  ey: number;
  len: number;
  w: number;
  /** Niveau de corruption auquel la pointe commence à sortir. */
  t: number;
  shine: number;
}
interface Square {
  s: Spike;
  k: number;
  side: number;
  size: number;
  phase: number;
}

export interface Arm {
  el: HTMLCanvasElement;
  /** level : 0 rien, 1 toutes les pointes sorties. t : temps en ms. push : recul vers les bords, en pixels ; négatif, elle s'allonge. */
  draw(level: number, t: number, push?: number): void;
}

export function createArm(reduced: boolean): Arm {
  const el = document.createElement("canvas");
  el.width = W;
  el.height = H;
  el.className = "k-arm";
  const g = el.getContext("2d")!;
  const spikes: Spike[] = [];
  const squares: Square[] = [];
  const add = (x: number, y: number, ang: number, len: number, w: number, t: number) => {
    const s: Spike = { x, y, px: x, py: y, ang, bend: R(-0.3, 0.3), phase: R(0, 9), dx: Math.cos(ang), dy: Math.sin(ang), ex: 0, ey: 0, len, w, t, shine: R(-0.25, 0.25) };
    spikes.push(s);
    for (let i = 0; i < 2; i++) squares.push({ s, k: R(0.25, 1), side: R(-1, 1), size: [10, 12, 16, 26][Math.floor(Math.random() * 4)], phase: R(0, 9) });
  };
  const j = (a = 0.08) => R(-a, a);
  // Elle entre par le coin bas droit (côté notification) et monte, puis répond en haut à gauche.
  for (let i = 0; i < 8; i++) add(W + 40, 1010 - i * 125, Math.PI + 0.42 - i * 0.07 + j(), (i % 2 ? 470 : 800) * (1 - i * 0.07), i % 2 ? 80 : 125, i * 0.05);
  for (let i = 0; i < 7; i++) add(1800 - i * 150, H + 40, -Math.PI / 2 - 0.35 + j(0.1), (i % 2 ? 330 : 600) * (1 - i * 0.08), i % 2 ? 75 : 115, 0.05 + i * 0.06);
  for (let i = 0; i < 4; i++) add(-40, 40 + i * 120, 0.38 + j(), (i % 2 ? 260 : 480) * (1 - i * 0.12), i % 2 ? 60 : 100, 0.4 + i * 0.05);
  for (let i = 0; i < 5; i++) add(90 + i * 140, -40, Math.PI / 2 - 0.35 + j(0.1), (i % 2 ? 360 : 210) * (1 - i * 0.1), i % 2 ? 90 : 60, 0.42 + i * 0.05);

  /** Point à la fraction k de la pointe, coudée à mi-longueur. */
  const at = (s: Spike, k: number, L: number): [number, number] => {
    const a = Math.min(k, 0.5) * L;
    const b = Math.max(0, k - 0.5) * L;
    return [s.px + s.dx * a + s.ex * b, s.py + s.dy * a + s.ey * b];
  };
  const blade = (s: Spike, L: number, w: number, o: number) => {
    const nx = -s.dy;
    const ny = s.dx;
    const [mx, my] = at(s, 0.5, L);
    const [tx, ty] = at(s, 1, L);
    g.beginPath();
    g.moveTo(s.px + nx * (o - w), s.py + ny * (o - w));
    g.lineTo(mx + nx * (o * 0.6 - w * 0.52), my + ny * (o * 0.6 - w * 0.52));
    g.lineTo(tx, ty);
    g.lineTo(mx + nx * (o * 0.6 + w * 0.66), my + ny * (o * 0.6 + w * 0.66));
    g.lineTo(s.px + nx * (o + w), s.py + ny * (o + w));
    g.closePath();
  };
  const paint = (s: Spike, L: number, stops: [number, string][]) => {
    const [tx, ty] = at(s, 1, L);
    const q = g.createLinearGradient(s.px, s.py, tx, ty);
    for (const [k, c] of stops) q.addColorStop(k, c);
    g.fillStyle = q;
    g.fill();
  };
  const square = (x: number, y: number, z: number) => {
    x = Math.round(x / 4) * 4;
    y = Math.round(y / 4) * 4;
    const f = z * 0.32;
    for (const [c, a, b, w, h] of [["#00d4ff", x - f, y, z, z], ["#ffe14a", x, y - f, z + f, f], ["#0a5c3c", x + z, y, f, z], ["#fff", x, y, z, z]] as const) {
      g.fillStyle = c;
      g.fillRect(a, b, w, h);
    }
  };

  return {
    el,
    draw(level, t, push = 0) {
      g.clearRect(0, 0, W, H);
      if (level <= 0) return;
      const long = new Map<Spike, number>();
      for (const s of spikes) {
        // Elle avance en s'allongeant : sa base reste cachée hors de l'écran.
        s.px = s.x - s.dx * Math.max(0, push);
        s.py = s.y - s.dy * Math.max(0, push);
        const sway = s.ang + s.bend + (reduced ? 0 : 0.06 * Math.sin(t / 420 + s.phase));
        s.ex = Math.cos(sway);
        s.ey = Math.sin(sway);
        const breath = reduced ? 1 : 1 + 0.03 * Math.sin(t / 260 + s.t * 40);
        long.set(s, s.len * Math.min(1, Math.max(0, (level - s.t * 0.75) / 0.42)) * breath * (1 + Math.max(0, -push) / 600));
      }
      for (const [s, L] of long) {
        if (L < 4) continue;
        blade(s, L, s.w, 0);
        g.strokeStyle = "#2f46ff";
        g.lineWidth = 5;
        g.stroke();
        paint(s, L, [[0.15, "#000"], [0.55, "#080c4c"], [1, "#1d2bd0"]]);
      }
      for (const [s, l] of long) {
        const L = l * 0.93;
        if (L < 30) continue;
        blade(s, L, s.w * 0.13, s.w * s.shine);
        paint(s, L, [[0.2, "#2434d800"], [0.6, "#3344ee"], [1, "#4d60ff"]]);
      }
      for (const p of squares) {
        const L = long.get(p.s)!;
        if (L < 60 || (!reduced && Math.sin(t / 300 + p.phase * 7) < -0.45)) continue;
        const [x, y] = at(p.s, p.k, L);
        const d = p.s.w * (1 - p.k) * p.side;
        square(x - p.s.dy * d, y + p.s.dx * d, p.size);
      }
    },
  };
}
