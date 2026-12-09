import { ref, set, update, remove, serverTimestamp } from "firebase/database";
import { db } from "../firebase";
import type { ChatMessage } from "../twitch/chat";
import type { Protocol, Who } from "./model";
import { clampToHold, normalizeTimeline, publicTimeline, type Timeline, type TlAction } from "./timeline";
import { ObsAnimator, type MotionClock } from "./obsMotion";
import { workerTicker } from "./ticker";
import { serverNow } from "../relog/serverTime";
import { fillText, migrateProtocol, type Block, type Scene, type VarDef } from "./recipe";
import { parseShot } from "./kill";
import { runRecipe, type ActionBlock, type Runtime } from "./runner";
import { setVarValue } from "./scenes";
import type { ObsClient } from "../obs/obsClient";
import { dispatchLive, resetLive } from "../modules/terminal/data";
import { runObsAction } from "./obsActions";
import { playSound, stopAllSounds } from "./sounds";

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
  /** Scènes pas encore enregistrées (test depuis le studio). */
  extraScenes?: Record<string, Scene>;
}

const canRun = (who: Who, m: ChatMessage) =>
  who === "all" ||
  m.broadcaster ||
  (who === "mods" && m.moderator) ||
  (who === "vip" && (m.vip || m.moderator)) ||
  (who === "subs" && (m.subscriber || m.vip || m.moderator));

export class ProtocolEngine {
  protocols: Protocol[] = [];
  /** Bibliothèque de scènes et variables du membre (remplies par la page). */
  scenes: Record<string, Scene> = {};
  vars: Record<string, VarDef> = {};
  /** Change à chaque nouvelle scène : la précédente (non attendue) s'arrête. */
  private sceneToken = 0;
  settings: EngineSettings = { banned: [], paused: false, volume: 1 };
  private queue: Job[] = [];
  private running: Job | null = null;
  private lastRun = new Map<string, number>();
  private runToken = 0;
  private seq = Date.now() % 1e9;
  private stageRef;
  /** Prochaine récompense avec texte reçue : sert à lier un protocole à sa récompense. */
  captureReward: ((rewardId: string, sample: ChatMessage) => void) | null = null;
  /** Connexion OBS de la page (actions OBS) ; null = pas connecté. */
  obs: ObsClient | null = null;
  private actor: string;
  private termTimer: ReturnType<typeof setTimeout> | undefined;
  onLog?: (l: EngineLog) => void;
  onQueue?: (running: Job | null, waiting: Job[]) => void;
  /** La cadence OBS est tombée trop bas (fenêtre en veille ?). */
  onSlow?: (fps: number) => void;
  /** Sources OBS et caméra des scènes (30 im/s, remises en place à la fin). */
  private animator: ObsAnimator;
  /** Reprise de la scène en cours (copie locale de seg/hold publiés). */
  private seg = { from: 0, at: 0, hold: false };

  constructor(actor: string) {
    this.actor = actor;
    this.stageRef = ref(db, `relog/stage/${actor}`);
    this.animator = new ObsAnimator({
      obs: () => (this.obs?.connected ? this.obs : null),
      store: window.localStorage,
      key: `kos-obs-restore-${actor}`,
      log: (kind, text) => this.log(kind === "error" ? "error" : "info", text),
      ticker: workerTicker(),
      onSlow: (fps) => {
        this.log("error", `Le moteur ralentit (${fps} im/s) : garde la fenêtre Protocoles ouverte ou réduite, pas cachée par un onglet en veille.`);
        this.onSlow?.(fps);
      },
    });
  }

  /** OBS (re)connecté : remet les sources restées déplacées (page fermée, OBS coupé…). */
  restorePendingObs() {
    return this.animator.restorePending().catch(() => {});
  }

  /** Publie la reprise de la timeline (pause « parler » ou reprise). */
  private setSeg(from: number, hold: boolean, extra: Record<string, unknown> = {}) {
    this.seg = { from, at: serverNow(), hold };
    return update(this.stageRef, { hold, seg: { from, at: serverTimestamp() }, ...extra }).catch(() => {});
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
  trigger(p: Protocol, user: string, message: string, extraScenes?: Record<string, Scene>) {
    const now = Date.now();
    const last = this.lastRun.get(p.id) ?? 0;
    if (p.cooldown > 0 && now - last < p.cooldown * 1000) {
      this.log("skip", `« ${p.name} » ignoré (délai de ${p.cooldown} s pas écoulé) : ${user}`);
      return;
    }
    this.lastRun.set(p.id, now);
    this.queue.push({ protocol: p, user, message: this.clean(message, p.maxChars), extraScenes });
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
      const r = await this.runJob(job, token);
      if (r === "stopped") this.log("info", `■ « ${job.protocol.name} » : recette arrêtée par le bloc Arrêter`);
      if (token === this.runToken) this.log("done", `✓ ${job.protocol.name} terminé`);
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

  /** Joue la recette du protocole (les anciens protocoles sont convertis ici). */
  private async runJob(job: Job, token: number) {
    const { recipe, scene } = migrateProtocol(job.protocol);
    const scenes: Record<string, Scene> = { ...this.scenes, ...(scene && !this.scenes[scene.id] ? { [scene.id]: scene } : {}), ...job.extraScenes };
    let background: Promise<void> | null = null;
    const rt: Runtime = {
      user: job.user,
      message: job.message,
      vars: Object.fromEntries(Object.entries(this.vars).map(([k, v]) => [k, v.value])),
      setVar: (name, value) => {
        const known = Object.hasOwn(this.vars, name);
        if (!this.pendingVars.has(name)) this.pendingVars.set(name, { value, exists: known });
        else this.pendingVars.get(name)!.value = value;
        this.vars[name] = { ...(known ? this.vars[name] : { initial: 0, persist: false }), value };
        this.varTimer ??= setTimeout(() => this.flushVars(), 250);
      },
      playScene: async (id, wait) => {
        const s = scenes[id];
        if (!s) return "missing";
        const st = ++this.sceneToken;
        const p = this.playTimeline(this.buildTimeline(s.timeline, job, rt.vars), job, token, st).catch((e) => this.log("error", `Scène « ${s.name} » : ${(e as Error).message}`));
        if (wait) {
          await p;
          background = null;
        } else background = p;
        return "ok";
      },
      act: (b) => this.runPlainAction(b, job, token),
      sleep: (ms) => this.sleepWhile(ms, () => token === this.runToken),
      cancelled: () => token !== this.runToken,
      now: () => Date.now(),
      rng: () => Math.random(),
      log: (kind, text) => this.log(kind, text),
      yieldNow: () => sleep(0),
      timeout: (b, reason) => this.runTimeout(b, reason, job),
    };
    const r = await runRecipe(recipe, rt);
    this.flushVars();
    if (background) await background;
    return r;
  }

  /** Bloc Timeout. Sans message de chat (bouton Tester) : simulé, jamais d'appel Twitch. */
  private async runTimeout(b: Extract<Block, { type: "timeout" }>, _reason: string, job: Job): Promise<Awaited<ReturnType<Runtime["timeout"]>>> {
    const shot = parseShot(job.message);
    const cible = shot.target || "Cible";
    this.log("info", `(test) timeout simulé : ${cible} ${b.duration} s`);
    return { ok: true, shot: { cible, tireur: job.user, cri: shot.cry } };
  }

  /** Variables changées par les recettes : écrites ensemble (une boucle ne fait pas 10 000 écritures). */
  private pendingVars = new Map<string, { value: number | string; exists: boolean }>();
  private varTimer: ReturnType<typeof setTimeout> | undefined;
  private flushVars() {
    clearTimeout(this.varTimer);
    this.varTimer = undefined;
    for (const [name, { value, exists }] of this.pendingVars) {
      if (typeof value === "number" && !Number.isFinite(value)) {
        this.log("error", `Variable « ${name} » : nombre trop grand, non enregistrée.`);
        continue;
      }
      setVarValue(this.actor, name, value, exists).catch(() => this.log("error", `Variable « ${name} » non enregistrée.`));
    }
    this.pendingVars.clear();
  }

  /** Copie de la timeline avec les textes remplis ({pseudo}, {message}, {var:…}). */
  private buildTimeline(src: Timeline, job: Job, vars: Record<string, number | string>): Timeline {
    const tl = normalizeTimeline(structuredClone(src));
    const v = { message: job.message, user: job.user, vars };
    for (const l of tl.layers) if (l.text) l.text = fillText(l.text, v).slice(0, 500);
    for (const a of tl.actions) if (a.type === "speak" || a.type === "terminal") a.text = fillText(a.text, v);
    return tl;
  }

  /** Attente interrompue dès que alive() devient faux. */
  private async sleepWhile(ms: number, alive: () => boolean) {
    const end = Date.now() + ms;
    while (alive() && Date.now() < end) await sleep(Math.min(100, end - Date.now()));
  }

  /**
   * Publie la timeline pour l'overlay et joue les voix à leur instant : chaque
   * « parler » suspend la timeline (hold) jusqu'à la fin de la voix.
   */
  private async playTimeline(tl: Timeline, job: Job, token: number, sceneTok = this.sceneToken) {
    const alive = () => token === this.runToken && sceneTok === this.sceneToken;
    // Sans les sources OBS ni la caméra : lecture publique, et les overlays n'en ont pas besoin.
    // ts (écrit une seule fois) sert aussi de départ des mouvements en boucle.
    await set(this.stageRef, { seq: ++this.seq, phase: "timeline", ts: serverTimestamp(), tl: JSON.parse(JSON.stringify(publicTimeline(tl))), seg: { from: 0, at: serverTimestamp() }, hold: false });
    const t0 = serverNow();
    this.seg = { from: 0, at: t0, hold: false };
    const clock: MotionClock = {
      t: () => clampToHold(tl, this.seg.from, this.seg.from + Math.max(0, serverNow() - this.seg.at), this.seg.hold),
      realMs: () => serverNow() - t0,
      now: () => performance.now(),
    };
    // Chaque scène prend la main sur OBS (ce que la précédente avait déplacé et
    // que celle-ci ne vise pas est remis tout de suite).
    this.animator.start(tl, clock).catch((e) => this.log("error", `OBS : ${(e as Error).message}`));
    let cur = 0;
    for (const a of tl.actions) {
      if (!alive()) return;
      if (a.type === "smoke") continue; // dessiné par l'overlay lui-même
      await this.sleepWhile(Math.max(0, a.t - cur), alive);
      cur = a.t;
      if (!alive()) return;
      await this.runAction(a, job, token, alive);
    }
    await this.sleepWhile(Math.max(0, tl.length - cur) + 300, alive);
    if (alive()) {
      await remove(this.stageRef).catch(() => {});
      // Une nouvelle scène a pu démarrer pendant l'effacement : ne pas couper son OBS.
      if (alive()) await this.animator.restore();
    }
  }

  /** Action d'une timeline : « parler » et « son en attendant » suspendent la scène. */
  private async runAction(a: TlAction, job: Job, token: number, alive: () => boolean) {
    if (a.type === "speak") return this.speakAction(a, job, token, alive);
    if (a.type === "smoke") return;
    if (a.type === "sound" && a.wait && a.sound) {
      const vol = a.volume * this.settings.volume;
      await this.setSeg(a.t, true);
      const r = await playSound(a.sound, vol);
      if (r !== "ok") this.soundError(a.name, r);
      if (alive()) await this.setSeg(a.t, false);
      return;
    }
    return this.runPlainAction(a, job, token);
  }

  /** Action simple (bloc de recette ou action de timeline sans pause). */
  private async runPlainAction(a: ActionBlock | Exclude<TlAction, { type: "smoke" }>, _job: Job, token: number) {
    switch (a.type) {
      case "speak":
        // Hors scène : la voix seule (la bouche de l'avatar ne bouge que dans une scène).
        if (a.text.trim()) await this.say(a.text.trim(), a, token);
        return;
      case "sound": {
        if (!a.sound) return this.log("error", "Son : aucun son choisi.");
        const vol = a.volume * this.settings.volume;
        if (!a.wait) {
          playSound(a.sound, vol).then((r) => r !== "ok" && this.soundError(a.name, r));
          return;
        }
        const r = await playSound(a.sound, vol);
        if (r !== "ok") this.soundError(a.name, r);
        return;
      }
      case "terminal": {
        if (!a.text.trim()) return;
        clearTimeout(this.termTimer);
        await dispatchLive(this.actor, { type: "TYPE", text: a.text.slice(0, 500), raid: a.raid }).catch(() => this.log("error", "Terminal : message refusé."));
        if (a.dur > 0) this.termTimer = setTimeout(() => resetLive(this.actor).catch(() => {}), a.dur);
        return;
      }
      case "obs-scene":
      case "obs-source":
      case "obs-filter": {
        if (!this.obs?.connected) return this.log("error", "OBS non connecté : action OBS ignorée (connecte OBS à droite).");
        try {
          const done = await runObsAction(this.obs, a);
          this.log("info", `OBS : ${done}`);
        } catch (e) {
          this.log("error", `OBS : ${(e as Error).message}`);
        }
        return;
      }
    }
  }

  private soundError(name: string, r: "missing" | "error") {
    this.log("error", r === "missing" ? `Son « ${name} » introuvable dans ce navigateur : réimporte-le.` : `Son « ${name} » illisible.`);
  }

  private async speakAction(a: Extract<TlAction, { type: "speak" }>, job: Job, token: number, alive: () => boolean) {
    const text = a.text.trim();
    if (!text) return;
    await this.setSeg(a.t, true, { text: text.slice(0, 500), who: job.user.slice(0, 40), caption: a.caption });
    await this.say(text, a, token);
    // Scène remplacée entre-temps : ne pas toucher à la mise en scène de la suivante.
    if (alive()) await this.setSeg(a.t, false);
  }

  /** Lit le texte et attend la fin réelle de la voix (avec une limite de sécurité). */
  private say(text: string, step: { voice: string; rate: number; pitch: number }, token: number): Promise<void> {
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
      // Sécurité : certaines voix en ligne n'envoient jamais « fin ». Le délai
      // compte depuis le vrai début de la voix (une voix en ligne peut tarder
      // à démarrer) ; si elle ne démarre jamais, on abandonne après 15 s.
      let safety = setTimeout(finish, 15000);
      u.onstart = () => {
        clearTimeout(safety);
        safety = setTimeout(finish, 8000 + text.length * 120);
      };
      u.onend = finish;
      u.onerror = finish;
      if (token !== this.runToken) return finish();
      speechSynthesis.speak(u);
    });
  }

  /** Bouton panique : coupe la voix, vide la file, retire l'avatar. */
  stopAll() {
    this.runToken++;
    this.sceneToken++;
    this.queue = [];
    this.running = null;
    speechSynthesis.cancel();
    stopAllSounds();
    remove(this.stageRef).catch(() => {});
    // Tout couper : tout revient à sa place, même les sources « garder ».
    this.animator.restore(true).catch(() => {});
    this.emitQueue();
    this.log("info", "■ Tout coupé : file vidée, avatar retiré.");
  }

  /** Teste une scène (même pas encore enregistrée). */
  testScene(scene: Scene, message: string) {
    const p: Protocol = {
      id: `test-${scene.id}`,
      name: scene.name,
      enabled: true,
      trigger: { kind: "command", command: "", who: "broadcaster" },
      steps: [],
      cooldown: 0,
      maxChars: 500,
      recipe: [{ type: "scene", scene: scene.id, wait: true }],
    };
    this.trigger(p, "Test", message, { [scene.id]: scene });
  }

  /** Variables non gardées : retour à la valeur de départ (au lancement du moteur). */
  resetSessionVars() {
    for (const [name, v] of Object.entries(this.vars)) {
      if (v.persist || v.value === v.initial) continue;
      this.vars[name] = { ...v, value: v.initial };
      setVarValue(this.actor, name, v.initial, true).catch(() => {});
    }
  }

  setPaused(paused: boolean) {
    this.settings.paused = paused;
    if (!paused) this.pump();
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
