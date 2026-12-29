// Lecture du chat Twitch en anonyme (aucun compte, aucun jeton) : connexion
// IRC WebSocket « justinfan », comme les overlays de chat classiques.
// Les récompenses de points de chaîne AVEC texte (ex. « Cookie TTS ») arrivent
// ici aussi, avec l'identifiant de la récompense dans le tag custom-reward-id.

export interface ChatMessage {
  /** Identifiant unique du message chez Twitch. */
  id: string;
  /** Pseudo d'affichage (avec majuscules). */
  user: string;
  /** Identifiant de connexion (minuscules). */
  login: string;
  userId: string;
  text: string;
  color?: string;
  broadcaster: boolean;
  moderator: boolean;
  vip: boolean;
  subscriber: boolean;
  /** Présent si le message vient d'une récompense de points de chaîne avec texte. */
  rewardId?: string;
  /** Premier message de cette personne sur la chaîne. */
  firstMessage: boolean;
  /** Bits envoyés avec ce message (cheer). */
  bits?: number;
  /** Message auquel celui-ci répond. */
  reponseA?: { id: string; login: string; user: string; text: string };
  /** Emotes Twitch du message : identifiant et position (indices en caractères). */
  emotes?: { id: string; start: number; end: number }[];
}

/** « 25:0-4,12-16/1902:6-10 » → liste triée des emotes du message. */
function parseEmotes(raw: string | undefined) {
  if (!raw) return undefined;
  const out: { id: string; start: number; end: number }[] = [];
  for (const part of raw.split("/")) {
    const [id, ranges] = part.split(":");
    if (!id || !ranges) continue;
    for (const r of ranges.split(",")) {
      const [a, b] = r.split("-").map(Number);
      if (Number.isFinite(a) && Number.isFinite(b)) out.push({ id, start: a, end: b });
    }
  }
  return out.length ? out.sort((x, y) => x.start - y.start) : undefined;
}

/** Adresse de l'image d'une emote Twitch (CDN public de Twitch). */
export function emoteUrl(id: string, size: 1 | 2 | 3 = 2) {
  return `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/default/dark/${size}.0`;
}

/** Événements de la chaîne visibles dans le chat anonyme (pas les follows). */
export type ChatEvent =
  | { kind: "sub"; user: string; months: number; tier: string; text: string }
  | { kind: "gift"; user: string; recipient: string; count: number }
  | { kind: "raid"; user: string; viewers: number };

/** Ce que Twitch dit du salon lui-même : son identifiant, et ce qu'il faut retirer. */
export type ChatControl = { kind: "salon"; id: string } | { kind: "supprime"; id: string } | { kind: "exclu"; login: string } | { kind: "vide" };

export interface ChatConnection {
  close(): void;
  readonly channel: string;
}

function parseTags(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i)] = part.slice(i + 1).replace(/\\s/g, " ").replace(/\\:/g, ";").replace(/\\\\/g, "\\");
  }
  return out;
}

function parseUserNotice(t: Record<string, string>, text: string): ChatEvent | null {
  const user = t["display-name"] || t["login"] || "?";
  const id = t["msg-id"];
  if (id === "sub" || id === "resub")
    return { kind: "sub", user, months: Number(t["msg-param-cumulative-months"]) || 1, tier: t["msg-param-sub-plan"] ?? "1000", text };
  if (id === "subgift") return { kind: "gift", user, recipient: t["msg-param-recipient-display-name"] ?? "?", count: 1 };
  if (id === "submysterygift") return { kind: "gift", user, recipient: "", count: Number(t["msg-param-mass-gift-count"]) || 1 };
  if (id === "raid") return { kind: "raid", user: t["msg-param-displayName"] || user, viewers: Number(t["msg-param-viewerCount"]) || 0 };
  return null;
}

/** Seulement les lignes envoyées par Twitch : un viewer ne peut pas les imiter dans son message. */
export function parseControl(line: string): ChatControl | null {
  const m = line.match(/^@(\S+) :tmi\.twitch\.tv (ROOMSTATE|CLEARMSG|CLEARCHAT) #\S+(?: :(.*))?$/);
  if (!m) return null;
  const t = parseTags(m[1]);
  if (m[2] === "ROOMSTATE") return t["room-id"] ? { kind: "salon", id: t["room-id"] } : null;
  if (m[2] === "CLEARMSG") return t["target-msg-id"] ? { kind: "supprime", id: t["target-msg-id"] } : null;
  return m[3] ? { kind: "exclu", login: m[3].toLowerCase() } : { kind: "vide" };
}

export function connectChat(
  channel: string,
  handlers: { onMessage(m: ChatMessage): void; onEvent?(e: ChatEvent): void; onControl?(c: ChatControl): void; onStatus?(s: "connecting" | "connected" | "closed"): void },
): ChatConnection {
  const chan = channel.toLowerCase().replace(/^#/, "");
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const open = () => {
    if (closed) return;
    handlers.onStatus?.("connecting");
    ws = new WebSocket("wss://irc-ws.chat.twitch.tv:443");
    ws.onopen = () => {
      retry = 0;
      ws!.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      ws!.send("PASS SCHMOOPIIE");
      ws!.send(`NICK justinfan${Math.floor(10000 + Math.random() * 80000)}`);
      ws!.send(`JOIN #${chan}`);
    };
    ws.onmessage = (ev) => {
      for (const line of String(ev.data).split("\r\n")) {
        if (!line) continue;
        if (line.startsWith("PING")) {
          ws?.send(line.replace("PING", "PONG"));
          continue;
        }
        if (line.includes(` 366 `)) handlers.onStatus?.("connected"); // fin de la liste des noms : on est dans le salon
        const controle = handlers.onControl && parseControl(line);
        if (controle) {
          handlers.onControl!(controle);
          continue;
        }
        const un = line.match(/^@(\S+) :tmi\.twitch\.tv USERNOTICE #\S+(?: :(.*))?$/);
        if (un) {
          if (handlers.onEvent) {
            const ev = parseUserNotice(parseTags(un[1]), un[2] ?? "");
            if (ev) handlers.onEvent(ev);
          }
          continue;
        }
        const m = line.match(/^(?:@(\S+) )?:(\w+)!\S+ PRIVMSG #\S+ :(.*)$/);
        if (!m) continue;
        const tags = parseTags(m[1] ?? "");
        const badges = tags["badges"] ?? "";
        let text = m[3];
        // /me arrive encadré par \x01ACTION … \x01
        if (text.startsWith("\u0001ACTION ")) text = text.slice(8, -1);
        handlers.onMessage({
          id: tags["id"] ?? "",
          user: tags["display-name"] || m[2],
          login: m[2],
          userId: tags["user-id"] ?? "",
          text,
          color: tags["color"] || undefined,
          broadcaster: badges.includes("broadcaster/"),
          moderator: tags["mod"] === "1" || badges.includes("moderator/"),
          vip: badges.includes("vip/"),
          subscriber: tags["subscriber"] === "1" || badges.includes("subscriber/"),
          rewardId: tags["custom-reward-id"] || undefined,
          firstMessage: tags["first-msg"] === "1",
          bits: Number(tags["bits"]) || undefined,
          emotes: parseEmotes(tags["emotes"]),
          reponseA: tags["reply-parent-msg-id"] ? { id: tags["reply-parent-msg-id"], login: tags["reply-parent-user-login"] ?? "", user: tags["reply-parent-display-name"] || tags["reply-parent-user-login"] || "?", text: tags["reply-parent-msg-body"] ?? "" } : undefined,
        });
      }
    };
    ws.onclose = () => {
      handlers.onStatus?.("closed");
      if (closed) return;
      // Reconnexion progressive (1 s, 2 s, 4 s… 30 s au plus).
      timer = setTimeout(open, Math.min(30000, 1000 * 2 ** retry++));
    };
  };
  open();

  return {
    channel: chan,
    close() {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    },
  };
}
