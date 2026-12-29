import "../theme.css";
import { bouton, el } from "../app/dom";
import { blockPage, requireMember } from "../auth";
import { REACTIONS, saveReactionSettings, testReaction, watchReactionSettings, type ReactionSettings } from "../reactions/reactions";

// Réactions du chat, dans le programme. Sur le site, les mêmes réglages sont dans le tableau de bord.

const membre = await requireMember();
if (!membre.actorId) {
  blockPage("Compte non relié", "Ton adresse n'est liée à aucun membre Re:log.");
  throw new Error("no actor");
}
const moi: string = membre.actorId;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const dire = (texte: string, ton = "") => (($("dit").textContent = texte), ($("dit").className = `feedback ${ton}`.trim()));

const OPTIONS: { cle: keyof Omit<ReactionSettings, "test">; nom: string; aide: string }[] = [
  { cle: "on", nom: "Réactions activées", aide: "Le chat peut lancer des emojis sur ton stream." },
  { cle: "notify", nom: "Phrase à l'écran", aide: "Par exemple : « Pseudo éclate de rire. »" },
  { cle: "names", nom: "Afficher les pseudos", aide: "Sinon : « Un inconnu »." },
  { cle: "emotes", nom: "Emotes du chat", aide: "Un message fait seulement d'emotes ou d'emojis les fait monter." },
  { cle: "phone", nom: "Réactions du téléphone", aide: "Celles de la Console agent, toujours anonymes." },
];
const cases = new Map(OPTIONS.map((o) => {
  const c = el("input");
  c.type = "checkbox";
  c.addEventListener("change", () => saveReactionSettings(moi, { [o.cle]: c.checked }).catch(() => dire("Réglage refusé. Vérifie ta connexion.", "err")));
  $("options").append(el("label", "rg-ligne", "", el("div", "rg-texte", "", el("p", "rg-nom", o.nom), el("p", "rg-aide", o.aide)), c));
  return [o.cle, c] as const;
}));
watchReactionSettings(moi, (s) => {
  for (const [cle, c] of cases) {
    c.checked = !!s[cle];
    c.disabled = cle !== "on" && !s.on;
  }
});

for (const r of REACTIONS) {
  const b = bouton(r.emoji, "", () => testReaction(moi, r.id).then(() => dire(`${r.label} envoyé sur ton stream.`, "ok"), () => dire("Essai refusé. Vérifie ta connexion.", "err")));
  b.append(el("span", "", r.label));
  $("essais").append(b);
  $("commandes").append(el("div", "rg-ligne", "", el("div", "rg-texte", "", el("p", "rg-nom", `${r.emoji} ${r.label}`)), el("code", "", r.commands.join("  "))));
}
