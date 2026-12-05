import { watchLive } from "./data";
import type { LiveState } from "./data";
import { termSkinClass } from "./skin";
import { OV_STYLE_EVENT } from "../../overlay/overlayStyle";

const RAID_DURATION_MS = 12000;

const STYLE = `
.kos-term-root { position: absolute; inset: 0; overflow: hidden; font-family: "Courier New", monospace; }

/* --- Skin CLASSIC : terminal cyan phosphore (hérité de terminal/display_idle.html) --- */
.kos-term-root.skin-classic {
  color: rgba(0, 255, 255, 0.85);
  font-size: 22px;
  text-shadow: 0 0 6px #00ffff;
  transition: filter 0.3s ease;
}
.kos-term-root.skin-classic .kos-term-box {
  position: absolute; bottom: 40px; left: 40px; width: 85%; line-height: 1.4; white-space: pre-wrap;
}
.kos-term-root.skin-classic .kos-term-meta { display: none; }
.kos-term-root.skin-classic.raid {
  animation: kos-term-shake 0.2s infinite;
  filter: hue-rotate(110deg) contrast(180%) brightness(1.3);
}
@keyframes kos-term-shake {
  0% { transform: translate(0, 0); }
  25% { transform: translate(-4px, 4px); }
  50% { transform: translate(4px, -4px); }
  75% { transform: translate(-4px, -4px); }
  100% { transform: translate(4px, 4px); }
}

/* --- Skin TECHWEAR : HUD minimal (hérité de Terminal techwear/Techwear_Display.html) --- */
.kos-term-root.skin-techwear {
  font-family: "Inter", "Segoe UI", sans-serif;
  color: #fff;
  display: flex; align-items: flex-end; padding: 50px;
  transition: background 0.4s cubic-bezier(0.16, 1, 0.3, 1);
}
.kos-term-root.skin-techwear .kos-term-box {
  border-left: 2px solid #fff; padding-left: 26px;
  opacity: 0; transform: translateY(20px);
  transition: all 0.6s cubic-bezier(0.16, 1, 0.3, 1);
}
.kos-term-root.skin-techwear .kos-term-box.visible { opacity: 1; transform: translateY(0); }
.kos-term-root.skin-techwear .kos-term-meta {
  font-size: 10px; letter-spacing: 5px; color: rgba(255,255,255,0.4); margin-bottom: 8px; font-weight: 700;
}
.kos-term-root.skin-techwear .kos-term-text {
  font-size: 30px; font-weight: 200; letter-spacing: 1px; text-transform: uppercase; white-space: pre-wrap;
}
.kos-term-root.skin-techwear.raid { background: #ff003c; }
.kos-term-root.skin-techwear.raid .kos-term-box { border-left-color: #000; }
.kos-term-root.skin-techwear.raid .kos-term-text,
.kos-term-root.skin-techwear.raid .kos-term-meta { color: #000; font-weight: 700; }

/* --- Skin OV : « Style du compte », couleurs et polices du style de l'overlay (ovStyles.css) --- */
.kos-term-root.skin-ov { font: 500 24px/1.4 var(--ov-font, "Inter", "Segoe UI", sans-serif); color: var(--ov-text, #eef2ff); }
.kos-term-root.skin-ov .kos-term-box {
  position: absolute; bottom: 40px; left: 40px; max-width: 85%; padding: 14px 20px;
  background: var(--ov-bg, rgba(3, 8, 50, 0.9)); border-left: 3px solid rgb(var(--ov-accent, 0, 212, 255));
  border-radius: var(--ov-radius, 0); box-shadow: var(--ov-shadow, none);
  opacity: 0; transform: translateY(10px); transition: opacity .3s, transform .3s;
}
.kos-term-root.skin-ov .kos-term-text { white-space: pre-wrap; }
.kos-term-root.skin-ov .kos-term-box.visible { opacity: 1; transform: none; }
.kos-term-root.skin-ov .kos-term-meta { margin-bottom: 6px; font: 700 12px/1.2 var(--ov-head, "Inter", "Segoe UI", sans-serif); letter-spacing: 3px; color: rgb(var(--ov-accent, 0, 212, 255)); }
.kos-term-root.skin-ov.raid .kos-term-box { border-left-color: rgb(var(--ov-bad, 255, 84, 112)); animation: kos-term-shake 0.2s infinite; }
.kos-term-root.skin-ov.raid .kos-term-meta { color: rgb(var(--ov-bad, 255, 84, 112)); }
`;

function injectStyleOnce() {
  if (document.getElementById("kos-term-style")) return;
  const style = document.createElement("style");
  style.id = "kos-term-style";
  style.textContent = STYLE;
  document.head.appendChild(style);
}

async function typeLine(el: HTMLElement, text: string, charDelay: number) {
  for (const char of text) {
    el.textContent += char;
    await new Promise((r) => setTimeout(r, charDelay));
  }
}

export function mountTerminalDisplay(root: HTMLElement, actorId: string) {
  injectStyleOnce();
  root.classList.add("kos-term-root", "skin-classic");
  root.innerHTML = `
    <div class="kos-term-box">
      <div class="kos-term-meta">DATA_STREAM // NOMINAL</div>
      <div class="kos-term-text"></div>
    </div>`;

  const box = root.querySelector<HTMLElement>(".kos-term-box")!;
  const meta = root.querySelector<HTMLElement>(".kos-term-meta")!;
  const textEl = root.querySelector<HTMLElement>(".kos-term-text")!;

  let raidTimer: ReturnType<typeof setTimeout> | undefined;
  let runId = 0;

  let skin: string | undefined;
  const applySkin = () => {
    root.classList.remove("skin-classic", "skin-techwear", "skin-ov");
    root.classList.add(termSkinClass(skin, document.documentElement.dataset.ovStyle));
  };
  window.addEventListener(OV_STYLE_EVENT, applySkin);

  async function render(state: LiveState) {
    skin = state.skin;
    applySkin();

    if (state.type === "RESET" || !state.text) {
      textEl.textContent = "";
      root.classList.remove("raid");
      box.classList.remove("visible");
      return;
    }

    clearTimeout(raidTimer);
    if (state.raid) {
      root.classList.add("raid");
      meta.textContent = "CRITICAL_ALERT // INTRUSION";
      raidTimer = setTimeout(() => root.classList.remove("raid"), RAID_DURATION_MS);
    } else {
      root.classList.remove("raid");
      meta.textContent = state.from ? `SIGNAL // ${state.from.toUpperCase()}` : "DATA_STREAM // NOMINAL";
    }

    const myRun = ++runId;
    box.classList.remove("visible");
    textEl.textContent = "";
    await new Promise((r) => setTimeout(r, 150));
    if (myRun !== runId) return;
    box.classList.add("visible");

    for (const line of state.text.split("\n")) {
      if (myRun !== runId) return;
      if (textEl.textContent) textEl.textContent += "\n";
      await typeLine(textEl, line, 22);
    }
  }

  watchLive(actorId, render);
}
