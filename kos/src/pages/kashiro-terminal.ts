import "../theme.css";
import { renderTerminalPanel } from "../modules/terminal/terminalPanel";
import { siteUrl } from "../app/siteUrl";
import { requireMember, blockPage } from "../auth";
import { watchActors } from "../registry";

// Terminal de chaque membre : messages du virus sur SON overlay. Les signaux
// vers les autres membres partent du Tableau de bord (panneau « Signaux »).
const member = await requireMember();
if (!member.actorId) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}
const actorId = member.actorId;

const overlayInput = document.getElementById("link-overlay") as HTMLInputElement;
// Les messages s'affichent déjà dans la source Re:log ; cette source seule sert aux scènes sans Re:log.
overlayInput.value = `${siteUrl("modules/terminal/overlay.html")}?u=${encodeURIComponent(actorId)}`;
overlayInput.addEventListener("focus", () => overlayInput.select());

const copyBtn = document.getElementById("copy-overlay") as HTMLButtonElement;
copyBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(overlayInput.value);
  } catch {
    overlayInput.select();
    document.execCommand("copy");
  }
  copyBtn.textContent = "Copié ✓";
  setTimeout(() => (copyBtn.textContent = "Copier"), 1200);
});

let mounted = false;
watchActors((actors) => {
  if (mounted) return;
  mounted = true;
  renderTerminalPanel(document.getElementById("terminal-panel")!, { actorId, from: actors[actorId]?.name ?? actorId, editable: member.isOwner });
});
