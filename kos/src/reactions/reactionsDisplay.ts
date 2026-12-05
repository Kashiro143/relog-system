import { watchActors } from "../registry";
import { connectChat, emoteUrl, type ChatConnection } from "../twitch/chat";
import { MOODS } from "../console/model";
import { watchMood } from "../console/data";
import { DEFAULT_REACTIONS, REACTIONS, detect, reactionParts, watchReactionSettings, type Reaction, type ReactionSettings } from "./reactions";

// Zone des réactions sur l'overlay : les emojis naissent en bas de la zone,
// montent en ondulant et s'effacent ; les notifications s'empilent au-dessus
// (3 au plus) et se regroupent quand plusieurs viewers font la même réaction.

const STYLE = `
.kos-react { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.kos-react .fl { position: absolute; bottom: 0; width: 64px; height: 64px; margin-left: -32px; display: grid; place-items: center; font-size: 54px; line-height: 1; will-change: transform, opacity; filter: drop-shadow(0 4px 10px rgba(0,0,0,.45)); }
.kos-react .fl img { width: 60px; height: 60px; object-fit: contain; }
.kos-react .notes { position: absolute; left: 0; right: 0; bottom: 0; display: flex; flex-direction: column-reverse; align-items: flex-end; gap: 8px; }
.kos-react .note { position: relative; max-width: 100%; padding: 9px 16px 10px; background: var(--ov-bg, linear-gradient(180deg, rgba(4, 10, 40, 0.92), rgba(2, 6, 28, 0.92))); border-radius: var(--ov-radius, 0); border: 1px solid rgba(var(--c-rgb, var(--ov-accent, 0, 212, 255)), 0.55); box-shadow: var(--ov-shadow, 0 0 18px rgba(var(--c-rgb, var(--ov-accent, 0, 212, 255)), 0.18), inset 0 0 14px rgba(var(--c-rgb, var(--ov-accent, 0, 212, 255)), 0.08)); color: var(--ov-text, #e6ecff); font: 500 18px/1.3 var(--ov-font, "Inter", "Segoe UI", sans-serif); letter-spacing: .2px; text-align: right; animation: kr-in .4s cubic-bezier(.2,.8,.3,1); transition: opacity .6s, transform .6s; }
.kos-react .note::before { content: "MESSAGE INDIRECT"; display: block; margin-bottom: 3px; font: 700 10px/1 var(--ov-head, "Inter", "Segoe UI", sans-serif); letter-spacing: 3px; color: rgba(var(--c-rgb, var(--ov-accent, 0, 212, 255)), 0.85); }
.kos-react .note span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.kos-react .note em { font-style: normal; font-weight: 700; color: var(--ov-strong, #7fe7ff); text-shadow: 0 0 8px rgba(var(--ov-accent, 0, 212, 255), 0.55); }
.kos-react .note.out { opacity: 0; transform: translateX(24px); }
@keyframes kr-in { from { opacity: 0; transform: translateX(30px); } to { opacity: 1; transform: none; } }
`;

function injectStyleOnce() {
  if (document.getElementById("kos-react-style")) return;
  const s = document.createElement("style");
  s.id = "kos-react-style";
  s.textContent = STYLE;
  document.head.appendChild(s);
}

const MAX_FLOATING = 28;
const USER_COOLDOWN = 2500;
const NOTE_MS = 4200;
const GROUP_MS = 6000;

export function mountReactionsDisplay(root: HTMLElement, actorId: string) {
  injectStyleOnce();
  root.classList.add("kos-react");
  const notes = document.createElement("div");
  notes.className = "notes";
  root.appendChild(notes);

  let settings: ReactionSettings = DEFAULT_REACTIONS;
  let channel = "";
  let chat: ChatConnection | null = null;
  const lastByUser = new Map<string, number>();
  let floating = 0;

  /** Un emoji (ou une emote) qui monte et s'efface. */
  function float(item: { emoji: string } | { emote: string }) {
    if (floating >= MAX_FLOATING) return;
    floating++;
    const el = document.createElement("div");
    el.className = "fl";
    if ("emote" in item) {
      const img = document.createElement("img");
      img.alt = "";
      img.src = emoteUrl(item.emote, 2);
      el.appendChild(img);
    } else el.textContent = item.emoji;
    const w = root.clientWidth || 400;
    const h = root.clientHeight || 500;
    // Les emojis partent de la moitié droite de la zone, à l'écart des notifications qui montent du bas.
    el.style.left = `${Math.round(w * (0.15 + Math.random() * 0.75))}px`;
    // Départ juste au-dessus des notifications, pour ne pas cacher leur texte.
    const base = notes.offsetHeight ? notes.offsetHeight + 10 : 0;
    el.style.bottom = `${base}px`;
    root.appendChild(el);
    const sway = (Math.random() - 0.5) * 80;
    const rise = Math.max(120, (h - base) * (0.6 + Math.random() * 0.35));
    const dur = 2400 + Math.random() * 1200;
    const rot = (Math.random() - 0.5) * 30;
    el.animate(
      [
        { transform: "translate(0, 20px) scale(0.4)", opacity: 0 },
        { transform: `translate(${sway * 0.3}px, -${rise * 0.15}px) scale(1.15) rotate(${rot * 0.3}deg)`, opacity: 1, offset: 0.12 },
        { transform: `translate(${-sway * 0.4}px, -${rise * 0.55}px) scale(1) rotate(${-rot * 0.5}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${sway}px, -${rise}px) scale(0.9) rotate(${rot}deg)`, opacity: 0 },
      ],
      { duration: dur, easing: "cubic-bezier(.25,.6,.4,1)", fill: "forwards" },
    ).onfinish = () => {
      el.remove();
      floating--;
    };
  }

  /** Texte façon message de sponsor : Pseudo éclate de rire. */
  function write(el: HTMLElement, r: Reaction, who: string, others: number) {
    const [before, name, after] = reactionParts(r, who, others);
    const span = el.querySelector("span")!;
    span.textContent = "";
    const em = document.createElement("em");
    em.textContent = name;
    span.append(before, em, after);
  }

  /** Notification, regroupée avec la précédente si c'est la même réaction. */
  const active = new Map<string, { el: HTMLElement; who: string; count: number; timer: ReturnType<typeof setTimeout>; at: number }>();
  function notify(r: Reaction, who: string) {
    const now = Date.now();
    const cur = active.get(r.id);
    if (cur && now - cur.at < GROUP_MS) {
      if (cur.who !== who) cur.count++;
      write(cur.el, r, cur.who, cur.count);
      clearTimeout(cur.timer);
      cur.timer = setTimeout(() => drop(r.id), NOTE_MS);
      return;
    }
    if (cur) drop(r.id);
    const el = document.createElement("div");
    el.className = "note";
    el.innerHTML = `<span></span>`;
    write(el, r, who, 0);
    notes.appendChild(el);
    active.set(r.id, { el, who, count: 0, timer: setTimeout(() => drop(r.id), NOTE_MS), at: now });
    // 3 notifications au plus : la plus ancienne part.
    while (notes.children.length > 3) {
      const oldest = [...active.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!oldest) break;
      drop(oldest[0]);
    }
  }
  function drop(id: string) {
    const n = active.get(id);
    if (!n) return;
    active.delete(id);
    clearTimeout(n.timer);
    n.el.classList.add("out");
    setTimeout(() => n.el.remove(), 650);
  }

  function burst(r: Reaction, n = 3) {
    for (let i = 0; i < n; i++) setTimeout(() => float({ emoji: r.emoji }), i * 140);
  }

  function connect() {
    chat?.close();
    chat = null;
    if (!channel || !settings.on) return;
    chat = connectChat(channel, {
      onMessage(m) {
        if (!settings.on) return;
        const d = detect(m);
        if (!d) return;
        const now = Date.now();
        // Anti-spam : une réaction toutes les 2,5 s par personne (le streamer et ses modos passent).
        if (!m.broadcaster && !m.moderator && now - (lastByUser.get(m.login) ?? 0) < USER_COOLDOWN) return;
        lastByUser.set(m.login, now);
        if (d.kind === "command") {
          burst(d.reaction);
          if (settings.notify) notify(d.reaction, settings.names && !d.anonymous ? m.user : "");
        } else if (settings.emotes) d.items.forEach((it, i) => setTimeout(() => float(it), i * 120));
      },
    });
  }

  watchActors((actors) => {
    const a = actors[actorId];
    if ((a?.twitch ?? "") !== channel) {
      channel = a?.twitch ?? "";
      connect();
    }
  });

  let lastTest = -1;
  let firstSettings = true;
  watchReactionSettings(actorId, (s) => {
    const wasOn = settings.on;
    settings = s;
    if (wasOn !== s.on) connect();
    // Bouton « Tester » du tableau de bord (ignoré au chargement de la page).
    if (s.test && s.test.seq !== lastTest) {
      const fresh = !firstSettings && Date.now() - s.test.at < 15000;
      lastTest = s.test.seq;
      const r = REACTIONS.find((x) => x.id === s.test!.kind) ?? REACTIONS[0];
      if (fresh && s.on) {
        burst(r, 5);
        if (s.notify) notify(r, s.names ? "Viewer_Test" : "");
      }
    }
    firstSettings = false;
  });

  // Réactions du téléphone (Console agent) : anonymes, elles montent sans notification.
  const seen = new Map<string, number>();
  let firstMood = true;
  watchMood(actorId, (mood) => {
    for (const [uid, m] of Object.entries(mood)) {
      if (!m || typeof m.at !== "number") continue;
      const prev = seen.get(uid);
      seen.set(uid, m.at);
      if (firstMood || prev === m.at || Date.now() - m.at > 10000) continue;
      if (settings.on && settings.phone && MOODS[m.r]) float({ emoji: MOODS[m.r].emoji });
    }
    firstMood = false;
  });
}
