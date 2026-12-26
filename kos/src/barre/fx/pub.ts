import type { Ad } from "../bugContent";
import { texte } from "../identite";
import { R, anim, esc, fade, html, openWin, pickFew, portrait, repaired, type Fx } from "./kit";

// Fausse pub : elle colle des autocollants partout, puis tout se décolle et tombe.
// Reçoit une pub complète, jamais son numéro : une pub écrite par un viewer marchera pareil.

export const PUB_STYLE = `
.kb .k-ad { --ink: #fff; position: relative; background: radial-gradient(circle at 78% 30%, var(--c2), var(--c1) 75%); color: var(--ink); font-family: var(--ui); }
.kb .k-ad.gold { --c1: #5a2400; --c2: #d98200; --hi: #ffe14a; --btn: #22b14c; --btx: #fff; }
.kb .k-ad.love { --c1: #4a0a2e; --c2: #b3124f; --hi: #ffb3d1; --btn: #fff; --btx: #b3124f; }
.kb .k-ad.clean { --c1: #04343a; --c2: #0a7f8c; --hi: #9ff5ff; --btn: #ffcc33; --btx: #2b1d00; }
.kb .k-ad.coin { --c1: #1c1400; --c2: #6b4a00; --hi: #ffb81c; --btn: #ffb81c; --btx: #1c1400; }
.kb .k-ad.vpn { --c1: #05060a; --c2: #16305c; --hi: #00d4ff; --btn: #00d4ff; --btx: #00131a; }
.kb .k-ad.meme { --c1: #ffe08a; --c2: #fff7d6; --hi: #e0392b; --btn: #e0392b; --btx: #fff; --ink: #231a00; }
.kb .k-ad.main { height: 310px; padding: 34px 40px; }
.kb .k-ad .tx { width: 434px; }
.kb .k-ad h2 { font: 900 42px/1.04 var(--ui); color: var(--hi); letter-spacing: -1px; overflow-wrap: anywhere; }
.kb .k-ad p { margin-top: 14px; font: 700 20px/1.35 var(--ui); overflow-wrap: anywhere; }
.kb .k-ad .cta { display: inline-block; margin-top: 16px; padding: 11px 24px; border-radius: 40px; background: var(--btn); color: var(--btx); font: 900 20px var(--ui); }
.kb .k-ad .star { position: absolute; right: 28px; top: 42px; width: 168px; height: 168px; display: flex; align-items: center; justify-content: center; background: var(--hi); color: var(--c1); font: 900 24px/1.05 var(--ui); text-align: center; transform: rotate(12deg); clip-path: polygon(50% 0, 61% 17%, 79% 9%, 81% 29%, 100% 35%, 88% 51%, 100% 68%, 80% 73%, 77% 93%, 59% 84%, 45% 100%, 36% 82%, 16% 88%, 18% 68%, 0 60%, 14% 45%, 4% 26%, 25% 24%, 30% 5%, 45% 15%); }
.kb .k-ad .star span { max-width: 100%; overflow-wrap: anywhere; }
.kb .k-ad .skip { position: absolute; right: 0; bottom: 24px; padding: 11px 18px; background: #000d; color: #fff; border: 2px solid #fff6; font: 700 19px var(--ui); font-variant-numeric: tabular-nums; }
.kb .k-ad .skip.on { background: #fff; color: #000; }
.kb .k-ad .sig { position: absolute; left: 40px; bottom: 20px; font: 700 20px/1.2 var(--ui); white-space: nowrap; }
.kb .k-ad .sig b { padding: 2px 12px; background: var(--hi); color: var(--c1); font-weight: 900; }
.kb .k-ad.stick { position: absolute; z-index: 3; padding: 16px 24px; color: var(--hi); font: 900 25px var(--ui); white-space: nowrap; }
`;

const SPOTS = [[40, 80], [1520, 50], [80, 690], [1480, 380], [240, 930], [960, 950], [50, 400], [700, 40], [1160, 60], [560, 930], [1500, 930], [60, 560], [1560, 220], [330, 60]];
/** Fenêtre de la pub, à peine plus du tiers de l'écran pour laisser voir le jeu, et portrait à côté. */
export const PUB_AT = { x: 560, y: 230, w: 700 };
export const MOI_AT = { x: 1190, y: 560, w: 340 };
export const moi = (ad: Ad) => portrait(ad.face, 340, 212);

/** L'étoile. Le mot le plus long d'un viewer rétrécit pour tenir dedans. */
const etoile = (ad: Ad, t: (s: string) => string) => {
  if (!ad.star) return `<div class="star">100 %<br>GRATUIT</div>`;
  const long = Math.max(...ad.star.split(" ").map((w) => w.length));
  return `<div class="star" style="padding:0 24px;font-size:${Math.max(11, Math.min(24, Math.floor(150 / long)))}px"><span>${t(ad.star)}</span></div>`;
};

export const corpsPub = (ad: Ad, t: (s: string) => string) =>
  `<div class="k-ad main ${ad.look}"><div class="tx"><h2>${t(ad.title)}</h2><p>${t(ad.text)}</p><div class="cta">${t(ad.cta)}</div></div>${etoile(ad, t)}<div class="skip">Passer l'annonce dans <b>5</b></div>${ad.by ? `<div class="sig">Pub de <b>${esc(ad.by)}</b></div>` : ""}</div>`;

/** Un texte de viewer va jusqu'à la limite : il rétrécit au lieu de toucher sa signature. */
export function fitPub(main: HTMLElement) {
  const tx = main.querySelector<HTMLElement>(".tx")!;
  const [h2, p, cta] = ["h2", "p", ".cta"].map((s) => tx.querySelector<HTMLElement>(s)!);
  for (let k = 1; k > 0.5 && tx.offsetHeight > 218; k -= 0.05) {
    h2.style.fontSize = `${42 * k}px`;
    p.style.fontSize = `${Math.max(16, 20 * k)}px`;
    cta.style.fontSize = `${Math.max(16, 20 * k)}px`;
  }
  // Un long pseudo ne passe pas sous « Passer l'annonce ».
  const sig = main.querySelector<HTMLElement>(".sig");
  if (sig) for (let f = 20; f > 12 && sig.offsetWidth > 400; f--) sig.style.fontSize = `${f}px`;
}

/** La signature est dans la pub : l'onglet dit seulement ce que c'est. */
export const onglet = (ad: Ad) => (ad.by ? "Contenu sponsorisé" : "Source externe");

const FIRST = 6;
/** Fusible grillé : dix secondes au lieu de cinq. */
const FIRST_DOUBLE = 17;
const EVERY_MS = 2_000;

export async function pub(fx: Fx, ad: Ad): Promise<void> {
  const { layer, reduced, son, wait } = fx;
  // Une création de viewer s'affiche telle quelle : pas de {moi} ni de {u}.
  const t = ad.by ? esc : (s: string) => esc(texte(s, fx.user));
  const w = openWin(fx, {
    ...PUB_AT,
    title: onglet(ad),
    icon: "fleches",
    body: corpsPub(ad, t),
  });
  son("jingle");
  w.body.style.overflow = "visible";
  if (ad.by) fitPub(w.body.firstElementChild as HTMLElement);
  (w.body.firstElementChild as HTMLElement).style.transform = `rotate(${R(-2.5, 2.5)}deg) scale(1.02)`;
  const me = openWin(fx, { ...MOI_AT, title: "{moi}", body: moi(ad) });
  me.el.style.zIndex = "4";

  const spots = pickFew(SPOTS, SPOTS.length);
  const texts = [...ad.bits, ad.cta];
  const stuck: { e: HTMLElement; r: number; z: number }[] = [];
  const stick = () => {
    const [x, y] = spots[stuck.length % spots.length];
    const r = R(-12, 12);
    const z = R(0.85, 1.2);
    const e = html(`<div class="k-ad stick ${ad.look}" style="left:${x}px;top:${y}px;transform:rotate(${r}deg) scale(${z})">${t(texts[stuck.length % texts.length])}</div>`, layer);
    if (ad.by) e.style.left = `${Math.min(x, 1890 - e.offsetWidth)}px`;
    if (reduced) fade(e, 0, 1, 280);
    else anim(e, [{ transform: `rotate(${r}deg) scale(0)` }, { transform: `rotate(${r}deg) scale(${z * 1.15})`, offset: 0.6 }, { transform: `rotate(${r}deg) scale(${z})` }], 280, { fill: "none" });
    son("pop");
    stuck.push({ e, r, z });
  };
  const skip = w.body.querySelector<HTMLElement>(".skip")!;
  const count = (n: number) => (skip.querySelector("b")!.textContent = String(n));
  for (let i = 0; i < (fx.double ? FIRST_DOUBLE : FIRST); i++) {
    stick();
    count((fx.double ? 12 : 5) - Math.floor(i / 1.5));
    await wait(450);
  }
  count(1);
  son("count");
  await wait(700);
  skip.textContent = "Passer l'annonce ▸";
  skip.classList.add("on");
  // Tant que {moi} ne la passe pas dans Défense, elle continue d'en coller.
  const how = await repaired(fx, 700, EVERY_MS, stick);
  if (!reduced) anim(skip, [{ transform: "scale(1)" }, { transform: "scale(.9)" }, { transform: "scale(1)" }], 200);
  son("tick");
  fx.note("K-OS", how === "clic" ? texte("{moi} a passé l'annonce") : "Annonce passée");
  await wait(250);

  son("peel");
  const fall = (e: Element, r: number, z: number, delay: number) =>
    reduced
      ? anim(e, [{ opacity: 1 }, { opacity: 0 }], 400, { delay, easing: "linear" })
      : anim(e, [{ transform: `rotate(${r}deg) scale(${z})` }, { transform: `translateY(1300px) rotate(${r + R(-40, 40)}deg) scale(${z})` }], R(800, 1000), { delay, easing: "cubic-bezier(.5,0,.9,.6)" });
  fall(w.el, 0, 1, 0);
  stuck.forEach((s, i) => fall(s.e, s.r, s.z, 100 + i * (500 / stuck.length)));
  await wait(1500);
  await me.close();
}
