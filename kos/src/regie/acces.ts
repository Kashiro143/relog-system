import { TOOLS, groupAllows, memberOverride, setGroupAccess, setMemberAccess, type AccessKind, type AccessMap } from "../access";
import { el } from "../app/dom";
import type { Actor, ModuleDefinition } from "../types";
import type { Bloc } from "./ecran";

/** Accès aux activités et aux outils, une personne à la fois (propriétaire). */
export function blocAcces(lire: () => { acces: AccessMap; modes: Record<string, ModuleDefinition>; autres: Actor[] }, dire: (t: string, ton?: "err") => void): Bloc {
  const qui = el("select");
  qui.setAttribute("aria-label", "Personne");
  const liste = el("div", "rg-liste");
  let peint = "";
  function peindre() {
    const { acces, modes, autres } = lire();
    const cle = JSON.stringify([acces, Object.keys(modes), autres.map((a) => [a.id, a.name]), qui.value]);
    if (cle === peint) return;
    const avant = qui.value;
    qui.replaceChildren(...[{ id: "", name: "Tout le groupe" }, ...autres].map((a) => Object.assign(el("option", "", a.name), { value: a.id })));
    qui.value = autres.some((a) => a.id === avant) ? avant : "";
    const id = qui.value;
    peint = JSON.stringify([acces, Object.keys(modes), autres.map((a) => [a.id, a.name]), id]);
    const lignes: [AccessKind, string, string][] = [
      ...Object.values(modes).map((m): [AccessKind, string, string] => ["modules", m.id, m.label || m.id]),
      ...TOOLS.map((t): [AccessKind, string, string] => ["tools", t.id, t.label]),
    ];
    const garde = (document.activeElement as HTMLElement | null)?.dataset.acces;
    liste.replaceChildren(
      ...lignes.map(([kind, outil, nom]) => {
        const groupe = groupAllows(acces, kind, outil);
        const s = el("select");
        s.dataset.acces = `${kind}:${outil}`;
        s.setAttribute("aria-label", `Accès à ${nom}`);
        if (id) s.append(Object.assign(el("option", "", `Comme le groupe (${groupe ? "ouvert" : "fermé"})`), { value: "" }));
        s.append(Object.assign(el("option", "", "Ouvert"), { value: "oui" }), Object.assign(el("option", "", "Fermé"), { value: "non" }));
        const v = id ? memberOverride(acces, id, kind, outil) : groupe;
        s.value = v === undefined ? "" : v ? "oui" : "non";
        s.addEventListener("change", () => {
          const veut = s.value === "" ? undefined : s.value === "oui";
          (id ? setMemberAccess(id, kind, outil, veut) : setGroupAccess(kind, outil, !!veut)).catch(() => dire("Changement refusé.", "err"));
        });
        return el("div", "rg-ligne", "", el("div", "rg-texte", "", el("p", "rg-nom", nom)), s);
      }),
    );
    if (garde) liste.querySelector<HTMLElement>(`[data-acces="${garde}"]`)?.focus();
  }
  qui.addEventListener("change", peindre);
  peindre();
  return { el: el("div", "rg-part acces", "", el("h2", "", "Accès de chacun"), el("p", "rg-aide", "Un outil fermé disparaît du K-OS de la personne."), el("div", "rang", "", qui), liste), maj: peindre, stop() {} };
}
