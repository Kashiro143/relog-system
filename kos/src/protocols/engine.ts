import { ref, set, update, remove, serverTimestamp } from "firebase/database";
import { db } from "../firebase";
import type { ChatMessage } from "../twitch/chat";
import { fill, type Protocol, type Step, type Who } from "./model";

// Moteur des protocoles : reçoit les messages du chat, trouve les protocoles
// déclenchés, les met en file (un à la fois), lit la voix dans CE navigateur
// (Edge : voix naturelles) et publie la mise en scène dans relog/stage/{membre}
// que l'overlay OBS dessine.

export interface EngineSettings {
  /** Mots remplacés par [DONNÉES CORROMPUES] avant lecture. */
  banned: string[];
  /** File en pause : rien ne se lance (les demandes attendent). */
  paused: boolean;
  /** Volume de la voix (0..1). */
  volume: number;
}

export interface EngineLog {
  at: number;
  kind: "trigger" | "run" | "done" | "skip" | "error" | "info";
  text: string;
}

interface Job {
  protocol: Protocol;
  user: string;
  message: string;
}

const canRun = (who: Who, m: ChatMessage) =>
  who === "all" ||
  m.broadcaster ||
  (who === "mods" && m.moderator) ||
  (who === "vip" && (m.vip || m.moderator)) ||
  (who === "subs" && (m.subscriber || m.vip || m.moderator));

export class ProtocolEngine {
  protocols: Protocol[] = [];
  settings: EngineSettings = { banned: [], paused: false, volume: 1 };
  private queue: Job[] = [];
  private running: Job | null = null;
  private lastRun = new Map<string, number>();
  private runToken = 0;
  private seq = 0;
  private stageRef;
  /** Prochaine récompense avec texte reçue : sert à lier un protocole à sa récompense. */
  captureReward: ((rewardId: string, sample: ChatMessage) => void) | null = null;
  onLog?: (l: EngineLog) => void;
  onQueue?: (running: Job | null, waiting: Job[]) => void;

  constructor(actor: string) {
    this.stageRef = ref(db, `relog/stage/${actor}`);
  }

  private log(kind: EngineLog["kind"], text: string) {
    this.onLog?.({ at: Date.now(), kind, text });
  }
  private emitQueue() {
    this.onQueue?.(this.running, [...this.queue]);
  }

  /** Nettoie un message avant lecture : liens, mots interdits, longueur. */
  clean(text: string, maxChars: number) {
    let t = text.replace(/https?:\/\/\S+/gi, "lien").replace(/\s+/g, " ").trim();
    for (const w of this.settings.banned) {
      if (!w.trim()) continue;
      const re = new RegExp(w.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      t = t.replace(re, "[DONNÉES CORROMPUES]");
    }
    return t.length > maxChars ? `${t.slice(0, maxChars)}…` : t;
  }

  /** Message du chat reçu : déclenche les protocoles concernés. */
  handleChat(m: ChatMessage) {
    if (m.rewardId && this.captureReward) {
      const cb = this.captureReward;
      this.captureReward = null;
      cb(m.rewardId, m);
      return;
    }
    for (const p of this.protocols) {
      if (!p.enabled) continue;
      const t = p.trigger;
      let message: string | null = null;
      if (t.kind === "reward" && m.rewardId && t.rewardId && m.rewardId === t.rewardId) message = m.text;
      else if (t.kind === "command" && !m.rewardId) {
        const cmd = t.command.trim().toLowerCase();
        const low = m.text.toLowerCase();
        if (cmd && (low === cmd || low.startsWith(`${cmd} `)) && canRun(t.who, m)) message = m.text.slice(cmd.length).trim();
      } else if (t.kind === "users" && !m.rewardId && t.users.some((u) => u.trim().toLowerCase() === m.login)) message = m.text;
      if (message === null) continue;
      this.trigger(p, m.user, message);
    }
  }

  /** Lance un protocole (depuis le chat ou un bouton de test). */
  trigger(p: Protocol, user: string, message: string) {
    const now = Date.now();
    const last = this.lastRun.get(p.id) ?? 0;
    if (p.cooldown > 0 && now - last < p.cooldown * 1000) {
      this.log("skip", `« ${p.name} » ignoré (délai de ${p.cooldown} s pas écoulé) : ${user}`);
      return;
    }
    this.lastRun.set(p.id, now);
    this.queue.push({ protocol: p, user, message: this.clean(message, p.maxChars) });
    this.log("trigger", `« ${p.name} » déclenché par ${user}`);
    this.emitQueue();
    this.pump();
  }

  private async pump() {
    if (this.running || this.settings.paused) return;
    const job = this.queue.shift();
    if (!job) return;
    this.running = job;
    this.emitQueue();
    const token = ++this.runToken;
    this.log("run", `▶ ${job.protocol.name} · ${job.user}`);
    try {
      for (const step of job.protocol.steps) {
        if (token !== this.runToken) return;
        await this.runStep(step, job, token);
      }
      this.log("done", `✓ ${job.protocol.name} terminé`);
    } catch (e) {
      this.log("error", `Erreur dans « ${job.protocol.name} » : ${(e as Error).message}`);
    } finally {
      if (token === this.runToken) {
        this.running = null;
        this.emitQueue();
        this.pump();
      }
    }
  }

  private async runStep(step: Step, job: Job, token: number) {
    switch (step.type) {
      case "wait":
        return sleep(step.ms);
      case "avatar-in":
        await set(this.stageRef, {
          seq: ++this.seq,
          phase: "in",
          ts: serverTimestamp(),
          avatar: step.avatar,
          x: step.x,
          y: step.y,
          scale: step.scale,
          smoke: step.smoke,
          flip: step.flip !== false,
        });
        return sleep(900);
      case "speak": {
        const text = fill(step.text, { message: job.message, user: job.user });
        if (!text.trim()) return;
        await update(this.stageRef, { phase: "speak", text: text.slice(0, 500), who: job.user.slice(0, 40), caption: step.caption }).catch(() => {});
        await this.say(text, step, token);
        if (token === this.runToken) await update(this.stageRef, { phase: "idle" }).catch(() => {});
        return;
      }
      case "avatar-out":
        await update(this.stageRef, { phase: "out", smoke: step.smoke }).catch(() => {});
        await sleep(1100);
        if (token === this.runToken) await remove(this.stageRef).catch(() => {});
        return;
    }
  }

  /** Lit le texte et attend la fin réelle de la voix (avec une limite de sécurité). */
  private say(text: string, step: Extract<Step, { type: "speak" }>, token: number): Promise<void> {
    return new Promise((resolve) => {
      if (!("speechSynthesis" in window)) {
        this.log("error", "Ce navigateur ne sait pas lire à voix haute.");
        return resolve();
      }
      const u = new SpeechSynthesisUtterance(text);
      const voice = speechSynthesis.getVoices().find((v) => v.name === step.voice) ?? speechSynthesis.getVoices().find((v) => v.lang.startsWith("fr"));
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      } else u.lang = "fr-FR";
      u.rate = step.rate;
      u.pitch = step.pitch;
      u.volume = this.settings.volume;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(safety);
        resolve();
      };
      // Sécurité : certaines voix en ligne n'envoient jamais « fin ».
      const safety = setTimeout(finish, 8000 + text.length * 120);
      u.onend = finish;
      u.onerror = finish;
      if (token !== this.runToken) return finish();
      speechSynthesis.speak(u);
    });
  }

  /** Bouton panique : coupe la voix, vide la file, retire l'avatar. */
  stopAll() {
    this.runToken++;
    this.queue = [];
    this.running = null;
    speechSynthesis.cancel();
    remove(this.stageRef).catch(() => {});
    this.emitQueue();
    this.log("info", "■ Tout coupé : file vidée, avatar retiré.");
  }

  setPaused(paused: boolean) {
    this.settings.paused = paused;
    if (!paused) this.pump();
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
