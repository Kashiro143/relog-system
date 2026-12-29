import { siteUrl } from "../app/siteUrl";

// Carte « Salle de contrôle » du Tableau de bord : le lien public à partager.
const url = siteUrl("controle.html");
const input = document.getElementById("ctl-url") as HTMLInputElement | null;
const btn = document.getElementById("ctl-copy");
const open = document.getElementById("ctl-open") as HTMLAnchorElement | null;
if (input && btn) {
  input.value = url;
  input.addEventListener("focus", () => input.select());
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      input.select();
      document.execCommand("copy");
    }
    btn.textContent = "Copié ✓";
    setTimeout(() => (btn.textContent = "Copier"), 1200);
  });
}
if (open) open.href = url;
