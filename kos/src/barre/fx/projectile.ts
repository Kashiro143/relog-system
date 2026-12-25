import { appUrl } from "../../appUrl";
import { texte } from "../identite";
import { R, anim, esc, fade, html, type Effect } from "./kit";

// Projectile raté : un viseur cherche {moi}, se verrouille, et le missile part à
// côté. Il fend la vitre, ou percute la barre (elle reste de travers : effets.ts).

/** Image fournie par Kashiro, pointe vers la droite. Absente : missile dessiné. */
const URL_IMAGE = "barre/projectile.png";
const LETTERS = 8;

export const PROJECTILE_STYLE = `
.kb .k-aim { position: absolute; left: 810px; top: 330px; width: 300px; height: 300px; color: var(--rd); }
.kb .k-aim.miss { color: var(--cy); }
.kb .k-aim svg { width: 100%; overflow: visible; }
.kb .k-aim p { position: absolute; left: -200px; right: -200px; top: 316px; text-align: center; font: 400 24px var(--dis); text-transform: uppercase; white-space: nowrap; text-shadow: 0 0 6px #000, 0 0 2px #000; }
.kb .k-missile { position: absolute; left: 0; top: 0; width: 0; height: 0; will-change: transform; }
.kb .k-missile svg { position: absolute; left: -400px; top: -65px; width: 420px; overflow: visible; }
.kb .k-missile text { font: 400 26px var(--dis); letter-spacing: 1px; }
.kb .k-missile img { position: absolute; right: 0; top: 0; max-width: 640px; max-height: 400px; transform: translateY(-50%); }
.kb .k-spark { position: absolute; }
.kb .k-burst { position: absolute; inset: 0; width: 1920px; height: 1080px; }
`;

let image: Promise<HTMLImageElement | null> | null = null;
/** À appeler dès la notification : l'image a le temps d'arriver. Un échec sera réessayé. */
export function preloadProjectile() {
  image ??= new Promise((done) => {
    const img = new Image();
    img.onload = () => done(img);
    img.onerror = () => ((image = null), done(null));
    img.src = appUrl(URL_IMAGE);
  });
  return image;
}

const drawing = (name: string) => `<svg viewBox="0 0 420 130"><path d="M60 40L20 0H92L140 40ZM60 90L20 130H92L140 90Z" fill="#c4122a"/><path d="M50 40H300V90H50L70 65Z" fill="#0a0b12"/><path d="M50 40H300L286 56H64Z" fill="#2a2f45"/><path d="M300 34L418 65L300 96L324 65Z" fill="#ff3347"/><path d="M300 34L418 65H324Z" fill="#ff8a94"/><path d="M258 40H274L288 65L274 90H258L272 65Z" fill="#ff3347"/><text x="84" y="76" fill="#fff" ${name.length > 6 ? `textLength="172" lengthAdjust="spacingAndGlyphs"` : ""}>${esc(name)}</text><path d="M52 46L-70 65L52 84L70 65Z" fill="#ffd23f"/><path d="M58 54L-10 65L58 76L68 65Z" fill="#fff"/></svg>`;

export const projectile: Effect = async (fx) => {
  const { layer, bar, reduced, son, wait, tween } = fx;
  const hitsBar = fx.variant === 1;
  const barOnTop = !!layer.parentElement?.classList.contains("p-haut");
  if (hitsBar) fx.showBar();
  const img = await Promise.race([preloadProjectile(), wait(1).then(() => null)]);

  const aim = html(`<div class="k-aim"><svg viewBox="0 0 100 100"><g fill="none" stroke="currentColor" stroke-width="3"><path d="M4 26V4H26M74 4H96V26M96 74V96H74M26 96H4V74"/><path d="M50 34V44M50 56V66M34 50H44M56 50H66"/></g></svg><p>Recherche…</p></div>`, layer);
  const label = aim.querySelector("p")!;
  son("seek");
  if (reduced) fade(aim, 0, 1, 400);
  else anim(aim, [{ transform: "translate(-560px,-160px) scale(1.5)" }, { transform: "translate(480px,60px) scale(1.3)", offset: 0.4 }, { transform: "translate(-180px,140px) scale(1.15)", offset: 0.72 }, { transform: "none" }], 1700, { easing: "ease-in-out" });
  await wait(1750);
  label.textContent = texte("{moi} verrouillé");
  son("lock");
  son("approach");
  if (!reduced) anim(aim, [{ transform: "scale(.82)" }, { transform: "none" }], 260);
  await wait(800);

  // De gauche à droite : au-dessus de la cible, ou en plongée vers la barre.
  const [x0, y0, x1, y1] = hitsBar ? (barOnTop ? [-460, 900, 1180, 60] : [-460, 60, 1180, 1010]) : [-460, 420, 1745, 150];
  const a = Math.atan2(y1 - y0, x1 - x0);
  const trail = html(`<div></div>`, layer);
  const missile = html(`<div class="k-missile">${img ? "" : drawing(fx.user.toUpperCase().slice(0, LETTERS))}</div>`, layer);
  if (img) missile.append(img.cloneNode());
  son("missile", 0.7);
  let last = 0;
  await tween(780, (p, t) => {
    const k = p * p * 0.35 + p * 0.65;
    const x = x0 + (x1 - x0) * k;
    const y = y0 + (y1 - y0) * k;
    missile.style.transform = `translate(${x}px, ${y}px) rotate(${a}rad)`;
    if (reduced || t - last < 22) return;
    last = t;
    const z = R(10, 34);
    const s = html(`<i class="k-spark" style="left:${x - Math.cos(a) * 440 + R(-16, 16)}px;top:${y - Math.sin(a) * 440 + R(-22, 22)}px;width:${z}px;height:${z}px;background:${["#ffd23f", "#ff3347", "#fff", "#2a2f45"][Math.floor(Math.random() * 4)]}"></i>`, trail);
    anim(s, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate(${-R(20, 90)}px, ${R(-40, 60)}px) scale(.3)` }], 700, { easing: "steps(6)" }).onfinish = () => s.remove();
  });
  missile.remove();
  son(hitsBar ? "clang" : "glass");
  if (!reduced) anim(layer.parentElement!, [{ translate: "0 0" }, { translate: "-9px 5px" }, { translate: "7px -5px" }, { translate: "-3px 2px" }, { translate: "0 0" }], 380, { fill: "none" });

  // Éclats en facettes : la matière de la corruption, en rouge.
  const n = hitsBar ? 9 : 15;
  const at = (r: number, b: number) => `${(x1 + Math.cos(b) * r).toFixed(0)} ${(y1 + Math.sin(b) * r).toFixed(0)}`;
  const shards = Array.from({ length: n }, (_, i) => {
    const up = Math.PI + 0.25 + (i / (n - 1)) * 2.64;
    const b = hitsBar ? (barOnTop ? up - Math.PI : up) : (i / n) * 6.283 + R(-0.15, 0.15);
    const L = R(110, i % 3 ? 250 : 470) * (hitsBar ? 0.6 : 1);
    return `<path d="M${at(24, b - 0.5)}L${at(L * 0.45, b - 0.05)}L${at(L, b)}L${at(L * 0.4, b + 0.05)}L${at(24, b + 0.5)}Z" fill="${i % 2 ? "#0a0b12" : "#fff"}" stroke="${i % 2 ? "#ff3347" : "#0a0b12"}" stroke-width="3"/>`;
  });
  const burst = html(`<svg class="k-burst" viewBox="0 0 1920 1080" style="transform-origin:${x1}px ${y1}px">${shards.join("")}</svg>`, layer);
  const full = reduced ? 0.6 : 1;
  if (reduced) fade(burst, 0, full, 300);
  else anim(burst, [{ transform: "scale(.2)" }, { transform: "none" }], 160);
  label.textContent = "Raté";
  aim.classList.add("miss");

  if (hitsBar) {
    fx.note("Barre touchée", `Elle reste de travers ${fx.double ? 60 : 30} s`, "bad", null);
    const s = barOnTop ? 1 : -1;
    if (!reduced) anim(bar, [0, 4, 1.4, 2.4, 2].map((d) => ({ rotate: `${d * s}deg` })), 900, { fill: "none" });
    await wait(900);
    fade(aim, 1, 0, 300);
  } else {
    fx.note("Vitre fêlée", texte("{moi} n'a rien. La vitre, si."), "bad", null);
    await wait(fx.double ? 3_500 : 700);
    fade(aim, 1, 0, 300);
    await wait(500);
  }
  fade(burst, full, 0, 400);
  await wait(420);
};
