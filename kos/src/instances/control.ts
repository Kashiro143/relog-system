import { PROJECTILES } from "./model";
import type { GifResult } from "./data";
import type { ClipItem } from "./clips";

// Télécommande d'une instance : ce que le viewer touche (viser, choisir,
// envoyer). Elle ne connaît ni Firebase ni la page qui l'héberge : la page
// viewer lui donne une InstanceApi, une extension Twitch pourrait le faire aussi.

export type InstState = "code" | "queue" | "open" | "paused" | "banned";

export interface InstView {
  state: InstState;
  code: string;
  queuePos: number;
  /** Heure de fin, déjà ramenée à l'horloge du téléphone. */
  until: number;
  gifsLeft: number;
  clipsLeft: number;
  searchesLeft: number;
  /** null = pas encore de recherche ; [] = aucun résultat. */
  results: GifResult[] | null;
  clips: ClipItem[];
  aim: boolean;
  gap: number;
  /** Bloc avatar sur l'écran 1920 x 1080, pour la mini image. */
  avatar: { x: number; y: number; w: number; h: number };
}

export interface InstanceApi {
  watch(cb: (v: InstView) => void): () => void;
  throwAt(item: string, x?: number, y?: number): Promise<void>;
  search(q: string): Promise<void>;
  pickGif(index: number): Promise<void>;
  pickClip(id: string): Promise<void>;
  leave(): Promise<void>;
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function mountControl(root: HTMLElement, api: InstanceApi): () => void {
  let v: InstView | null = null;
  let shape = "";
  let proj = PROJECTILES[0].id;
  let aimAt: { x: number; y: number } | null = null;
  let coolUntil = 0;
  let searching = false;
  let note = "";

  const card = document.createElement("section");
  card.className = "inst-card";
  root.appendChild(card);

  const say = (t: string) => {
    note = t;
    const el = card.querySelector<HTMLElement>("[data-note]");
    if (el) el.textContent = t;
  };
  const fail = (e: unknown) => say((e as { code?: string }).code === "PERMISSION_DENIED" || /permission/i.test(String(e)) ? "Refusé : ton instance est finie ou en pause." : "Envoi impossible, réessaie.");

  function draw() {
    if (!v) return;
    // On ne redessine tout que si la forme change (sinon le champ de recherche perdrait le focus).
    const key = [v.state, v.code, v.queuePos, v.gifsLeft, v.clipsLeft, v.searchesLeft, JSON.stringify(v.results), v.clips.map((c) => c.id).join(), v.aim, JSON.stringify(v.avatar)].join("|");
    if (key !== shape) {
      shape = key;
      card.innerHTML = body(v);
    }
    tick();
  }

  function body(v: InstView): string {
    if (v.state === "banned") return `<h2>Accès coupé</h2><p>Le streamer a fermé l'accès aux instances pour toi.</p>`;
    if (v.state === "paused") return `<h2>Instances en pause</h2><p class="inst-small">Le streamer n'a pas ouvert les instances pour l'instant. N'achète rien maintenant : ça ne s'ouvrirait pas.</p>`;
    if (v.state === "code")
      return `<h2>Ton code</h2>
        <ol class="inst-steps"><li>Achète la récompense <b>« Instance »</b> sur Twitch.</li><li>Dans le texte, écris ce code :</li></ol>
        <div class="inst-code">${esc(v.code)}</div>
        <p class="inst-small">Code valable 15 minutes, sur ce téléphone seulement. Garde cette page ouverte.</p>
        <p class="inst-wait">En attente du paiement…</p>`;
    if (v.state === "queue")
      return `<h2>File d'attente</h2><p>Paiement reçu ! Les instances sont pleines.</p><p class="inst-timer">${v.queuePos}<sup>${v.queuePos === 1 ? "er" : "e"}</sup></p><p class="inst-small">Ton chrono démarre quand ton tour arrive. Garde cette page ouverte.</p>`;
    const a = v.avatar;
    const aimBox = v.aim
      ? `<div class="inst-aim" data-aim><div class="av" style="left:${(a.x / 19.2).toFixed(1)}%;top:${(a.y / 10.8).toFixed(1)}%;width:${(a.w / 19.2).toFixed(1)}%;height:${(a.h / 10.8).toFixed(1)}%">avatar</div><span class="mark" data-mark hidden>🎯</span></div>
         <p class="inst-small">Touche l'écran pour viser. Sans viser, ça part sur l'avatar.</p>`
      : "";
    const gifs =
      v.gifsLeft <= 0
        ? `<p class="inst-small">GIF envoyé ✔</p>`
        : `<div class="inst-row"><input data-q maxlength="40" placeholder="Chercher un GIF" enterkeyhint="search" /><button class="btn btn-sm" data-search ${v.searchesLeft <= 0 ? "disabled" : ""}>Chercher</button></div>
           <p class="inst-small">${v.searchesLeft} recherche${v.searchesLeft > 1 ? "s" : ""} restante${v.searchesLeft > 1 ? "s" : ""}.</p>
           ${v.results === null ? "" : v.results.length ? `<div class="inst-grid">${v.results.map((r, i) => `<button data-gif="${i}" title="${esc(r.title)}">${r.preview ? `<img src="${esc(r.preview)}" alt="${esc(r.title)}" loading="lazy" />` : esc(r.title || "GIF")}</button>`).join("")}</div>` : `<p class="inst-small">Aucun GIF trouvé (ou recherche indisponible).</p>`}`;
    const clips =
      v.clipsLeft <= 0
        ? `<p class="inst-small">Clip envoyé ✔</p>`
        : v.clips.length
          ? `<div class="inst-clips">${v.clips.map((c) => `<button class="btn" data-clip="${esc(c.id)}">🎬 ${esc(c.name)} <small>${c.dur.toFixed(0)} s</small></button>`).join("")}</div>`
          : `<p class="inst-small">Aucun clip disponible.</p>`;
    return `<div class="inst-head"><h2>Ton instance</h2><span class="inst-timer" data-timer></span></div>
      ${aimBox}
      <div class="inst-proj">${PROJECTILES.map((p) => `<button class="btn ${p.id === proj ? "sel" : ""}" data-proj="${p.id}" aria-label="${p.label}">${p.emoji}</button>`).join("")}</div>
      <button class="btn btn-primary inst-fire" data-fire>Lancer</button>
      <h2>GIF · ${v.gifsLeft} restant</h2>${gifs}
      <h2>Clip · ${v.clipsLeft} restant</h2>${clips}
      <p class="inst-small" data-note>${esc(note)}</p>
      <button class="inst-leave" data-leave>Me retirer</button>`;
  }

  function tick() {
    if (!v || v.state !== "open") return;
    const t = card.querySelector<HTMLElement>("[data-timer]");
    if (t) t.textContent = `⏱ ${clock(v.until - Date.now())}`;
    const fire = card.querySelector<HTMLButtonElement>("[data-fire]");
    if (fire) {
      const wait = coolUntil - Date.now();
      fire.disabled = wait > 0;
      fire.textContent = wait > 0 ? `Recharge… ${Math.ceil(wait / 1000)}` : "Lancer";
    }
    const m = card.querySelector<HTMLElement>("[data-mark]");
    if (m) {
      m.hidden = !aimAt;
      if (aimAt) Object.assign(m.style, { left: `${aimAt.x * 100}%`, top: `${aimAt.y * 100}%` });
    }
  }
  const timer = setInterval(tick, 250);

  card.addEventListener("click", (e) => {
    const el = e.target as HTMLElement;
    const aim = el.closest<HTMLElement>("[data-aim]");
    if (aim) {
      const r = aim.getBoundingClientRect();
      aimAt = { x: (((e as MouseEvent).clientX - r.left) / r.width), y: (((e as MouseEvent).clientY - r.top) / r.height) };
      return tick();
    }
    const b = el.closest<HTMLButtonElement>("button");
    if (!b || b.disabled) return;
    if (b.dataset.proj) {
      proj = b.dataset.proj;
      card.querySelectorAll("[data-proj]").forEach((x) => x.classList.toggle("sel", x === b));
    } else if (b.dataset.fire !== undefined) {
      coolUntil = Date.now() + (v?.gap ?? 2) * 1000 + 150;
      tick();
      api.throwAt(proj, aimAt?.x, aimAt?.y).then(() => say(""), (err) => ((coolUntil = 0), fail(err)));
      aimAt = null;
    } else if (b.dataset.search !== undefined) {
      const q = card.querySelector<HTMLInputElement>("[data-q]")?.value.trim() ?? "";
      if (!q || searching) return;
      searching = true;
      say("Recherche…");
      api.search(q).then(() => say(""), fail).finally(() => (searching = false));
    } else if (b.dataset.gif) {
      api.pickGif(Number(b.dataset.gif)).then(() => say("GIF envoyé sur le live !"), fail);
    } else if (b.dataset.clip) {
      api.pickClip(b.dataset.clip).then(() => say("Clip envoyé ! Il passe dès que l'écran est libre."), fail);
    } else if (b.dataset.leave !== undefined) {
      api.leave().catch(fail);
    }
  });
  card.addEventListener("keydown", (e) => {
    if ((e as KeyboardEvent).key === "Enter" && (e.target as HTMLElement).matches("[data-q]")) card.querySelector<HTMLButtonElement>("[data-search]")?.click();
  });

  const off = api.watch((nv) => {
    v = nv;
    draw();
  });
  return () => {
    off();
    clearInterval(timer);
    card.remove();
  };
}
