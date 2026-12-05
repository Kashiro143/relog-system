import { serverNow } from "../relog/serverTime";
import { watchBoard, watchDisplay, watchMission, watchMood, watchNodes, watchResults, watchTaps } from "./data";
import {
  DEFAULT_DISPLAY,
  MOODS,
  SYMBOLS,
  TYPE_LABEL,
  clock,
  countActive,
  displayName,
  moodCounts,
  tapTotal,
  type BoardRow,
  type Display,
  type Mission,
  type Results,
  type Tap,
} from "./model";
import { agentUrl, qrSvg } from "./qr";

// Console agent sur l'overlay (1920 × 1080) : QR code, panneau de mission,
// nœuds connectés, humeur, top 3, compte à rebours. Dans la couche collective :
// le bouton panique la coupe avec le reste. Sa place se règle dans la page
// Disposition (bloc « console ») : le contenu suit son calque.

const STYLE = `
.cag { position: absolute; left: 0; top: 0; width: 100%; display: grid; gap: 10px; font: 500 18px/1.35 var(--ov-font, "Inter", "Segoe UI", sans-serif); color: var(--ov-text, #eef2ff); transition: opacity .5s, transform .5s; }
.cag.off { opacity: 0; transform: translateY(-14px); }
.cag .box { position: relative; padding: 14px 16px; background: var(--ov-bg, rgba(3, 8, 50, 0.9)); border-radius: var(--ov-radius, 0); box-shadow: var(--ov-shadow, none); border-left: 3px solid rgb(var(--ov-accent, 0, 212, 255)); }
.cag .box::after { content: ""; position: absolute; inset: 5px -5px -5px 5px; border: 2px solid rgba(var(--ov-accent, 0, 212, 255), 0.55); border-left: 0; border-top: 0; pointer-events: none; }
.cag .box[hidden] { display: none; }
.cag .hd { display: flex; align-items: center; gap: 12px; }
.cag .hd b { background: var(--ov-tag-bg, #000); color: var(--ov-tag-fg, #fff); border-radius: var(--ov-radius, 0); font: 400 15px var(--ov-res, "MADE Outer Sans Alt", "Michroma", sans-serif); letter-spacing: 4px; padding: 6px 14px; }
.cag .hd i { width: 34px; height: 14px; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 14'%3E%3Cg fill='%2300d4ff'%3E%3Cpath d='M6 0h7L7 14H0z'/%3E%3Cpath d='M19 0h7l-6 14h-7z'/%3E%3Cpath d='M32 0h7l-6 14h-7z'/%3E%3C/g%3E%3C/svg%3E") no-repeat center / contain; }
.cag .hd span { margin-left: auto; font: 600 14px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: rgb(var(--ov-ok, 61, 255, 176)); }
.cag .hd span::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 7px; background: rgb(var(--ov-ok, 61, 255, 176)); box-shadow: 0 0 8px rgb(var(--ov-ok, 61, 255, 176)); animation: cag-blink 1.6s infinite; }
.cag .ban { font: 400 13px var(--ov-res, "MADE Outer Sans Alt", "Michroma", sans-serif); letter-spacing: 3px; color: rgb(var(--ov-bad, 255, 84, 112)); margin-bottom: 6px; animation: cag-blink 1.2s infinite; }
.cag .ban.end { color: rgb(var(--ov-warn, 255, 204, 51)); animation: none; }
.cag .meta { display: flex; justify-content: space-between; font: 600 13px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: var(--ov-dim, #9fb0ff); text-transform: uppercase; letter-spacing: 1px; }
.cag .meta .t { color: var(--ov-strong, #fff); font-size: 16px; }
.cag .meta .t.low { color: rgb(var(--ov-bad, 255, 84, 112)); }
.cag .q { font-weight: 700; font-size: 21px; margin: 4px 0 10px; overflow-wrap: anywhere; }
.cag .opt { position: relative; display: flex; justify-content: space-between; gap: 10px; padding: 6px 10px; margin-top: 5px; background: rgba(255,255,255,.05); overflow: hidden; font-size: 16px; }
.cag .opt .fill { position: absolute; inset: 0 auto 0 0; background: rgba(var(--ov-accent, 0, 212, 255), .22); transition: width .6s; }
.cag .opt.ok { outline: 2px solid rgb(var(--ov-ok, 61, 255, 176)); }
.cag .opt.ok .fill { background: rgba(var(--ov-ok, 61, 255, 176), .28); }
.cag .opt span { position: relative; overflow-wrap: anywhere; }
.cag .opt em { position: relative; font: 600 14px var(--ov-num, "JetBrains Mono", Consolas, monospace); font-style: normal; color: rgb(var(--ov-accent, 0, 212, 255)); }
.cag .big { font: 600 15px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: var(--ov-dim, #c4cdf3); }
.cag .bar { position: relative; height: 26px; background: rgba(255,255,255,.07); border: 1px solid rgba(var(--ov-accent, 0, 212, 255),.5); overflow: hidden; }
.cag .bar div { position: absolute; inset: 0 auto 0 0; background: repeating-linear-gradient(115deg, rgb(var(--ov-accent, 0, 212, 255)) 0 14px, #00a8d6 14px 22px); transition: width .4s; }
.cag .bar.done div { background: repeating-linear-gradient(115deg, rgb(var(--ov-ok, 61, 255, 176)) 0 14px, #22c98a 14px 22px); }
.cag .bar b { position: absolute; inset: 0; display: grid; place-items: center; font: 700 14px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: #fff; text-shadow: 0 0 4px #000, 0 0 2px #000; }
.cag .rw { margin-top: 8px; font-weight: 700; color: rgb(var(--ov-ok, 61, 255, 176)); }
.cag .code { display: flex; gap: 8px; margin: 2px 0 8px; }
.cag .code span { width: 46px; height: 46px; display: grid; place-items: center; font-size: 28px; background: rgba(0,0,0,.45); border: 1px solid rgba(var(--ov-accent, 0, 212, 255),.5); color: var(--c, #fff); }
.cag .clue { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
.cag .clue .s { width: 26px; text-align: center; font-size: 19px; color: var(--c); }
.cag .pegs { margin-left: auto; display: flex; gap: 4px; }
.cag .pegs i { width: 12px; height: 12px; border-radius: 50%; border: 1px solid #6e7bbf; }
.cag .pegs i.b { background: rgb(var(--ov-ok, 61, 255, 176)); border-color: rgb(var(--ov-ok, 61, 255, 176)); }
.cag .pegs i.w { background: rgb(var(--ov-warn, 255, 204, 51)); border-color: rgb(var(--ov-warn, 255, 204, 51)); }
.cag .win { margin-top: 6px; font-weight: 700; color: rgb(var(--ov-ok, 61, 255, 176)); }
.cag .mood { display: flex; gap: 6px; margin-top: 10px; }
.cag .mood div { flex: 1; display: grid; justify-items: center; gap: 3px; padding: 4px 0; background: rgba(255,255,255,.05); font: 600 12px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: var(--ov-dim, #9fb0ff); }
.cag .mood div.hot { background: rgba(var(--ov-accent, 0, 212, 255),.2); color: var(--ov-strong, #fff); }
.cag .mood b { font-size: 20px; font-weight: 400; }
.cag .top { display: grid; gap: 3px; margin-top: 10px; font-size: 15px; }
.cag .top div { display: flex; gap: 10px; }
.cag .top .r { width: 22px; font: 700 14px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: rgb(var(--ov-accent, 0, 212, 255)); }
.cag .top .p { margin-left: auto; font: 600 14px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: rgb(var(--ov-ok, 61, 255, 176)); }
.cag .idle { font: 13px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: var(--ov-dim, #9fb0ff); margin-top: 6px; }
.cag .qr { display: flex; align-items: center; gap: 14px; }
.cag .qr .img { width: 150px; height: 150px; flex: none; background: #fff; }
.cag .qr .img svg { width: 100%; height: 100%; display: block; }
.cag .qr b { display: block; font: 400 14px var(--ov-res, "MADE Outer Sans Alt", "Michroma", sans-serif); letter-spacing: 3px; color: var(--ov-strong, #fff); margin-bottom: 6px; }
.cag .qr small { display: block; font-size: 14px; color: var(--ov-dim, #c4cdf3); }
@keyframes cag-blink { 50% { opacity: .45; } }
`;

function injectStyleOnce() {
  if (document.getElementById("cag-style")) return;
  const s = document.createElement("style");
  s.id = "cag-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function pegs(b: number, w: number) {
  return `<span class="pegs">${Array.from({ length: 4 }, (_, i) => `<i class="${i < b ? "b" : i < b + w ? "w" : ""}"></i>`).join("")}</span>`;
}

export function symbolHtml(d: string, cls = "s") {
  const sym = SYMBOLS[Number(d)] ?? { s: "?", c: "#fff" };
  return `<span class="${cls}" style="--c:${sym.c}">${sym.s}</span>`;
}

export function mountConsoleDisplay(root: HTMLElement, actorId: string) {
  injectStyleOnce();
  const box = document.createElement("div");
  box.className = "cag off";
  root.appendChild(box);

  let mission: Mission | null = null;
  let display: Display = DEFAULT_DISPLAY;
  let results: Results | null = null;
  let board: BoardRow[] = [];
  let nodes: Record<string, number> = {};
  let mood: Record<string, { r: number; at: number }> = {};
  let taps: Record<string, Tap> = {};
  let stopTaps: (() => void) | null = null;
  let tapsMid = "";
  const qr = qrSvg(agentUrl(actorId));

  const body = (m: Mission, now: number) => {
    const r = results?.mid === m.id ? results : null;
    const total = r?.total ?? 0;
    if (m.type === "vote" || m.type === "quiz") {
      const counts = r?.counts;
      const sum = counts ? Object.values(counts).reduce((a, n) => a + n, 0) : 0;
      const opts = (m.options ?? [])
        .map((o, i) => {
          const n = counts?.[i] ?? 0;
          const pct = sum ? Math.round((n / sum) * 100) : 0;
          const ok = m.type === "quiz" && m.correct === i;
          return `<div class="opt${ok ? " ok" : ""}"><div class="fill" style="width:${counts ? pct : 0}%"></div><span>${String.fromCharCode(65 + i)}. ${esc(o)}</span>${counts ? `<em>${pct}%</em>` : ""}</div>`;
        })
        .join("");
      return `${opts}<div class="big" style="margin-top:8px">${total} ${m.type === "vote" ? "vote" : "réponse"}${total > 1 ? "s" : ""}${m.type === "vote" && !counts && m.state === "live" ? " · résultats cachés" : ""}</div>`;
    }
    if (m.type === "gauge") {
      const goal = m.goal ?? 100;
      const sum = tapsMid === m.id ? tapTotal(taps) : 0;
      const pct = Math.min(100, Math.round((sum / goal) * 100));
      const done = m.done || sum >= goal;
      return `<div class="bar${done ? " done" : ""}"><div style="width:${pct}%"></div><b>${Math.min(sum, goal)} / ${goal}</b></div>${done ? `<div class="rw">OBJECTIF ATTEINT${m.reward ? ` · ${esc(m.reward)}` : ""}</div>` : m.reward ? `<div class="big" style="margin-top:6px">Récompense : ${esc(m.reward)}</div>` : ""}`;
    }
    // Casse-code
    const code = m.code ? [...m.code].map((d) => symbolHtml(d, "")).join("") : "<span>?</span><span>?</span><span>?</span><span>?</span>";
    const clues = (r?.best ?? []).map((c) => `<div class="clue">${[...c.g].map((d) => symbolHtml(d)).join("")}${pegs(c.b, c.w)}</div>`).join("");
    void now;
    return `<div class="code">${code}</div>${clues || `<div class="big">Aucun essai pour l'instant</div>`}<div class="big" style="margin-top:6px">${total} essai${total > 1 ? "s" : ""}</div>${m.winner ? `<div class="win">CODE CASSÉ PAR ${esc(displayName(m.winner))}</div>` : m.state === "closed" ? `<div class="win" style="color:#ffcc33">CODE NON CASSÉ</div>` : ""}`;
  };

  const render = () => {
    const now = serverNow();
    box.className = `cag${display.panel || display.qr ? "" : " off"}`;
    const active = countActive(nodes, now);
    const moods = moodCounts(mood, now);
    const maxMood = Math.max(...moods);
    let missionHtml = "";
    if (mission) {
      const left = mission.endsAt ? mission.endsAt - now : null;
      const live = mission.state === "live";
      missionHtml = `
        <div class="ban${live ? "" : " end"}">${live ? "PIRATAGE COLLECTIF EN COURS" : "MISSION TERMINÉE"}</div>
        <div class="meta"><span>${TYPE_LABEL[mission.type]}</span>${live && left !== null ? `<span class="t${left < 10000 ? " low" : ""}">${clock(left)}</span>` : ""}</div>
        <div class="q">${esc(mission.title)}</div>
        ${body(mission, now)}`;
    } else {
      missionHtml = `<div class="idle">En attente de mission · scanne le QR pour rejoindre</div>`;
    }
    const top = board.slice(0, 3);
    box.innerHTML = `
      <div class="box"${display.panel ? "" : " hidden"}>
        <div class="hd"><b>CONSOLE AGENT</b><i></i><span>${active} NŒUD${active > 1 ? "S" : ""}</span></div>
        ${missionHtml}
        ${maxMood ? `<div class="mood">${MOODS.map((md, i) => `<div class="${moods[i] && moods[i] === maxMood ? "hot" : ""}"><b>${md.emoji}</b>${moods[i]}</div>`).join("")}</div>` : ""}
        ${top.length ? `<div class="top">${top.map((r, i) => `<div><span class="r">#${i + 1}</span><span>${esc(displayName(r))}</span><span class="p">${r.pts}</span></div>`).join("")}</div>` : ""}
      </div>
      <div class="box qr"${display.qr ? "" : " hidden"}>
        <div class="img">${qr}</div>
        <div><b>DEVIENS AGENT</b><small>Scanne avec ton téléphone : vote, réagis, pirate avec le chat. Sans compte.</small></div>
      </div>`;
  };

  watchMission(actorId, (m) => {
    mission = m;
    if (m?.type === "gauge" && m.id !== tapsMid) {
      stopTaps?.();
      tapsMid = m.id;
      taps = {};
      stopTaps = watchTaps(actorId, m.id, (t) => {
        taps = t;
        render();
      });
    } else if (m?.type !== "gauge" && stopTaps) {
      stopTaps();
      stopTaps = null;
      tapsMid = "";
    }
    render();
  });
  watchDisplay(actorId, (d) => {
    display = d;
    render();
  });
  watchResults(actorId, (r) => {
    results = r;
    render();
  });
  watchBoard(actorId, (b) => {
    board = b;
    render();
  });
  watchNodes(actorId, (n) => {
    nodes = n;
    render();
  });
  watchMood(actorId, (m) => {
    mood = m;
    render();
  });
  // Compte à rebours, nœuds et humeur qui s'éteignent.
  setInterval(render, 1000);
}
