import "../theme.css";
import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { requireMember } from "../auth";
import { watchActors } from "../registry";
import { watchRooms } from "../relog/room";
import { HORS_PROGRAMME, dansProgramme } from "../app/programme";
import { CATALOG, TOOL_GROUPS, type ToolId, type ToolState } from "../tools";
import { setTool, watchMyTools } from "../toolsLive";
import type { Actor } from "../types";

const member = await requireMember();
const me = member.actorId;
const $ = (id: string) => document.getElementById(id)!;

// ---------- Mes outils ----------
// Une tuile par outil : un clic l'allume ou l'éteint. Le choix vaut partout
// (menu, Cockpit, overlay, Disposition, installation OBS).

const STATE_TEXT: Record<ToolState, string> = { on: "ON", off: "OFF", locked: "🔒" };

if (me) {
  const panel = $("my-tools");
  panel.hidden = false;
  const box = $("tiles");
  const buttons = new Map<ToolId, HTMLButtonElement>();
  for (const g of TOOL_GROUPS) {
    const head = document.createElement("div");
    head.className = "grp";
    head.textContent = `// ${g.label.toUpperCase()}`;
    const grid = document.createElement("div");
    grid.className = "tiles";
    for (const t of CATALOG.filter((x) => x.group === g.id && !(dansProgramme() && HORS_PROGRAMME.includes(x.id)))) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tile-t";
      b.dataset.tool = t.id;
      // Désactivée jusqu'à la lecture du choix enregistré : un clic trop tôt
      // écrirait un choix partiel et sauterait le choix de départ.
      b.disabled = true;
      b.innerHTML = `<span class="st"></span><span class="ic" aria-hidden="true"></span><b></b><small></small>`;
      b.querySelector(".ic")!.textContent = t.icon;
      b.querySelector("b")!.textContent = t.label;
      b.querySelector("small")!.textContent = t.line;
      b.addEventListener("click", () => {
        if (b.disabled) return;
        const on = !b.classList.contains("on");
        paint(b, on ? "on" : "off"); // effet immédiat ; Firebase confirme ensuite
        void setTool(me, t.id, on);
      });
      grid.appendChild(b);
      buttons.set(t.id, b);
    }
    box.append(head, grid);
  }
  watchMyTools(member, (tools) => {
    for (const [id, b] of buttons) paint(b, tools.state(id));
  });
}

function paint(b: HTMLButtonElement, state: ToolState) {
  b.classList.toggle("on", state === "on");
  b.classList.toggle("lock", state === "locked");
  b.disabled = state === "locked";
  b.setAttribute("aria-pressed", String(state === "on"));
  b.title = state === "locked" ? "Fermé par Kashiro" : "";
  b.querySelector(".st")!.textContent = STATE_TEXT[state];
}

// ---------- État ----------

let actor: Actor | undefined;
let overlay: { muted?: boolean; room?: string } = {};
let rooms: Record<string, { name: string }> = {};

function pill(kind: "ok" | "warn" | "", html: string) {
  const el = document.createElement("span");
  el.className = `pill ${kind}`;
  el.innerHTML = `<span class="dot"></span><span>${html}</span>`;
  return el;
}

function renderStatus() {
  const row = $("status");
  row.replaceChildren();
  if (!me) {
    row.appendChild(pill("warn", "Ton adresse n'est liée à aucun membre : demande une invitation à Kashiro."));
    return;
  }
  $("hello").textContent = `Salut ${actor?.name ?? me}`;
  row.appendChild(actor?.status === "online" ? pill("ok", "Overlay OBS <b>ouvert</b>") : pill("", "Overlay OBS <b>fermé</b>"));
  if (overlay.muted) row.appendChild(pill("warn", "🛑 Overlay Re:log <b>coupé</b> — réactive-le depuis le tableau de bord"));
  const room = overlay.room && rooms[overlay.room];
  row.appendChild(room ? pill("ok", `Dans le salon <b></b>`) : pill("", "Dans aucun salon"));
  if (room) row.lastElementChild!.querySelector("b")!.textContent = room.name;
}

if (me) {
  watchActors((actors) => {
    actor = actors[me];
    renderStatus();
  });
  onValue(ref(db, `relog/overlay/${me}`), (snap) => {
    overlay = snap.val() ?? {};
    renderStatus();
  });
  watchRooms((data) => {
    rooms = data;
    renderStatus();
  });
}
renderStatus();
