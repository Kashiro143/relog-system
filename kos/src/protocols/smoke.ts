// Fumigène partagé par la scène de l'overlay et le studio.

/** Fumigène en particules (pas de vidéo à fond vert). */
export function smokeLayer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  canvas.width = 1920;
  canvas.height = 1080;
  type P = { x: number; y: number; vx: number; vy: number; r: number; grow: number; life: number; max: number; tint: number };
  let parts: P[] = [];
  let raf = 0;
  const tick = () => {
    ctx.clearRect(0, 0, 1920, 1080);
    parts = parts.filter((p) => p.life < p.max);
    for (const p of parts) {
      p.life++;
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.97;
      p.vy *= 0.97;
      p.r += p.grow;
      const k = p.life / p.max;
      const a = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * 0.55;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      const c = p.tint ? "180, 235, 255" : "235, 240, 248";
      g.addColorStop(0, `rgba(${c}, ${a})`);
      g.addColorStop(1, `rgba(${c}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    raf = parts.length ? requestAnimationFrame(tick) : 0;
  };
  return {
    /** Nuage qui recouvre la zone donnée (la partie visible de l'avatar). */
    puff(left: number, top: number, right: number, bottom: number) {
      const w = Math.max(80, right - left);
      const h = Math.max(80, bottom - top);
      const n = Math.round(40 + (w * h) / 9000);
      for (let i = 0; i < Math.min(n, 110); i++) {
        const ang = Math.random() * Math.PI * 2;
        const sp = 1.5 + Math.random() * 5;
        // Plus dense vers le bas, comme une fumée qui monte du sol.
        const fy = 1 - Math.random() ** 1.6;
        parts.push({
          x: left + Math.random() * w,
          y: top + fy * h,
          vx: Math.cos(ang) * sp,
          vy: Math.sin(ang) * sp * 0.5 - 1.8,
          r: w * (0.1 + Math.random() * 0.12),
          grow: 1 + Math.random() * 1.6,
          life: 0,
          max: 55 + Math.random() * 50,
          tint: Math.random() < 0.25 ? 1 : 0,
        });
      }
      if (!raf) raf = requestAnimationFrame(tick);
    },
  };
}
