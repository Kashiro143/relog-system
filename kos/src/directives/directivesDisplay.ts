import { serverNow } from "../relog/serverTime";
import { watchLive, watchNotice, watchRules } from "./data";
import { INTRO_MS, NOTICE_MS, RESULT_MS, activeRules, clock, type Live, type Notice, type Rule } from "./model";

// Directives sur l'overlay : défi en cours (annonce, chrono, résultat), règles
// actives et refus publics. Dans la couche collective : le bouton panique coupe
// aussi ce panneau. Sa place se règle dans Disposition (bloc « directives »).

const STYLE = `
.kdir { position: absolute; left: 0; top: 0; width: 100%; display: grid; gap: 10px; font: 500 18px/1.3 var(--ov-font, "Inter", "Segoe UI", sans-serif); color: var(--ov-text, #e6ecff); }
.kdir .win { --k: var(--ov-accent, 0, 212, 255); padding: 12px 16px 14px; background: var(--ov-bg, linear-gradient(180deg, rgba(4, 10, 40, .93), rgba(2, 6, 28, .93))); border: 1px solid rgba(var(--k), .6); border-radius: var(--ov-radius, 0); box-shadow: var(--ov-shadow, 0 0 18px rgba(var(--k), .2), inset 0 0 14px rgba(var(--k), .08)); animation: kdir-in .45s cubic-bezier(.2,.8,.3,1); }
.kdir .win.won { --k: var(--ov-ok, 61, 255, 176); }
.kdir .win.lost, .kdir .win.no { --k: var(--ov-bad, 255, 84, 112); }
.kdir .win.rules { --k: var(--ov-warn, 255, 204, 51); padding: 9px 16px 11px; }
.kdir .hd { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font: 700 11px/1.4 var(--ov-head, "Inter", "Segoe UI", sans-serif); letter-spacing: 3px; color: rgb(var(--k)); }
.kdir .hd b { font: 700 22px/1 var(--ov-num, "JetBrains Mono", Consolas, monospace); letter-spacing: 0; color: var(--ov-strong, #fff); }
.kdir .hd b.low { color: rgb(var(--ov-bad, 255, 84, 112)); }
.kdir .tx { margin-top: 5px; font-weight: 700; font-size: 20px; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.kdir .intro .tx { font-size: 26px; }
.kdir .win.intro { animation: kdir-in .45s cubic-bezier(.2,.8,.3,1), kdir-glow 1.2s 4 alternate; }
.kdir .res { margin-top: 4px; font: 400 26px var(--ov-res, "MADE Outer Sans Alt", "Michroma", sans-serif); letter-spacing: 2px; color: rgb(var(--k)); }
.kdir .ln { margin-top: 5px; font-size: 15px; color: var(--ov-dim, #c4cdf3); overflow-wrap: anywhere; }
.kdir .ln b { color: var(--ov-strong, #fff); }
.kdir .by b { color: var(--ov-strong, #7fe7ff); }
.kdir .rl { display: flex; align-items: baseline; gap: 10px; margin-top: 4px; font-size: 16px; }
.kdir .rl span { flex: 1; min-width: 0; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.kdir .rl em { font: 600 13px var(--ov-num, "JetBrains Mono", Consolas, monospace); color: rgb(var(--ov-warn, 255, 204, 51)); }
@keyframes kdir-in { from { opacity: 0; transform: translateY(-14px); } to { opacity: 1; transform: none; } }
@keyframes kdir-glow { to { box-shadow: 0 0 34px rgba(var(--k), .6), inset 0 0 20px rgba(var(--k), .2); } }
`;

function el(tag: string, cls: string, text = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

function line(label: string, value: string, cls = "") {
  const d = el("div", `ln ${cls}`.trim(), `${label} `);
  d.appendChild(el("b", "", value));
  return d;
}

export function mountDirectivesDisplay(root: HTMLElement, actorId: string) {
  if (!document.getElementById("kdir-style")) {
    const s = document.createElement("style");
    s.id = "kdir-style";
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const box = el("div", "kdir");
  root.appendChild(box);

  let live: Live | null = null;
  let rules: Record<string, Rule> = {};
  let notice: Notice | null = null;
  // Trois zones séparées : l'une ne rejoue pas son animation quand l'autre change.
  const zones = [0, 1, 2].map(() => ({ el: box.appendChild(el("div", "")), key: "" }));
  zones.forEach((z) => (z.el.style.display = "contents"));

  function zone(i: number, key: string, build: () => HTMLElement | null) {
    const z = zones[i];
    if (z.key === key) return;
    z.key = key;
    z.el.textContent = "";
    const w = build();
    if (w) z.el.appendChild(w);
  }

  function win(cls: string, title: string, withClock = false) {
    const w = el("div", `win ${cls}`.trim());
    const hd = el("div", "hd");
    hd.appendChild(el("span", "", title));
    if (withClock) hd.appendChild(el("b", "clk"));
    w.appendChild(hd);
    return w;
  }

  function render() {
    const now = serverNow();
    const l = live;
    const isLive = l?.state === "live";
    const intro = isLive && now - l.startedAt < INTRO_MS;
    const result = !!l && !isLive && now - (l.endedAt ?? 0) < RESULT_MS;
    zone(0, l && (isLive || result) ? JSON.stringify([{ ...l, endsAt: !!l.endsAt }, intro]) : "", () => {
      if (!l || !(isLive || result)) return null;
      const w = win(isLive ? (intro ? "intro" : "") : l.state, intro ? "NOUVELLE DIRECTIVE" : `DIRECTIVE ${l.n}`, !!l.endsAt && isLive);
      w.appendChild(el("div", "tx", l.text));
      if (result) w.appendChild(el("div", "res", l.state === "won" ? "RÉUSSIE" : "ÉCHOUÉE"));
      if (l.reward && l.state !== "lost") w.appendChild(line("Récompense :", l.reward));
      if (l.fail && l.state !== "won") w.appendChild(line("Échec :", l.fail));
      if (l.by) w.appendChild(line("Proposée par", l.by, "by"));
      return w;
    });

    const list = activeRules(rules, now);
    zone(1, list.length ? JSON.stringify(list) : "", () => {
      if (!list.length) return null;
      const w = win("rules", list.length > 1 ? "RÈGLES ACTIVES" : "RÈGLE ACTIVE");
      for (const [id, r] of list) {
        const row = el("div", "rl");
        row.appendChild(el("span", "", r.text));
        if (r.endsAt) {
          const t = el("em", "");
          t.dataset.rule = id;
          row.appendChild(t);
        }
        w.appendChild(row);
      }
      return w;
    });

    const no = notice && now - notice.at < NOTICE_MS ? notice : null;
    zone(2, no ? JSON.stringify(no) : "", () => {
      if (!no) return null;
      const w = win("no", no.kind === "defi" ? "DÉFI REFUSÉ" : "RÈGLE REFUSÉE");
      w.appendChild(el("div", "tx", no.text));
      w.appendChild(line("Proposition de", no.by, "by"));
      return w;
    });

    const clk = box.querySelector(".clk");
    if (clk && l?.endsAt) {
      const left = l.endsAt - now;
      clk.textContent = clock(left);
      clk.classList.toggle("low", left < 30000);
    }
    box.querySelectorAll<HTMLElement>("[data-rule]").forEach((t) => (t.textContent = clock((rules[t.dataset.rule!]?.endsAt ?? now) - now)));
  }

  watchLive(actorId, (v) => {
    live = v;
    render();
  });
  watchRules(actorId, (v) => {
    rules = v;
    render();
  });
  watchNotice(actorId, (v) => {
    notice = v;
    render();
  });
  setInterval(render, 500);
}
