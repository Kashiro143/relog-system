import { BUGS } from "../barre/model";
import type { ApiReward } from "../twitch/rewardsModel";
import type { Backend } from "./backend";
import { PUB, type Links } from "./model";

// Démo (?demo=1, en développement) : une fausse chaîne, rien n'est envoyé à Twitch.

const make = (id: string, title: string, cost: number, o: Partial<ApiReward> = {}): ApiReward => ({
  id, title, cost, prompt: "", is_enabled: true, is_paused: false, background_color: "#FF4757", is_user_input_required: false,
  max_per_stream_setting: { is_enabled: false, max_per_stream: 0 },
  max_per_user_per_stream_setting: { is_enabled: false, max_per_user_per_stream: 0 },
  global_cooldown_setting: { is_enabled: false, global_cooldown_seconds: 0 },
  should_redemptions_skip_request_queue: false, ...o,
});

export function demoBackend(): Backend {
  const minute = { is_enabled: true, global_cooldown_seconds: 60 };
  let all = [
    ...BUGS.slice(0, 5).map((b) => make(`b-${b.id}`, b.title, b.cost, { prompt: b.prompt, global_cooldown_setting: minute })),
    make("b-maj", "Mise à jour forcée", 750, { prompt: BUGS.find((b) => b.id === "maj")!.prompt, global_cooldown_setting: minute }),
    make("pub", PUB.title, PUB.cost, { is_paused: true, is_user_input_required: true, prompt: "Crée ton bug puis écris ton code." }),
    make("defi", "Proposer un défi", 2500, { is_user_input_required: true, prompt: "Ton défi ?", background_color: "#9147FF" }),
    make("tts", "Cookie TTS", 100, { is_user_input_required: true }),
    make("boire", "À boire !", 1000),
    make("raid", "Mener le raid", 3000, { is_user_input_required: true }),
  ];
  const outside = ["tts", "boire", "raid"];
  const links: Links = { bugs: Object.fromEntries([...BUGS.slice(0, 5).map((b) => b.id), "maj"].map((id) => [id, `b-${id}`])), pub: "pub" };
  let tell = (_: Links) => {};
  let n = 0;
  const later = <T>(v: T) => new Promise<T>((ok) => setTimeout(() => ok(v), 250));
  const fromBody = (b: Record<string, unknown>, old: ApiReward): ApiReward => ({
    ...old,
    ...Object.fromEntries(["title", "cost", "prompt", "is_enabled", "is_paused", "background_color", "is_user_input_required", "should_redemptions_skip_request_queue"].filter((k) => k in b).map((k) => [k, b[k]])),
    ...("is_global_cooldown_enabled" in b && {
      global_cooldown_setting: { is_enabled: !!b.is_global_cooldown_enabled, global_cooldown_seconds: Number(b.global_cooldown_seconds) },
      max_per_stream_setting: { is_enabled: !!b.is_max_per_stream_enabled, max_per_stream: Number(b.max_per_stream) },
      max_per_user_per_stream_setting: { is_enabled: !!b.is_max_per_user_per_stream_enabled, max_per_user_per_stream: Number(b.max_per_user_per_stream) },
    }),
  });
  const update = (id: string, b: Record<string, unknown>) => {
    // Pour voir une erreur : un prix de 13 est refusé.
    if (b.cost === 13) return later(0).then(() => Promise.reject(new Error("Twitch ne répond pas comme prévu : réessaie.")));
    all = all.map((r) => (r.id === id ? fromBody(b, r) : r));
    return later(null);
  };
  const add = (r: ApiReward) => {
    if (all.some((x) => x.title === r.title)) return later(0).then(() => Promise.reject(new Error("Ce titre est déjà pris par une autre récompense. Si c'est l'ancienne, supprime-la d'abord sur Twitch.")));
    all = [...all, r];
    tell({ ...links });
    return later(null);
  };
  return {
    list: () => later({ all, manageable: new Set(all.map((r) => r.id).filter((id) => !outside.includes(id))) }),
    create: (b) => add(fromBody(b, make(`n${n++}`, "", 1))),
    createBug(id, cost) {
      links.bugs[id] = `b-${id}`;
      const b = BUGS.find((x) => x.id === id)!;
      return add(make(`b-${id}`, b.title, cost, { prompt: b.prompt, global_cooldown_setting: minute }));
    },
    createPub: (cost) => ((links.pub = "pub"), add(make("pub", PUB.title, cost, { is_paused: true, is_user_input_required: true }))),
    update,
    sell: (row, on) => update(row.reward!.id, { is_paused: !on, ...(on && { is_enabled: true }) }),
    remove: (row) => ((all = all.filter((r) => r.id !== row.reward!.id)), later(null)),
    watchLinks: (cb) => ((tell = cb), cb(links)),
  };
}
