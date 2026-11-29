// Fumigène partagé par la scène de l'overlay et le studio.
// Tout est calculé en millisecondes (et pas en images) : la fumée dure le même
// temps dans OBS (souvent 30 images/s) que dans un navigateur à 144 Hz.

export type SmokeMotion = "rise" | "burst" | "linger";

export interface SmokeOptions {
  /** Durée totale visible (ms). */
  dur: number;
  /** Quantité de nuages (1 = normal). */
  density: number;
  /** Taille des nuages (1 = normal). */
  size: number;
  /** Couleur, ex. "#ebf0f8". */
  color: string;
  /** Opacité maximale (0..1). */
  opacity: number;
  motion: SmokeMotion;
}

export const SMOKE_DEFAULTS: SmokeOptions = { dur: 1600, density: 1, size: 1, color: "#ebf0f8", opacity: 0.55, motion: "rise" };

export const SMOKE_MOTIONS: Record<SmokeMotion, string> = {
  rise: "Monte (fumigène)",
  burst: "Explose",
  linger: "Stagne",
};

function rgb(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0xebf0f8;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Fumigène en particules (pas de vidéo à fond vert). */
export function smokeLayer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  canvas.width = 1920;
  canvas.height = 1080;
  type P = { x: number; y: number; vx: number; vy: number; r: number; grow: number; born: number; life: number; c: string; a: number };
  let parts: P[] = [];
  let raf = 0;
  let last = 0;
  const tick = (now: number) => {
    const dt = Math.min(64, last ? now - last : 16);
    last = now;
    ctx.clearRect(0, 0, 1920, 1080);
    parts = parts.filter((p) => now - p.born < p.life);
    const drag = Math.pow(0.97, dt / 16.67);
    for (const p of parts) {
      const age = now - p.born;
      if (age < 0) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy *= drag;
      p.r += p.grow * dt;
      const k = age / p.life;
      const a = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * p.a;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      g.addColorStop(0, `rgba(${p.c}, ${a})`);
      g.addColorStop(1, `rgba(${p.c}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (parts.length) raf = requestAnimationFrame(tick);
    else {
      raf = 0;
      last = 0;
    }
  };
  return {
    /** Nuage qui recouvre la zone donnée (ex. la partie visible de l'avatar). */
    puff(left: number, top: number, right: number, bottom: number, o: Partial<SmokeOptions> = {}) {
      const opt = { ...SMOKE_DEFAULTS, ...o };
      const dur = Math.max(200, Math.min(20000, opt.dur));
      const w = Math.max(80, right - left);
      const h = Math.max(80, bottom - top);
      const n = Math.min(260, Math.round((40 + (w * h) / 9000) * Math.max(0.1, opt.density)));
      const [r, g, b] = rgb(opt.color);
      // Un peu de bleuté dans un nuage blanc, comme avant.
      const tinted = `${Math.round(r * 0.75)}, ${Math.round(Math.min(255, g * 0.98))}, ${b}`;
      const base = `${r}, ${g}, ${b}`;
      const now = performance.now();
      // Les nuages sortent pendant le premier quart, puis se dissipent.
      const emit = Math.min(500, dur * 0.25);
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2;
        const delay = Math.random() * emit;
        const fy = 1 - Math.random() ** 1.6;
        const sp = opt.motion === "burst" ? 0.25 + Math.random() * 0.55 : opt.motion === "linger" ? 0.02 + Math.random() * 0.06 : 0.09 + Math.random() * 0.3;
        const lift = opt.motion === "rise" ? -0.11 : opt.motion === "linger" ? -0.015 : -0.03;
        parts.push({
          x: left + Math.random() * w,
          y: top + fy * h,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp * (opt.motion === "burst" ? 1 : 0.5) + lift,
          r: w * (0.1 + Math.random() * 0.12) * opt.size,
          grow: (0.06 + Math.random() * 0.1) * opt.size * (1600 / dur) ** 0.5,
          born: now + delay,
          life: Math.max(150, (dur - delay) * (0.75 + Math.random() * 0.25)),
          c: Math.random() < 0.25 ? tinted : base,
          a: Math.max(0, Math.min(1, opt.opacity)),
        });
      }
      if (!raf) raf = requestAnimationFrame(tick);
    },
    clear() {
      parts = [];
      ctx.clearRect(0, 0, 1920, 1080);
    },
  };
}
