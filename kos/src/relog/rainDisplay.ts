import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { emoteUrl } from "../twitch/chat";
import { DROP_PX, dropPose, normalizeRain, rainDrops, type RainState } from "../protocols/rain";
import { serverNow } from "./serverTime";

// Pluie d'emotes sur l'overlay écran : écoute relog/rain/{membre}. Une nouvelle
// pluie remplace celle qui tombe encore.

const STYLE = `
.kos-rain { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.kos-rain img { position: absolute; left: 0; top: 0; will-change: transform; -webkit-user-drag: none; }
`;

export function mountRainDisplay(root: HTMLElement, actorId: string): void {
  if (!document.getElementById("kos-rain-style")) {
    const s = document.createElement("style");
    s.id = "kos-rain-style";
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  root.classList.add("kos-rain");
  let seq = -1;
  let raf = 0;

  const clear = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    root.replaceChildren();
  };

  function play(s: RainState) {
    clear();
    const f = normalizeRain(s);
    if (!/^[\w-]+$/.test(s.emote)) return;
    const drops = rainDrops(s.seq, f);
    const src = emoteUrl(s.emote, 3);
    const els = drops.map((d) => {
      const img = document.createElement("img");
      img.alt = "";
      img.src = src;
      const px = DROP_PX * f.size * d.scale;
      img.style.width = img.style.height = `${px}px`;
      img.style.display = "none";
      root.appendChild(img);
      return { img, d, px };
    });
    const frame = () => {
      const t = serverNow() - s.ts;
      if (t > f.durationMs + 200) return clear();
      for (const { img, d, px } of els) {
        const p = dropPose(d, t, f.size);
        if (!p) {
          img.style.display = "none";
          continue;
        }
        img.style.display = "";
        img.style.transform = `translate(${p.x - px / 2}px, ${p.y}px) rotate(${p.rot}deg)`;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  onValue(ref(db, `relog/rain/${actorId}`), (snap) => {
    const s = snap.val() as RainState | null;
    if (!s || typeof s.seq !== "number" || typeof s.ts !== "number" || s.seq === seq) return;
    seq = s.seq;
    // Overlay rechargé après la pluie : rien à rejouer.
    if (serverNow() - s.ts > normalizeRain(s).durationMs + 2000) return;
    play(s);
  });
}
