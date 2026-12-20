import { AVATARS } from "./model";
import type { MediaMeta } from "./media";

// Création d'un élément : un nom, une image. Sert à la carte « Éléments » et aux phrases.

export interface NewElementContext {
  media(): MediaMeta[];
  upload(f: File): Promise<MediaMeta>;
  /** Enregistre l'élément, le met à l'écran et renvoie son identifiant. */
  create(name: string, look: { avatar: string } | { media: MediaMeta }): Promise<string>;
}

/** done(null) = annulé. */
export function mountNewElement(box: HTMLElement, ctx: NewElementContext, done: (id: string | null) => void) {
  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "") => Object.assign(document.createElement(tag), text ? { textContent: text } : {});
  let uploaded: MediaMeta | null = null;
  let busy = false;

  const name = h("input");
  name.maxLength = 60;
  name.placeholder = "Nom (ex. Mon cookie)";
  name.setAttribute("aria-label", "Nom du nouvel élément");
  const look = h("select");
  look.setAttribute("aria-label", "Image du nouvel élément");
  const fill = (value: string) => {
    const group = (label: string, options: [string, string][]) => {
      const g = h("optgroup");
      g.label = label;
      g.append(...options.map(([v, t]) => new Option(t, v)));
      return g;
    };
    const media = [...ctx.media(), ...(uploaded && !ctx.media().some((m) => m.id === uploaded!.id) ? [uploaded] : [])];
    look.replaceChildren(
      ...(media.length ? [group("Tes images", media.map((m) => [`m:${m.id}`, m.name]))] : []),
      group("Cookies", Object.entries(AVATARS).map(([id, a]) => [`a:${id}`, a.label])),
    );
    if (value) look.value = value;
  };
  fill("");

  const file = h("input");
  Object.assign(file, { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp", hidden: true });
  const note = h("span");
  note.className = "feedback";
  note.setAttribute("aria-live", "polite");
  const say = (kind: string, text: string) => {
    note.className = `feedback ${kind}`.trim();
    note.textContent = text;
  };
  file.addEventListener("change", async () => {
    const f = file.files?.[0];
    file.value = "";
    if (!f) return;
    say("", "Envoi de l'image…");
    try {
      uploaded = await ctx.upload(f);
      fill(`m:${uploaded.id}`);
      if (!name.value.trim()) name.value = uploaded.name.replace(/\.\w+$/, "").slice(0, 60);
      say("ok", "Image importée ✓");
    } catch (e) {
      say("err", (e as Error).message);
    }
  });

  const button = (text: string, fn: () => void, cls = "btn-sm") => {
    const b = h("button", text);
    b.type = "button";
    b.className = cls;
    b.addEventListener("click", fn);
    return b;
  };
  const go = button("Créer", async () => {
    if (busy) return;
    const n = name.value.trim();
    if (!n) {
      say("err", "Donne un nom à l'élément.");
      return name.focus();
    }
    const [kind, id] = [look.value.slice(0, 1), look.value.slice(2)];
    const media = [...ctx.media(), ...(uploaded ? [uploaded] : [])].find((m) => m.id === id);
    busy = go.disabled = true;
    try {
      done(await ctx.create(n, kind === "m" && media ? { media } : { avatar: kind === "a" ? id : "cookie-sub" }));
    } catch (e) {
      say("err", (e as Error).message || "Transmission refusée : élément non créé.");
    } finally {
      busy = go.disabled = false;
    }
  }, "btn-sm primary");
  name.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    go.click();
  });

  const row = h("div");
  row.className = "btn-row";
  row.append(name, look, button("Importer une image…", () => file.click()), go, button("Annuler", () => done(null)), file);
  box.replaceChildren(row, note);
  setTimeout(() => name.focus(), 0);
}
