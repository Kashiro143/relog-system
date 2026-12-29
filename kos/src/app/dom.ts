/** Petits éléments de page : le texte est toujours posé comme texte, jamais comme HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", texte = "", ...enfants: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (texte) e.textContent = texte;
  e.append(...enfants);
  return e;
}

export function bouton(texte: string, cls: string, clic: () => unknown): HTMLButtonElement {
  const b = el("button", cls, texte);
  b.type = "button";
  // Un double clic n'agit pas deux fois.
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await clic();
    } finally {
      b.disabled = false;
    }
  });
  return b;
}
