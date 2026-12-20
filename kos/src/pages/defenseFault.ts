import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { createFaultView, type FaultView } from "../barre/faultView";
import type { FaultState } from "../barre/shellWindows";

// Contenu d'une fenêtre de panne de la coque Tauri. Ni Firebase ni compte : la
// fenêtre principale envoie l'état (shell.ts) et reçoit les clics.

/** Fenêtre principale bloquée : mieux vaut disparaître que rester devant le jeu. */
const ORPHAN_MS = 70_000;

const me = getCurrentWebviewWindow();
const { label } = me;
let view: FaultView | null = null;
let orphan = 0;

const watchdog = () => {
  clearTimeout(orphan);
  orphan = window.setTimeout(() => void me.destroy(), ORPHAN_MS);
};

addEventListener("contextmenu", (e) => e.preventDefault());
await me.listen<FaultState>("fault:state", ({ payload: { f, left, busy, error } }) => {
  watchdog();
  if (!view) {
    view = createFaultView(f, {
      close: () => void emitTo("main", "fault:close", { label }),
      answer: (choice) => void emitTo("main", "fault:answer", { label, choice }),
    });
    document.body.replaceChildren(view.el);
  }
  view.update(f, left, busy, error);
});
watchdog();
await emitTo("main", "fault:ready", { label });
