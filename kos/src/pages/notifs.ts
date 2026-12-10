import "../theme.css";
import { esc, listenBarreSources } from "../barre/barreDisplay";
import { NOTIF_LABELS, testNotif, type Notif } from "../barre/model";

// Fenêtre de notifications personnelle : notifs.html?u={membre}. Lecture seule,
// sans compte ; s'ouvre en petite fenêtre ou en dock OBS. Garde les 50 dernières
// notifications reçues depuis l'ouverture. ?demo=1 : window.kosNotifs.push(n).

const MAX = 50;
const q = new URLSearchParams(location.search);
const actorId = q.get("u") ?? "";
const list = document.getElementById("list")!;
const status = document.getElementById("status")!;
const dot = document.getElementById("dot")!;
let count = 0;

function push(n: Notif) {
  if (!count) list.innerHTML = "";
  count++;
  const li = document.createElement("li");
  li.style.setProperty("--nc", n.color);
  const at = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  li.innerHTML = `<i></i><div><b>${esc(NOTIF_LABELS[n.kind])}</b><span><strong>${esc(n.who)}</strong> ${esc(n.text)}</span></div><time>${at}</time>`;
  list.prepend(li);
  while (list.children.length > MAX) list.lastElementChild!.remove();
}

const setStatus = (on: boolean, text: string) => {
  dot.classList.toggle("on", on);
  status.textContent = text;
};

if (q.get("demo") === "1" || !actorId) {
  setStatus(false, actorId ? "démo" : "lien incomplet (?u=)");
  (window as unknown as { kosNotifs: { push: typeof push; test: (k: string) => void } }).kosNotifs = { push, test: (k) => push(testNotif(k)) };
} else {
  listenBarreSources(actorId, {
    onNotif: push,
    onStatus: (s) => setStatus(s === "connected", s === "connected" ? "chat connecté" : s === "nochannel" ? "aucune chaîne Twitch" : s === "closed" ? "chat coupé" : "connexion…"),
  });
}
