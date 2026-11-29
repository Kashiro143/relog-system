import "../theme.css";
import { requireMember, blockPage } from "../auth";
import { appUrl } from "../appUrl";
import { layoutRects, LAYOUTS, type LayoutId } from "../desk/model";
import { BLOCKS, PROFILES, H, W, blockDef, clampPos, posOf, resetBlock, resetProfile, saveBlock, watchLayout, type BlockPos, type Layout } from "../layout/layout";
import type { Unsubscribe } from "firebase/database";

const member = await requireMember();
const me = member.actorId;
if (!me) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const wrap = $("wrap");
const stage = $("stage");
const preview = $<HTMLIFrameElement>("preview");
const SNAP = 14;
const GRID = 8;

let profile = new URLSearchParams(location.search).get("disp") ?? "principal";
let ghost: LayoutId | "" = "";
let layout: Layout = {};
let selected = BLOCKS[0].id;
let dragging = false;
let stop: Unsubscribe | null = null;

const hexRgb = (hex: string) => {
  const v = parseInt(hex.slice(1), 16);
  return `${v >> 16}, ${(v >> 8) & 255}, ${v & 255}`;
};

// ---------- Mise à l'échelle ----------

let k = 1;
const fit = () => {
  k = wrap.clientWidth / W;
  stage.style.transform = `scale(${k})`;
};
new ResizeObserver(fit).observe(wrap);
fit();

// ---------- Profils et repères ----------

function seg(id: string, items: { id: string; label: string }[], value: string, pick: (v: string) => void) {
  const box = $(id);
  box.innerHTML = items.map((i) => `<button data-v="${i.id}" class="${i.id === value ? "on" : ""}">${i.label}</button>`).join("");
  box.querySelectorAll<HTMLButtonElement>("button").forEach((b) => (b.onclick = () => pick(b.dataset.v!)));
}

function overlayUrl(p: string, forPreview = false) {
  const q = new URLSearchParams({ u: me!, module: "0" });
  // L'aperçu impose toujours son profil (sinon il suivrait la source Bureau si elle est ouverte).
  if (p !== "principal" || forPreview) q.set("disp", p);
  if (forPreview) q.set("preview", "1");
  return `${appUrl("overlay.html")}?${q}`;
}

function setProfile(p: string) {
  profile = p;
  if (p === "bureau" && !ghost) ghost = "game";
  renderBars();
  stop?.();
  stop = watchLayout(me!, p, (l) => {
    layout = l;
    if (!dragging) render();
  });
  if ($<HTMLInputElement>("live").checked) preview.src = overlayUrl(p, true);
  const info = PROFILES.find((x) => x.id === p);
  $("profile-hint").textContent = info?.hint ?? "";
  $<HTMLInputElement>("url").value = overlayUrl(p);
  $("url-hint").textContent =
    p === "principal"
      ? "C'est l'adresse habituelle de ta source « K-OS · Re:log » : l'installateur OBS la met déjà."
      : p === "bureau"
        ? "Rien à changer dans OBS : ta source Re:log passe toute seule sur cette disposition quand la source Bureau est à l'écran."
        : `Pour que cette disposition s'applique, la source Re:log de la scène doit avoir « disp=${p} » dans son adresse.`;
}

function renderBars() {
  seg("profiles", PROFILES, profile, setProfile);
  seg("ghosts", [{ id: "", label: "Aucun" }, ...LAYOUTS.map((l) => ({ id: l.id, label: `Bureau · ${l.label}` }))], ghost, (v) => {
    ghost = v as LayoutId | "";
    renderBars();
    render();
  });
}

$<HTMLInputElement>("live").addEventListener("change", (e) => {
  const on = (e.target as HTMLInputElement).checked;
  preview.hidden = !on;
  preview.src = on ? overlayUrl(profile, true) : "about:blank";
});

// ---------- Rendu ----------

const ghostRects = () => (ghost ? Object.entries(layoutRects(ghost)).map(([id, r]) => ({ id, ...r })) : []);
const overlaps = (a: BlockPos, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Blocs qui en chevauchent un autre (les blocs plein écran sont des zones, pas des panneaux). */
function conflicts(id: string): string[] {
  const p = posOf(layout, id);
  if (p.hidden || (p.w >= W && p.h >= H)) return [];
  const out: string[] = [];
  for (const b of BLOCKS) {
    if (b.id === id) continue;
    const q = posOf(layout, b.id);
    if (!q.hidden && !(q.w >= W && q.h >= H) && overlaps(p, q)) out.push(b.label);
  }
  for (const g of ghostRects()) if (overlaps(p, g)) out.push(`fenêtre ${g.id === "game" ? "jeu" : g.id === "cam" ? "cam" : "chat"} du Bureau`);
  return out;
}

function render() {
  stage.querySelectorAll(".blk, .ghost").forEach((e) => e.remove());
  for (const g of ghostRects()) {
    const d = document.createElement("div");
    d.className = "ghost";
    Object.assign(d.style, { left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px` });
    d.innerHTML = `<b>${g.id === "game" ? "JEU" : g.id === "cam" ? "CAM" : "CHAT"}</b>`;
    stage.appendChild(d);
  }
  // Les zones plein écran d'abord, pour que les panneaux restent cliquables par-dessus.
  const order = [...BLOCKS].sort((a, b) => posOf(layout, b.id).w * posOf(layout, b.id).h - posOf(layout, a.id).w * posOf(layout, a.id).h);
  let fullIndex = 0;
  for (const b of order) {
    const p = posOf(layout, b.id);
    const el = document.createElement("div");
    // Étiquette à l'intérieur pour les blocs qui touchent le haut de l'écran (zones plein écran…).
    if (p.y < 44) {
      el.classList.add("full");
      el.style.setProperty("--ty", `${fullIndex * 52}px`);
      fullIndex++;
    }
    el.className += ` blk${b.id === selected ? " sel" : ""}${p.hidden ? " off" : ""}${conflicts(b.id).length ? " bad" : ""}`;
    el.dataset.id = b.id;
    el.style.setProperty("--c", b.color);
    el.style.setProperty("--crgb", hexRgb(b.color));
    place(el, p);
    el.innerHTML = `<span class="tag">${b.label}${p.hidden ? " · masqué" : ""}</span><span class="dim"></span><span class="rs" title="Redimensionner"></span>`;
    el.querySelector(".dim")!.textContent = `${p.w} × ${p.h}${p.s !== 1 ? ` · ×${p.s}` : ""}`;
    el.addEventListener("pointerdown", (e) => startDrag(e, b.id, (e.target as HTMLElement).classList.contains("rs")));
    stage.appendChild(el);
  }
  renderList();
}

function place(el: HTMLElement, p: BlockPos) {
  Object.assign(el.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` });
}

function renderList() {
  const box = $("blist");
  box.replaceChildren();
  for (const b of BLOCKS) {
    const p = posOf(layout, b.id);
    const row = document.createElement("div");
    row.className = `brow${b.id === selected ? " sel" : ""}`;
    row.style.setProperty("--c", b.color);
    row.style.setProperty("--crgb", hexRgb(b.color));
    const bad = conflicts(b.id);
    row.innerHTML = `
      <div class="top"><b></b><span class="push"><button class="btn-sm" data-a="eye" title="Afficher / masquer">${p.hidden ? "🙈" : "👁"}</button><button class="btn-sm" data-a="reset" title="Position par défaut">↺</button></span></div>
      <small></small>${bad.length ? `<span class="warn">Chevauche : ${bad.join(", ")}</span>` : ""}
      ${b.id === selected ? `<div class="nums">${(["x", "y", "w", "h"] as const).map((f) => `<label>${f.toUpperCase()}<input type="number" data-f="${f}" value="${p[f]}" /></label>`).join("")}</div>
      <div class="scale">Taille du contenu<input type="range" min="0.5" max="2" step="0.05" value="${p.s}" data-f="s" /><output>×${p.s}</output></div>` : ""}`;
    row.querySelector("b")!.textContent = b.label;
    row.querySelector("small")!.textContent = b.hint;
    row.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("button, input")) return;
      selected = b.id;
      render();
    });
    row.querySelector<HTMLButtonElement>('[data-a="eye"]')!.onclick = () => saveBlock(me!, profile, b.id, { ...p, hidden: !p.hidden });
    row.querySelector<HTMLButtonElement>('[data-a="reset"]')!.onclick = () => resetBlock(me!, profile, b.id);
    row.querySelectorAll<HTMLInputElement>("input[data-f]").forEach((input) => {
      const ev = input.type === "range" ? "input" : "change";
      input.addEventListener(ev, () => {
        const f = input.dataset.f as keyof BlockPos;
        const next = { ...p, [f]: Number(input.value) };
        if (input.type === "range") row.querySelector("output")!.textContent = `×${input.value}`;
        saveBlock(me!, profile, b.id, next);
      });
    });
    box.appendChild(row);
  }
}

// ---------- Glisser, redimensionner, aimanter ----------

function snapTargets(id: string) {
  const xs = [0, 36, W / 2, W - 36, W];
  const ys = [0, 36, H / 2, H - 36, H];
  const rects = [...BLOCKS.filter((b) => b.id !== id).map((b) => posOf(layout, b.id)).filter((p) => !p.hidden), ...ghostRects()];
  for (const r of rects) {
    xs.push(r.x, r.x + r.w);
    ys.push(r.y, r.y + r.h);
  }
  return { xs, ys };
}

function snapValue(v: number, targets: number[]): { v: number; hit: number | null } {
  let best: number | null = null;
  for (const t of targets) if (Math.abs(t - v) <= SNAP && (best === null || Math.abs(t - v) < Math.abs(best - v))) best = t;
  return best === null ? { v: Math.round(v / GRID) * GRID, hit: null } : { v: best, hit: best };
}

function showGuides(vx: (number | null)[], vy: (number | null)[]) {
  stage.querySelectorAll(".guide").forEach((g) => g.remove());
  for (const x of vx) if (x !== null) stage.insertAdjacentHTML("beforeend", `<div class="guide v" style="left:${x - 1}px"></div>`);
  for (const y of vy) if (y !== null) stage.insertAdjacentHTML("beforeend", `<div class="guide h" style="top:${y - 1}px"></div>`);
}

let lastSave = 0;
function startDrag(e: PointerEvent, id: string, resize: boolean) {
  e.preventDefault();
  e.stopPropagation();
  if (selected !== id) {
    selected = id;
    render();
  }
  const el = stage.querySelector<HTMLElement>(`.blk[data-id="${id}"]`)!;
  el.setPointerCapture(e.pointerId);
  el.classList.add("drag");
  dragging = true;
  const start = posOf(layout, id);
  const sx = e.clientX;
  const sy = e.clientY;
  const { xs, ys } = snapTargets(id);
  const min = blockDef(id)?.min ?? { w: 80, h: 60 };
  let cur = start;
  const snapOn = () => $<HTMLInputElement>("snap").checked;

  const move = (ev: PointerEvent) => {
    const dx = (ev.clientX - sx) / k;
    const dy = (ev.clientY - sy) / k;
    let next: BlockPos;
    const gx: (number | null)[] = [];
    const gy: (number | null)[] = [];
    if (resize) {
      let r = start.x + start.w + dx;
      let b = start.y + start.h + dy;
      if (snapOn()) {
        const sr = snapValue(r, xs);
        const sb = snapValue(b, ys);
        r = sr.v;
        b = sb.v;
        gx.push(sr.hit);
        gy.push(sb.hit);
      }
      next = { ...start, w: Math.max(min.w, r - start.x), h: Math.max(min.h, b - start.y) };
    } else {
      let x = start.x + dx;
      let y = start.y + dy;
      if (snapOn()) {
        // Aimante le bord le plus proche (gauche ou droite, haut ou bas).
        const l = snapValue(x, xs);
        const r = snapValue(x + start.w, xs);
        const t = snapValue(y, ys);
        const b = snapValue(y + start.h, ys);
        if (r.hit !== null && (l.hit === null || Math.abs(r.v - (x + start.w)) < Math.abs(l.v - x))) {
          x = r.v - start.w;
          gx.push(r.hit);
        } else {
          x = l.v;
          gx.push(l.hit);
        }
        if (b.hit !== null && (t.hit === null || Math.abs(b.v - (y + start.h)) < Math.abs(t.v - y))) {
          y = b.v - start.h;
          gy.push(b.hit);
        } else {
          y = t.v;
          gy.push(t.hit);
        }
      }
      next = { ...start, x, y };
    }
    cur = clampPos(next, min);
    place(el, cur);
    el.querySelector(".dim")!.textContent = `${cur.w} × ${cur.h}${cur.s !== 1 ? ` · ×${cur.s}` : ""}`;
    showGuides(gx, gy);
    // L'overlay OBS suit pendant le geste (au plus ~6 fois par seconde).
    if (Date.now() - lastSave > 160) {
      lastSave = Date.now();
      saveBlock(me!, profile, id, cur);
    }
  };
  const up = () => {
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
    showGuides([], []);
    dragging = false;
    layout = { ...layout, [id]: cur };
    saveBlock(me!, profile, id, cur);
    render();
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}

// Flèches du clavier : déplacement fin du bloc sélectionné (Maj = 10 px).
document.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).closest("input, textarea, select")) return;
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d) return;
  e.preventDefault();
  const step = e.shiftKey ? 10 : 1;
  const p = posOf(layout, selected);
  saveBlock(me!, profile, selected, { ...p, x: p.x + d[0] * step, y: p.y + d[1] * step });
});

$("reset-all").addEventListener("click", () => resetProfile(me, profile));
$("url-copy").addEventListener("click", async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  await navigator.clipboard.writeText($<HTMLInputElement>("url").value);
  b.textContent = "✓";
  setTimeout(() => (b.textContent = "Copier"), 1500);
});

setProfile(PROFILES.some((p) => p.id === profile) ? profile : "principal");
