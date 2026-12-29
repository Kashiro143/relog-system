import { serverNow } from "../relog/serverTime";
import { qrSvg } from "../console/qr";
import { siteUrl } from "../app/siteUrl";
import { watchGuard, watchKill, watchNewActs, watchOpen, watchSettings, base, type GifResult } from "./data";
import { clipSrc, watchClips, type ClipItem } from "./clips";
import { CLIP_MAX_SECONDS, GIF_SECONDS, GUARD_STALE, PROJECTILES, arc, cleanSettings, type Act, type InstSettings, type OpenInst } from "./model";
import { ref, get } from "firebase/database";
import { db } from "../firebase";

// Affichage des Instances sur l'overlay OBS :
// - fx : calque plein écran où volent les projectiles ;
// - zone : bloc « Instances » (GIF, clips, pseudos, QR) ;
// - target : bloc « Cible avatar », que les projectiles visent par défaut.
// Un seul clip à la fois, coupé à 10 s. « Tout couper », le bouton panique ou
// l'outil éteint vident tout et arrêtent le son.

const STYLE = `
.inst-fx { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.inst-fx .p { position: absolute; font-size: 64px; line-height: 1; transform: translate(-50%, -50%); will-change: transform; filter: drop-shadow(0 4px 6px rgba(0,0,0,.5)); }
.inst-fx .splat { position: absolute; font-size: 96px; transform: translate(-50%, -50%) scale(1.2); animation: inst-splat 3s ease-out forwards; filter: drop-shadow(0 0 10px rgba(0,0,0,.6)); }
.inst-fx .splat::after { content: ""; position: absolute; inset: -30px; border-radius: 50%; background: radial-gradient(circle, rgba(255,255,255,.55), transparent 65%); animation: inst-boom .35s ease-out forwards; }
.inst-fx .who { position: absolute; transform: translate(-50%, 40px); font: 700 18px var(--ov-num, "JetBrains Mono", monospace); color: #fff; text-shadow: 0 2px 4px #000; white-space: nowrap; animation: inst-fade 3s forwards; }
@keyframes inst-splat { 0% { transform: translate(-50%, -50%) scale(1.5); } 10% { transform: translate(-50%, -50%) scale(1) rotate(-8deg); } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -40%) scale(0.95); } }
@keyframes inst-boom { to { opacity: 0; transform: scale(1.6); } }
@keyframes inst-fade { 70% { opacity: 1; } 100% { opacity: 0; } }
.inst-shake { animation: inst-shake .3s; }
@keyframes inst-shake { 20% { translate: -8px 3px; } 40% { translate: 7px -4px; } 60% { translate: -5px 2px; } 80% { translate: 3px -1px; } }
.inst-zone { position: absolute; inset: 0; pointer-events: none; display: flex; flex-direction: column; justify-content: flex-end; align-items: flex-end; gap: 10px; }
.inst-media { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; max-width: 100%; animation: inst-in .35s cubic-bezier(.16,1,.3,1) both; }
.inst-media img, .inst-media video { display: block; max-width: 100%; max-height: 360px; border-radius: 10px; box-shadow: 0 0 0 2px rgb(var(--ov-accent, 61, 240, 160)), 0 0 24px rgba(0,0,0,.5); background: #000; }
.inst-tag, .inst-list span, .inst-off { font: 700 16px/1 var(--ov-num, "JetBrains Mono", monospace); color: var(--ov-tag-fg, #fff); background: var(--ov-tag-bg, rgba(0,0,0,.75)); border-left: 4px solid rgb(var(--ov-accent, 61, 240, 160)); padding: 6px 10px; border-radius: var(--ov-radius, 4px); }
.inst-list { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.inst-list span { font-size: 14px; }
.inst-qr { display: flex; align-items: center; gap: 10px; }
.inst-qr .img { width: 96px; height: 96px; background: #fff; padding: 4px; border-radius: 6px; }
.inst-qr .img svg { width: 100%; height: 100%; display: block; }
.inst-qr .inst-tag { font-size: 13px; line-height: 1.35; max-width: 220px; }
.inst-off { border-left-color: #ff5d5d; font-size: 13px; }
@keyframes inst-in { from { opacity: 0; transform: translateY(20px) scale(.96); } }
`;

function injectStyleOnce() {
  if (document.getElementById("inst-style")) return;
  const s = document.createElement("style");
  s.id = "inst-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const W = 1920;
const H = 1080;

export function mountInstancesDisplay(fx: HTMLElement, zone: HTMLElement, target: HTMLElement, actor: string) {
  injectStyleOnce();
  fx.classList.add("inst-fx");
  const zoneRoot = document.createElement("div");
  zoneRoot.className = "inst-zone";
  zone.appendChild(zoneRoot);
  const mediaBox = document.createElement("div");
  const infoBox = document.createElement("div");
  infoBox.style.display = "grid";
  infoBox.style.gap = "8px";
  infoBox.style.justifyItems = "end";
  zoneRoot.append(mediaBox, infoBox);

  let settings: InstSettings = cleanSettings(null);
  let open: Record<string, OpenInst> = {};
  let clips: ClipItem[] = [];
  let guardAt = 0;
  let muted = false;
  let lastKill = -1;
  const queue: (() => Promise<void>)[] = [];
  let playing = false;
  /** Change à chaque « Tout couper » : ce qui chargeait avant est abandonné. */
  let gen = 0;
  let current: { el: HTMLElement; video?: HTMLVideoElement; timer: ReturnType<typeof setTimeout> } | null = null;
  const since = serverNow();

  // ---------- Infos (pseudos, QR, hors ligne) ----------
  const link = `${siteUrl("instance.html")}?u=${encodeURIComponent(actor)}`;
  const qr = qrSvg(link);
  function drawInfo() {
    if (muted || !settings.on) {
      infoBox.innerHTML = "";
      return;
    }
    const now = serverNow();
    const off = guardAt < now - GUARD_STALE;
    const names = Object.values(open)
      .filter((o) => o.until > now)
      .map((o) => `<span>🎟 ${esc(o.name)} · ${Math.max(0, Math.ceil((o.until - now) / 1000))} s</span>`)
      .join("");
    infoBox.innerHTML =
      (off ? `<div class="inst-off">Instances hors ligne</div>` : "") +
      (names ? `<div class="inst-list">${names}</div>` : "") +
      (settings.qr && !off ? `<div class="inst-qr"><div class="inst-tag">Scanne, puis achète « Instance » avec ton code</div><div class="img">${qr}</div></div>` : "");
  }
  setInterval(drawInfo, 1000);

  // ---------- Projectiles ----------
  function targetPoint() {
    const r = target.getBoundingClientRect();
    const scale = document.documentElement.clientWidth / W || 1;
    return { x: (r.left + r.width / 2) / scale, y: (r.top + r.height / 2) / scale };
  }

  function throwOne(a: Act, who: string) {
    const p = PROJECTILES.find((x) => x.id === a.item);
    if (!p) return;
    const to = a.x !== undefined && a.y !== undefined && settings.aim ? { x: a.x * W, y: a.y * H } : targetPoint();
    const fromLeft = Math.random() < 0.5;
    const from = { x: fromLeft ? -80 : W + 80, y: H * (0.35 + Math.random() * 0.5) };
    const el = document.createElement("div");
    el.className = "p";
    el.textContent = p.emoji;
    fx.appendChild(el);
    const t0 = performance.now();
    const dur = 700;
    const lift = 220 + Math.random() * 160;
    const step = (t: number) => {
      if (muted) return el.remove();
      const k = Math.min(1, (t - t0) / dur);
      const pos = arc(k, from, to, lift);
      el.style.left = `${pos.x}px`;
      el.style.top = `${pos.y}px`;
      el.style.rotate = `${(fromLeft ? 1 : -1) * k * 540}deg`;
      if (k < 1) return void requestAnimationFrame(step);
      el.remove();
      const splat = document.createElement("div");
      splat.className = "splat";
      splat.textContent = p.emoji;
      Object.assign(splat.style, { left: `${to.x}px`, top: `${to.y}px` });
      const tag = document.createElement("div");
      tag.className = "who";
      tag.textContent = who;
      Object.assign(tag.style, { left: `${to.x}px`, top: `${to.y}px` });
      fx.append(splat, tag);
      setTimeout(() => (splat.remove(), tag.remove()), 3000);
      target.classList.remove("inst-shake");
      void target.offsetWidth;
      target.classList.add("inst-shake");
    };
    requestAnimationFrame(step);
  }

  // ---------- GIF et clips (un à la fois) ----------
  function show(el: HTMLElement, ms: number, video?: HTMLVideoElement) {
    return new Promise<void>((resolve) => {
      mediaBox.appendChild(el);
      const end = () => {
        if (current?.el !== el) return;
        clearTimeout(current.timer);
        video?.pause();
        el.remove();
        current = null;
        resolve();
      };
      current = { el, video, timer: setTimeout(end, ms) };
      video?.addEventListener("ended", end);
      video?.addEventListener("error", end);
      // Lecture lancée seulement une fois à l'écran (jamais une vidéo détachée qui joue le son).
      video?.play().catch(() => {
        // Lecture avec son refusée (navigateur) : on tente sans son plutôt que rien.
        video.muted = true;
        video.play().catch(() => {});
      });
    });
  }

  async function pump() {
    if (playing) return;
    playing = true;
    const g = gen;
    while (queue.length && !muted && g === gen) await queue.shift()!().catch(() => {});
    if (g === gen) playing = false;
  }

  function media(who: string, kind: string, build: () => Promise<{ el: HTMLElement; ms: number; video?: HTMLVideoElement } | null>) {
    if (queue.length >= 6) return;
    const g = gen;
    queue.push(async () => {
      const m = await build();
      if (!m) return;
      if (muted || g !== gen) {
        m.video?.pause();
        m.video?.removeAttribute("src");
        return;
      }
      const box = document.createElement("div");
      box.className = "inst-media";
      const tag = document.createElement("div");
      tag.className = "inst-tag";
      tag.textContent = `${kind} · ${who}`;
      box.append(m.el, tag);
      await show(box, m.ms, m.video);
    });
    pump();
  }

  async function gifUrl(uid: string, index: string): Promise<string> {
    const s = await get(ref(db, `${base(actor)}/results/${uid}/${index}`)).catch(() => null);
    const r = s?.val() as GifResult | null;
    return r && /^https:\/\/(media[0-9]*|i)\.giphy\.com\//.test(r.url) ? r.url : "";
  }

  function onAct(uid: string, a: Act) {
    if (muted || !settings.on) return;
    const o = open[uid];
    if (!o) return; // double contrôle : seulement les instances ouvertes
    if (a.k === "throw") return throwOne(a, o.name);
    if (a.k === "gif") {
      const urlP = gifUrl(uid, a.item); // lu tout de suite : le gardien l'efface à la fin de l'instance
      return media(o.name, "GIF", async () => {
        const url = await urlP;
        if (!url) return null;
        const isVideo = /\.mp4(\?|$)/.test(url);
        const el = document.createElement(isVideo ? "video" : "img") as HTMLImageElement | HTMLVideoElement;
        if (el instanceof HTMLVideoElement) Object.assign(el, { muted: true, autoplay: true, loop: true, playsInline: true });
        el.src = url;
        return { el, ms: GIF_SECONDS * 1000 };
      });
    }
    if (a.k === "clip") {
      const c = clips.find((x) => x.id === a.item);
      if (!c) return;
      return media(o.name, "CLIP", async () => {
        const src = await clipSrc(actor, c);
        if (!src) return null;
        const v = document.createElement("video");
        v.playsInline = true;
        v.volume = Math.max(0, Math.min(1, c.vol * settings.volume));
        v.preload = "auto";
        v.src = src;
        return { el: v, ms: Math.min(c.dur, CLIP_MAX_SECONDS) * 1000 + 300, video: v };
      });
    }
  }

  function clearAll() {
    gen++;
    queue.length = 0;
    if (current) {
      clearTimeout(current.timer);
      current.video?.pause();
      current.el.remove();
      current = null;
    }
    mediaBox.innerHTML = "";
    fx.innerHTML = "";
    playing = false;
    drawInfo();
  }

  watchSettings(actor, (s) => {
    settings = s;
    if (!s.on) clearAll();
    drawInfo();
  });
  watchOpen(actor, (o) => ((open = o), drawInfo()));
  watchGuard(actor, (g) => ((guardAt = g), drawInfo()));
  watchClips(actor, (c) => (clips = c));
  watchKill(actor, (at) => {
    if (lastKill >= 0 && at !== lastKill) clearAll();
    lastKill = at;
  });
  watchNewActs(actor, since, onAct);

  return {
    setMuted(m: boolean) {
      muted = m;
      if (m) clearAll();
    },
  };
}
