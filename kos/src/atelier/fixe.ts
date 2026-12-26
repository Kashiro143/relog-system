import { petitFixe } from "../barre/fx/petitFixe";
import { pubFixe } from "../barre/fx/pubFixe";
import { adOf, petitOf, type Contenu } from "./model";

/** Une création en image fixe, vue de près, signée de `by`. */
export function creationFixe(root: HTMLElement, c: Contenu, by: string): void {
  const petit = petitOf({ ...c, by });
  if (petit) petitFixe(root, petit);
  else pubFixe(root, adOf({ ...c, by })!, true);
}
