// Lecture du chat Twitch en anonyme (aucun compte, aucun jeton) : connexion
// IRC WebSocket « justinfan », comme les overlays de chat classiques.
// Les récompenses de points de chaîne AVEC texte (ex. « Cookie TTS ») arrivent
// ici aussi, avec l'identifiant de la récompense dans le tag custom-reward-id.

export interface ChatMessage {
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
}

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

export function connectChat(
  channel: string,
  handlers: { onMessage(m: ChatMessage): void; onStatus?(s: "connecting" | "connected" | "closed"): void },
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
        const m = line.match(/^(?:@(\S+) )?:(\w+)!\S+ PRIVMSG #\S+ :(.*)$/);
        if (!m) continue;
        const tags = parseTags(m[1] ?? "");
        const badges = tags["badges"] ?? "";
        let text = m[3];
        // /me arrive encadré par \x01ACTION … \x01
        if (text.startsWith("\u0001ACTION ")) text = text.slice(8, -1);
        handlers.onMessage({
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
