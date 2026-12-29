// Un message du chat → texte, emotes et liens. Logique pure (decoupe.test.ts).

import { emoteUrl, type ChatMessage } from "../twitch/chat.ts";

export type Morceau = { t: "texte"; v: string } | { t: "emote"; nom: string; url: string } | { t: "lien"; v: string; url: string };

function lien(mot: string): { v: string; url: string } | null {
  const v = mot.match(/^https?:\/\/\S+?(?=[),.;:!?]*$)/i)?.[0];
  return v && URL.canParse(v) ? { v, url: new URL(v).href } : null;
}

/** `tierces` : emotes 7TV, BTTV et FFZ, par nom exact. */
export function decouper(texte: string, twitch: ChatMessage["emotes"], tierces: ReadonlyMap<string, string>): Morceau[] {
  const out: Morceau[] = [];
  const ecrire = (v: string) => {
    const d = out.at(-1);
    if (!v) return;
    if (d?.t === "texte") d.v += v;
    else out.push({ t: "texte", v });
  };
  const mots = (v: string) => {
    for (const mot of v.split(/(\s+)/)) {
      const url = tierces.get(mot);
      const l = url ? null : lien(mot);
      if (url) out.push({ t: "emote", nom: mot, url });
      else if (l) {
        out.push({ t: "lien", ...l });
        ecrire(mot.slice(l.v.length));
      } else ecrire(mot);
    }
  };
  // Twitch compte en caractères : un emoji vaut 1, alors que JavaScript le compte 2.
  const c = Array.from(texte);
  let i = 0;
  for (const e of twitch ?? []) {
    if (e.start < i || e.end < e.start || e.end >= c.length) continue;
    mots(c.slice(i, e.start).join(""));
    out.push({ t: "emote", nom: c.slice(e.start, e.end + 1).join(""), url: emoteUrl(e.id) });
    i = e.end + 1;
  }
  mots(c.slice(i).join(""));
  return out;
}
