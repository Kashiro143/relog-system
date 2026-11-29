import "../theme.css";
import { watchActors } from "../registry";
import type { Actor } from "../types";
import { pinnedOf, tagsOf, trending, watchPosts, type KnetPost, type PostMap } from "../knet/knet";
import { esc, hexRgb, richText } from "../knet/knetDisplay";

// Page publique du K-NET, sans compte : le fil du collectif, les spoilers
// lisibles au clic, des filtres par chaîne (souche) et par #tag.

const $ = (id: string) => document.getElementById(id)!;
let actors: Record<string, Actor> = {};
let posts: PostMap = {};
let souche = new URLSearchParams(location.search).get("u") ?? "";
let tag = "";
const revealed = new Set<string>();

function card(id: string, p: KnetPost, pinned: boolean) {
  const a = actors[p.ch];
  const c = a?.color ?? "#00d4ff";
  const who =
    p.kind === "transmission"
      ? `<span class="lab">TRANSMISSION</span><span class="u">${esc(a?.name ?? p.user)}</span>`
      : `<span class="u">${esc(p.user)}</span><span class="souche">${esc(a?.name ?? p.ch)}</span>`;
  const when = new Date(p.at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const spoil = p.spoiler && !revealed.has(id);
  const cls = ["post", p.kind === "transmission" ? "tx" : "", spoil ? "spoil" : "", pinned ? "pin" : ""].filter(Boolean).join(" ");
  return `<article class="${cls}" data-id="${id}" style="--c:${c};--crgb:${hexRgb(c)};--uc:${p.color ?? "#fff"}">
    <div class="meta">${pinned ? "📌" : ""}${who}${p.up ? `<span class="up">▲ ${p.up}</span>` : ""}<span>${when}</span><span class="n">#${p.n}</span></div>
    <div class="txt">${richText(p.text)}</div>${spoil ? `<span class="reveal">SPOILER · clique pour lire</span>` : ""}</article>`;
}

function render() {
  const live = Object.entries(posts)
    .filter(([, p]) => p.state === "live")
    .sort((a, b) => b[1].at - a[1].at);
  const chans = [...new Set(live.map(([, p]) => p.ch))];
  $("souches").innerHTML =
    chans.length > 1
      ? [
          `<button class="chip${souche ? "" : " on"}" data-s="">Tout le réseau</button>`,
          ...chans.map((ch) => `<button class="chip${souche === ch ? " on" : ""}" data-s="${esc(ch)}" style="--c:${actors[ch]?.color ?? "#00d4ff"}">${esc(actors[ch]?.name ?? ch)}</button>`),
        ].join("")
      : "";
  const tags = trending(live.slice(0, 60).map(([, p]) => p), 6);
  $("tags").innerHTML = tags.map((t) => `<button class="chip tag${tag === t.tag ? " on" : ""}" data-t="${esc(t.tag)}">${esc(t.tag)} · ${t.count}</button>`).join("");
  const shown = live.filter(([, p]) => (!souche || p.ch === souche) && (!tag || tagsOf(p.text).includes(tag)));
  const pinned = !tag ? pinnedOf(shown) : undefined;
  const rest = shown.filter(([id]) => id !== pinned?.[0]);
  $("feed").innerHTML = shown.length
    ? (pinned ? card(pinned[0], pinned[1], true) : "") + rest.map(([id, p]) => card(id, p, false)).join("")
    : `<p class="empty">Aucun message pour l'instant.</p>`;
}

document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const s = t.closest<HTMLElement>("[data-s]");
  if (s) {
    souche = s.dataset.s!;
    return render();
  }
  const tg = t.closest<HTMLElement>("[data-t]");
  if (tg) {
    tag = tag === tg.dataset.t ? "" : tg.dataset.t!;
    return render();
  }
  const sp = t.closest<HTMLElement>(".spoil");
  if (sp) {
    revealed.add(sp.dataset.id!);
    render();
  }
});

watchActors((a) => {
  actors = a;
  render();
});
watchPosts((p) => {
  posts = p;
  render();
}, 150);
