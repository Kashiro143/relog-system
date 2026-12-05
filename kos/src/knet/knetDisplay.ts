import { watchActors } from "../registry";
import type { Actor } from "../types";
import { pinnedOf, trending, watchPosts, watchSettings, DEFAULT_SETTINGS, type KnetPost, type PostMap } from "./knet";

// Fil K-NET sur l'overlay (1920 × 1080), à droite de l'écran.
// Sobre par défaut : il disparaît quand personne n'a posté depuis 5 minutes.

const STYLE = `
.knet-ov { position: absolute; left: 0; top: 0; width: 100%; max-height: 100%; overflow: hidden; align-content: start; display: grid; gap: 10px; font: 500 19px/1.35 var(--ov-font, "Inter", "Segoe UI", sans-serif); color: var(--ov-text, #eef2ff); transition: opacity .5s, transform .5s; }
.knet-ov.off { opacity: 0; transform: translateX(30px); }
.knet-ov .hd { display: flex; align-items: center; gap: 12px; }
.knet-ov .hd b { background: var(--ov-tag-bg, #000); color: var(--ov-tag-fg, #fff); border-radius: var(--ov-radius, 0); font: 400 15px var(--ov-res, "MADE Outer Sans Alt", "Michroma", sans-serif); letter-spacing: 4px; padding: 6px 14px; }
.knet-ov .hd i { width: 34px; height: 14px; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 14'%3E%3Cg fill='%2300d4ff'%3E%3Cpath d='M6 0h7L7 14H0z'/%3E%3Cpath d='M19 0h7l-6 14h-7z'/%3E%3Cpath d='M32 0h7l-6 14h-7z'/%3E%3C/g%3E%3C/svg%3E") no-repeat center / contain; }
.knet-ov .hd span { margin-left: auto; font: 13px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: var(--ov-dim, #9fb0ff); }
.knet-ov .tr { display: flex; flex-wrap: wrap; gap: 6px; font: 600 14px var(--ov-num, "JetBrains Mono", Consolas, monospace); }
.knet-ov .tr span { padding: 3px 9px; border-radius: var(--ov-radius, 0); background: rgba(var(--ov-accent, 0, 212, 255), 0.16); color: rgb(var(--ov-accent, 0, 212, 255)); border: 1px solid rgba(var(--ov-accent, 0, 212, 255), 0.5); }
.knet-ov .feed { display: grid; gap: 8px; }
.knet-ov .post { position: relative; padding: 10px 14px 10px 16px; background: var(--ov-bg2, rgba(3, 8, 50, 0.9)); border-radius: var(--ov-radius, 0); box-shadow: var(--ov-shadow, none); border-left: 3px solid var(--c, rgb(var(--ov-accent, 0, 212, 255))); animation: knet-in .45s cubic-bezier(.2,.8,.3,1); }
.knet-ov .post.tx { background: linear-gradient(90deg, rgba(var(--crgb, var(--ov-accent, 0, 212, 255)), 0.22), var(--ov-bg2, rgba(3, 8, 50, 0.92)) 70%); }
.knet-ov .post.pin { border: 1px solid var(--c, rgb(var(--ov-accent, 0, 212, 255))); border-left-width: 3px; }
.knet-ov .meta { display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--ov-dim, #c4cdf3); margin-bottom: 3px; }
.knet-ov .meta .u { font-weight: 700; color: var(--uc, #fff); font-size: 16px; }
.knet-ov .meta .souche { font: 600 11px var(--ov-num, "JetBrains Mono", Consolas, monospace); letter-spacing: 1px; text-transform: uppercase; padding: 1px 6px; color: #00102a; background: var(--c, rgb(var(--ov-accent, 0, 212, 255))); }
.knet-ov .meta .n { margin-left: auto; font: 13px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: var(--ov-dim, #8f9ad6); }
.knet-ov .meta .up { font: 600 13px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: rgb(var(--ov-ok, 61, 255, 176)); }
.knet-ov .meta .lab { font: 400 11px var(--ov-res, "MADE Outer Sans Alt", "Michroma", sans-serif); letter-spacing: 2px; color: var(--ov-strong, #fff); }
.knet-ov .txt { overflow-wrap: anywhere; }
.knet-ov .txt em { font-style: normal; color: rgb(var(--ov-accent, 0, 212, 255)); font-weight: 700; }
.knet-ov .spoil .txt { filter: blur(9px); user-select: none; }
.knet-ov .spoil::after { content: "SPOILER · voir sur la page K-NET"; position: absolute; left: 16px; bottom: 12px; font: 600 13px var(--ov-num, "JetBrains Mono", Consolas, monospace); letter-spacing: 1px; color: rgb(var(--ov-warn, 255, 204, 51)); background: rgba(0,0,0,.75); padding: 2px 8px; }
@keyframes knet-in { from { opacity: 0; transform: translateX(40px); } to { opacity: 1; transform: none; } }
`;

function injectStyleOnce() {
  if (document.getElementById("knet-style")) return;
  const s = document.createElement("style");
  s.id = "knet-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

export function esc(t: string) {
  return t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Texte échappé, avec les #tags mis en valeur. */
export function richText(t: string) {
  return esc(t).replace(/#[\p{L}\p{N}_]{2,24}/gu, (m) => `<em>${m}</em>`);
}

export function hexRgb(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "0, 212, 255";
  const v = parseInt(m[1], 16);
  return `${v >> 16}, ${(v >> 8) & 255}, ${v & 255}`;
}

export function postHtml(id: string, p: KnetPost, actors: Record<string, Actor>, opts: { pinned?: boolean } = {}) {
  const a = actors[p.ch];
  const c = a?.color ?? "#00d4ff";
  const cls = ["post", p.kind === "transmission" ? "tx" : "", p.spoiler ? "spoil" : "", opts.pinned ? "pin" : ""].filter(Boolean).join(" ");
  const who = p.kind === "transmission" ? `<span class="lab">TRANSMISSION</span><span class="u">${esc(a?.name ?? p.user)}</span>` : `<span class="u">${esc(p.user)}</span><span class="souche">${esc(a?.name ?? p.ch)}</span>`;
  const up = p.up ? `<span class="up">▲ ${p.up}</span>` : "";
  return `<div class="${cls}" data-id="${id}" style="--c:${c};--crgb:${hexRgb(c)};--uc:${p.color ?? "#fff"}"><div class="meta">${opts.pinned ? "📌 " : ""}${who}${up}<span class="n">#${p.n}</span></div><div class="txt">${richText(p.text)}</div></div>`;
}

export function mountKnetDisplay(root: HTMLElement, actorId: string) {
  injectStyleOnce();
  const box = document.createElement("div");
  box.className = "knet-ov off";
  root.appendChild(box);
  let actors: Record<string, Actor> = {};
  let posts: PostMap = {};
  let settings = DEFAULT_SETTINGS;
  let shown = new Set<string>();
  const QUIET = 5 * 60 * 1000;

  const render = () => {
    const live = Object.entries(posts)
      .filter(([, p]) => p.state === "live" && (settings.scope === "all" || p.ch === actorId))
      .sort((a, b) => b[1].at - a[1].at);
    const pinned = pinnedOf(live);
    const feed = live.filter(([id]) => id !== pinned?.[0]).slice(0, pinned ? 3 : 4);
    const recent = live.some(([, p]) => Date.now() - p.at < QUIET);
    box.classList.toggle("off", !settings.overlay || (!recent && !pinned));
    const tags = trending(live.slice(0, 40).map(([, p]) => p));
    box.innerHTML = `
      <div class="hd"><b>K-NET</b><i></i><span>!knet ton message · !up n°</span></div>
      ${tags.length ? `<div class="tr">${tags.map((t) => `<span>${esc(t.tag)} · ${t.count}</span>`).join("")}</div>` : ""}
      ${pinned ? postHtml(pinned[0], pinned[1], actors, { pinned: true }) : ""}
      <div class="feed">${feed.map(([id, p]) => postHtml(id, p, actors)).join("")}</div>`;
    // N'anime que les nouveaux posts.
    box.querySelectorAll<HTMLElement>(".post").forEach((el) => {
      if (shown.has(el.dataset.id!)) el.style.animation = "none";
    });
    shown = new Set(live.map(([id]) => id));
  };

  watchActors((a) => {
    actors = a;
    render();
  });
  watchPosts((p) => {
    posts = p;
    render();
  }, 60);
  watchSettings(actorId, (s) => {
    settings = s;
    render();
  });
  // Pour faire disparaître le fil quand il devient calme.
  setInterval(render, 30000);
}
