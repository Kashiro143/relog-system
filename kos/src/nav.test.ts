import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG } from "./tools.ts";
import { familyTarget, navFamilies, navPlace } from "./nav.ts";

const owner = navFamilies({ linked: true, isOwner: true });
const member = navFamilies({ linked: true, isOwner: false });
const pagesOf = (fs: typeof owner) => Object.fromEntries(fs.map((f) => [f.id, f.pages.map((p) => p.label)]));

test("propriétaire : 5 familles, 19 pages", () => {
  assert.deepEqual(pagesOf(owner), {
    live: ["Tableau de bord", "Directives", "K-NET", "Instances", "Console agent"],
    creer: ["Protocoles", "Récompenses"],
    ecran: ["Barre", "Bureau", "Terminal", "Starting soon", "Disposition"],
    groupe: ["GIF", "Salons", "Watch-party", "Salle de contrôle"],
    reglages: ["Installer OBS", "Mon compte", "Membres"],
  });
});

test("membre : ni Salle de contrôle ni Membres", () => {
  assert.deepEqual(pagesOf(member).groupe, ["GIF", "Salons", "Watch-party"]);
  assert.deepEqual(pagesOf(member).reglages, ["Installer OBS", "Mon compte"]);
});

test("compte non relié : pas d'outils de chaîne", () => {
  assert.deepEqual(pagesOf(navFamilies({ linked: false, isOwner: false })), {
    live: ["Tableau de bord"],
    groupe: ["GIF", "Salons", "Watch-party"],
    reglages: ["Mon compte"],
  });
});

test("chaque outil (sauf Réactions) a exactement une entrée", () => {
  const tools = owner.flatMap((f) => f.pages).flatMap((p) => (p.tool ? [p.tool] : []));
  assert.deepEqual([...tools].sort(), CATALOG.map((t) => t.id).filter((id) => id !== "reactions").sort());
});

test("une page retrouve sa famille, même une page secondaire", () => {
  assert.equal(navPlace(owner, "directives")?.family.id, "live");
  assert.equal(navPlace(owner, "defense")?.entry.page, "barre-dock");
  assert.equal(navPlace(owner, "index"), null);
  assert.equal(navPlace(owner, "cockpit"), null);
});

test("clic sur une famille : dernière page, sinon la première visible", () => {
  const ecran = owner.find((f) => f.id === "ecran")!;
  const all = () => true;
  assert.equal(familyTarget(ecran, all, "bureau")?.page, "bureau");
  assert.equal(familyTarget(ecran, all)?.page, "barre-dock");
  // Outil éteint depuis : on retombe sur la première page visible.
  assert.equal(familyTarget(ecran, (p) => p.page !== "bureau", "bureau")?.page, "barre-dock");
  // Starting soon n'a pas le menu : jamais d'office s'il y a autre chose.
  assert.equal(familyTarget(ecran, (p) => p.tool === "startingsoon" || !p.tool)?.page, "disposition");
  assert.equal(familyTarget(ecran, () => false), null);
});
