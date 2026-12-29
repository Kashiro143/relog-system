import Sortable from "sortablejs";
import { bouton, el } from "../app/dom";
import { clearSlot, getRemainingTime, healAll, setOrder, updateLayout, updateSlotFields, watchLayout, watchTeam, type Layout, type Order, type Slot, type Team } from "../modules/pokemmo/data";
import { ensurePokedexLoaded, searchPokemonByName, staticSpriteUrl } from "../modules/pokemmo/pokedex";
import { changerEtat } from "./activites";
import type { Bloc } from "./ecran";

// L'équipe PokeMMO d'une personne. État et soin toujours en vue ;
// « Modifier l'équipe » ouvre le choix des Pokémon, l'ordre et l'affichage.

const ETATS = ["En forme", "Blessé 15 min", "Blessé 30 min", "Mort"];
const PLACES = [1, 2, 3, 4, 5, 6];
/** Reste ouvert quand on change de personne. */
let ouvert = false;

function listePokemon(): string {
  const id = "pokemon-noms";
  if (!document.getElementById(id)) {
    const l = el("datalist");
    l.id = id;
    document.body.append(l);
    // Sans la liste (hors ligne), on peut toujours écrire le nom.
    ensurePokedexLoaded()
      .then((dex) => l.append(...Object.keys(dex).map((n) => Object.assign(el("option"), { value: n[0].toUpperCase() + n.slice(1) }))))
      .catch(() => {});
  }
  return id;
}

export function blocEquipe(id: string, dire: (texte: string, ton?: "err") => void): Bloc & { affichage: HTMLElement } {
  let team: Team = {};
  let order: Order = {};
  const essayer = (p: Promise<unknown>) => p.catch(() => dire("Changement refusé : cette équipe n'est pas à toi.", "err"));
  const trier = () => [...PLACES].sort((a, b) => (order[a] ?? a) - (order[b] ?? b));

  const cartes = new Map(PLACES.map((n) => [n, carte(n)]));
  const grille = el("div", "equipe", "", ...[...cartes.values()].map((c) => c.el));
  const classer = () => {
    const o: Order = {};
    [...grille.children].forEach((e, i) => (o[Number((e as HTMLElement).dataset.place)] = i));
    order = o;
    return essayer(setOrder(id, o));
  };
  const tri = Sortable.create(grille, { animation: 150, handle: ".poignee", onEnd: classer });

  function carte(n: number) {
    const img = el("img");
    img.alt = "";
    const nom = el("b");
    const reste = el("span", "reste");
    const etat = el("select");
    ETATS.forEach((t, i) => etat.append(Object.assign(el("option", "", t), { value: String(i) })));
    etat.addEventListener("change", () => essayer(updateSlotFields(id, n, changerEtat(Number(etat.value) as Slot["status"], Date.now()))));

    const champ = (libelle: string, aide: string) => {
      const i = el("input");
      i.placeholder = aide;
      i.maxLength = 40;
      i.setAttribute("aria-label", `${libelle}, place ${n}`);
      i.addEventListener("keydown", (e) => e.key === "Enter" && i.blur());
      return i;
    };
    const espece = champ("Pokémon", "Pokémon");
    espece.setAttribute("list", listePokemon());
    const surnom = champ("Surnom", "Surnom");
    const erreur = el("p", "erreur");
    erreur.setAttribute("role", "alert");
    espece.addEventListener("change", async () => {
      const voulu = espece.value.trim();
      erreur.textContent = "";
      if (!voulu) return void essayer(clearSlot(id, n));
      espece.disabled = true;
      try {
        const { id: pokemonId } = await searchPokemonByName(voulu);
        await essayer(updateSlotFields(id, n, { pokemonId, pokemonName: voulu, status: 0, history: 0, timestamp: null }));
      } catch {
        erreur.textContent = `« ${voulu} » introuvable. Vérifie le nom, ou ta connexion.`;
      } finally {
        espece.disabled = false;
      }
    });
    surnom.addEventListener("change", () => essayer(updateSlotFields(id, n, { nickname: surnom.value.trim() })));

    const poignee = el("button", "poignee", "⋮⋮");
    poignee.type = "button";
    poignee.title = "Glisse pour changer l'ordre";
    poignee.addEventListener("keydown", (e) => {
      const sens = ["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : ["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : 0;
      const voisin = sens < 0 ? box.previousElementSibling : sens > 0 ? box.nextElementSibling : null;
      if (!sens) return;
      e.preventDefault();
      if (!voisin) return;
      if (sens < 0) voisin.before(box);
      else voisin.after(box);
      poignee.focus();
      void classer();
    });
    const champs = el("div", "champs", "", espece, surnom, erreur);
    const box = el("div", "pk", "", img, el("div", "qui", "", nom, reste), champs, etat, poignee);
    box.dataset.place = String(n);
    return {
      el: box,
      maj(slot: Slot | undefined) {
        const s = slot?.status ?? 0;
        const vide = !slot?.pokemonId && !slot?.nickname;
        const titre = slot?.nickname || slot?.pokemonName || "Place libre";
        box.className = `pk s${s}${vide ? " vide" : ""}`;
        const src = staticSpriteUrl(Number(slot?.pokemonId) || 0);
        if (img.src !== src) img.src = src;
        nom.textContent = nom.title = titre;
        etat.value = String(s);
        etat.disabled = vide;
        etat.setAttribute("aria-label", `État de ${titre}`);
        poignee.setAttribute("aria-label", `Déplacer ${titre} : flèches du clavier`);
        // Ne pas effacer ce qui est en train d'être écrit.
        if (document.activeElement !== espece) espece.value = slot?.pokemonName ?? "";
        if (document.activeElement !== surnom) surnom.value = slot?.nickname ?? "";
        surnom.disabled = !slot?.pokemonId;
        reste.textContent = getRemainingTime(slot);
      },
      temps: (slot: Slot | undefined) => (reste.textContent = getRemainingTime(slot)),
    };
  }

  // ---------- Affichage à l'écran ----------
  const reglage = (cle: keyof Layout, libelle: string, props: Record<string, string>, unite: (v: string) => string) => {
    const i = el("input");
    for (const [k, v] of Object.entries(props)) i.setAttribute(k, v);
    const o = el("output");
    i.addEventListener("input", () => {
      o.textContent = unite(i.value);
      void essayer(updateLayout(id, { [cle]: i.type === "color" ? i.value : Number(i.value) }));
    });
    const l = el("label", "reglage", "", el("span", "", libelle), i, o);
    return { l, poser: (v: string | number) => document.activeElement !== i && ((i.value = String(v)), (o.textContent = unite(i.value))) };
  };
  const regles = {
    x: reglage("x", "De gauche à droite", { type: "range", min: "0", max: "1920" }, (v) => `${v} px`),
    y: reglage("y", "De haut en bas", { type: "range", min: "0", max: "1080" }, (v) => `${v} px`),
    s: reglage("s", "Taille", { type: "range", min: "0.5", max: "2", step: "0.1" }, (v) => `× ${Number(v).toFixed(1).replace(".", ",")}`),
    colorNeon: reglage("colorNeon", "Couleur du trait", { type: "color" }, () => ""),
    colorText: reglage("colorText", "Couleur du texte", { type: "color" }, () => ""),
  };
  const affichage = el("div", "affichage", "", ...Object.values(regles).map((r) => r.l));

  const modifier = el("button", "", "");
  modifier.type = "button";
  const box = el("div", "bloc-equipe", "", grille, el("div", "rang", "", modifier, bouton("Soigner toute l'équipe", "", () => essayer(healAll(id, team)))));
  const peindre = () => {
    box.classList.toggle("modifie", ouvert);
    affichage.hidden = !ouvert;
    modifier.textContent = ouvert ? "Terminer" : "Modifier l'équipe";
    modifier.setAttribute("aria-expanded", String(ouvert));
  };
  modifier.addEventListener("click", () => ((ouvert = !ouvert), peindre()));
  peindre();

  const stops = [
    watchTeam(id, (t, o) => {
      team = t;
      order = o;
      const voulu = trier();
      const actuel = [...grille.children].map((e) => Number((e as HTMLElement).dataset.place));
      if (voulu.join() !== actuel.join()) grille.append(...voulu.map((n) => cartes.get(n)!.el));
      for (const n of PLACES) cartes.get(n)!.maj(t[n]);
    }),
    watchLayout(id, (l) => {
      for (const k of Object.keys(regles) as (keyof Layout)[]) regles[k].poser(l[k]);
    }),
  ];
  const horloge = setInterval(() => PLACES.forEach((n) => cartes.get(n)!.temps(team[n])), 1000);
  return {
    el: box,
    /** Place, taille et couleurs : à poser sous l'aperçu, pour voir l'effet. */
    affichage,
    maj() {},
    stop() {
      clearInterval(horloge);
      stops.forEach((s) => s());
      tri.destroy();
    },
  };
}
