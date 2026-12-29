import type { Line } from "./model";

// Terminal du Starting soon, repris de starting-soon/display.html : deux styles
// (classique cyan, techwear), frappe caractère par caractère, glitch « raid ».
// Le texte passe toujours par textContent : jamais interprété comme du HTML.

const CHAR_DELAY = 35;
const LINE_DELAY = 400;
const GAP = 800;
const RAID_MS = 12_000;

export const TERMINAL_STYLE = `
.st-term { position: absolute; inset: 0; overflow: hidden; }
.st-term.skin-classic { font-family: "Courier New", monospace; font-size: 32px; font-weight: bold; color: #00ffff; text-shadow: 0 0 12px #00ffff; transition: filter .3s ease; }
.st-term.skin-classic .box { position: absolute; top: 60px; left: 60px; width: 85%; line-height: 1.5; white-space: pre-wrap; }
.st-term.skin-classic .meta { display: none; }
.st-term.skin-classic .text::after { content: "█"; animation: st-blink 1s steps(1) infinite; margin-left: 4px; }
.st-term.skin-classic.raid { animation: st-shake .2s infinite; filter: hue-rotate(110deg) contrast(180%) brightness(1.3); }
@keyframes st-blink { 50% { opacity: 0; } }
@keyframes st-shake { 0% { transform: translate(0,0); } 25% { transform: translate(-4px,4px); } 50% { transform: translate(4px,-4px); } 75% { transform: translate(-4px,-4px); } 100% { transform: translate(4px,4px); } }
.st-term.skin-techwear { font-family: "Inter", "Segoe UI", sans-serif; color: #fff; display: flex; align-items: flex-end; padding: 80px; box-sizing: border-box; transition: background .4s cubic-bezier(.16,1,.3,1); }
.st-term.skin-techwear .box { border-left: 2px solid #fff; padding-left: 26px; opacity: 0; transform: translateY(20px); transition: all .6s cubic-bezier(.16,1,.3,1); }
.st-term.skin-techwear .box.visible { opacity: 1; transform: translateY(0); }
.st-term.skin-techwear .meta { font-size: 12px; letter-spacing: 5px; color: rgba(255,255,255,.4); margin-bottom: 10px; font-weight: 700; }
.st-term.skin-techwear .text { font-size: 44px; font-weight: 200; letter-spacing: 1px; text-transform: uppercase; white-space: pre-wrap; }
.st-term.skin-techwear.raid { background: #ff003c; }
.st-term.skin-techwear.raid .box { border-left-color: #000; }
.st-term.skin-techwear.raid .text, .st-term.skin-techwear.raid .meta { color: #000; font-weight: 700; }
`;

export interface Terminal {
  setSkin(s: "classic" | "techwear"): void;
  /** Fait tourner les messages ; `next()` est relu avant chaque message. */
  run(next: () => Line[], holdMs: () => number): void;
  /** Coupe la boucle, tape ce message, le garde affiché, puis la boucle reprend si elle tournait. */
  typeNow(text: string, raid: boolean): Promise<void>;
  /** Arrête la boucle et tape ce texte une fois (le lancement) ; se résout à la fin de la frappe. */
  typeOnce(text: string): Promise<void>;
  stop(): void;
  clear(): void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function mountTerminal(root: HTMLElement): Terminal {
  const el = document.createElement("div");
  el.className = "st-term skin-classic";
  el.innerHTML = `<div class="box"><div class="meta">DATA_STREAM // NOMINAL</div><div class="text"></div></div>`;
  root.append(el);
  const box = el.querySelector<HTMLElement>(".box")!;
  const meta = el.querySelector<HTMLElement>(".meta")!;
  const text = el.querySelector<HTMLElement>(".text")!;
  let token = 0;
  let raidTimer: ReturnType<typeof setTimeout> | undefined;
  let loopArgs: { next: () => Line[]; holdMs: () => number } | null = null;

  function clear() {
    clearTimeout(raidTimer);
    text.textContent = "";
    el.classList.remove("raid");
    box.classList.remove("visible");
  }

  async function type(m: Line, my: number): Promise<boolean> {
    clear();
    if (m.raid) {
      el.classList.add("raid");
      meta.textContent = "CRITICAL_ALERT // INTRUSION";
      raidTimer = setTimeout(() => el.classList.remove("raid"), RAID_MS);
    } else meta.textContent = "DATA_STREAM // NOMINAL";
    await sleep(150);
    if (my !== token) return false;
    box.classList.add("visible");
    for (const line of m.text.split("\n")) {
      if (text.textContent) text.textContent += "\n";
      for (const ch of line) {
        if (my !== token) return false;
        text.textContent += ch;
        await sleep(CHAR_DELAY);
      }
      await sleep(LINE_DELAY);
    }
    return my === token;
  }

  async function loop(my: number) {
    let i = 0;
    while (my === token && loopArgs) {
      const list = loopArgs.next();
      if (!list.length) return;
      const m = list[i % list.length];
      i++;
      if (!(await type(m, my))) return;
      await sleep(loopArgs.holdMs());
      if (my !== token) return;
      clear();
      await sleep(GAP);
    }
  }

  return {
    setSkin(s) {
      el.classList.remove("skin-classic", "skin-techwear");
      el.classList.add(`skin-${s}`);
    },
    run(next, holdMs) {
      loopArgs = { next, holdMs };
      void loop(++token);
    },
    async typeNow(t, raid) {
      const my = ++token;
      if (!(await type({ text: t, raid }, my))) return;
      await sleep(loopArgs?.holdMs() ?? 6000);
      if (my !== token) return;
      if (loopArgs) {
        clear();
        await sleep(GAP);
        if (my === token) void loop(my);
      }
    },
    async typeOnce(t) {
      loopArgs = null;
      await type({ text: t, raid: false }, ++token);
    },
    stop() {
      token++;
      loopArgs = null;
    },
    clear,
  };
}
