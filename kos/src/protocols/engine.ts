import { ref, set, update, remove, serverTimestamp } from "firebase/database";
import { db } from "../firebase";
import type { ChatEvent, ChatMessage } from "../twitch/chat";
import type { Protocol, Who } from "./model";
import { DEFAULT_BPM, KILL_IMPACT_MS, KILL_VOICE_MAX_MS, clampToHold, loopSpan, modeActions, modeClock, modeSurvives, outroActions, outroTime, normalizeTimeline, publicTimeline, type Timeline, type TlAction } from "./timeline";
import { grooveClock, safeAnchor, shouldPublish, type Tempo } from "./beats";
import { EmoteSpamCounter, normalizeSpamRule } from "./emoteSpam";
import { normalizeRain, type RainFields } from "./rain";
import { ObsAnimator, type MotionClock } from "./obsMotion";
import { workerTicker } from "./ticker";
import { serverNow } from "../relog/serverTime";
import { fillText, migrateProtocol, recipeHasTimeout, type Block, type Scene, type TextVars, type VarDef } from "./recipe";
import { KILL_DEFAULTS, RecentChat, banOutcome, banPrecheck, banRequest, checkTarget, fillKill, parseShot, RedemptionMatcher, claimIn, redemptionChat, shotFromChat, type KillSettings } from "./kill";
import { playNukeBoom, stopNukeBoom } from "./boomSynth";
import { current, helix } from "../twitch/auth";
import type { Redemption } from "../twitch/eventsub";
import { resolveRedemption } from "../twitch/rewards";
import { runRecipe, type ActionBlock, type Runtime } from "./runner";
import { setVarValue } from "./scenes";
import type { ObsClient } from "../obs/obsClient";
import { dispatchLive, resetLive } from "../modules/terminal/data";
import { runObsAction } from "./obsActions";
import { playSound, stopAllSounds } from "./sounds";
import { parler, preparerVoix, taire } from "./voix";
import { ElementRunner } from "./elementRunner";
import { MAX_ELEMENTS, type LivingElement } from "./elements";
import { publishElement, publishReaction, unpublishElement } from "./elementStore";
import { eventMessage, isTextless, normalizeEventRule } from "./eventTrigger";
import { GiftBombFilter } from "../barre/model";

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
  /** Redeem « Tir » : fenêtre « a parlé récemment » et pseudos jamais visés. */
  kill: KillSettings;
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
  /** Message du chat d'origine ; absent = bouton Tester (jamais d'appel Twitch). */
  chat?: ChatMessage;
  /** Timeout en cours à ramener à `impact` s à l'impact (Tir surchargé). */
  shot?: { userId: string; impact: number; reason: string; done: boolean };
  /** Demande Twitch (EventSub) : validée si le tir part, remboursée s'il est refusé. */
  redemption?: { id: string; rewardId: string; resolved: boolean };
  /** « Essayer » : éléments dont une version pas enregistrée est à l'écran. */
  trial?: string[];
  /** Déclencheur « Emote spammée » : l'emote (nom pour {emote}, identifiant pour la pluie). */
  emote?: { id: string; name: string };
}

/** Mode en cours : une scène en boucle, hors de la file. */
interface ModeRun {
  sceneId: string;
  /** Allumé par « Tester » : tient même si la scène n'est pas enregistrée en boucle. */
  test?: boolean;
  name: string;
  tl: Timeline;
  /** Heure serveur (approchée) du départ. */
  t0: number;
  stopTick: () => void;
  /** Heure serveur du début de la sortie (null = pas encore éteint). */
  outroAt: number | null;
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
  private _scenes: Record<string, Scene> = {};
  get scenes(): Record<string, Scene> {
    return this._scenes;
  }
  /** Bibliothèque mise à jour : un mode dont la scène a disparu (ou n'est plus en boucle) s'arrête. */
  set scenes(v: Record<string, Scene>) {
    this._scenes = v;
    const m = this.mode;
    if (m && !modeSurvives(m, v)) {
      this.stopMode();
      this.log("info", "Mode arrêté : scène introuvable ou plus en boucle.");
    }
  }
  vars: Record<string, VarDef> = {};
  /** Change à chaque nouvelle scène : la précédente (non attendue) s'arrête. */
  private sceneToken = 0;
  settings: EngineSettings = { banned: [], paused: false, volume: 1, kill: KILL_DEFAULTS };
  /** Qui a parlé récemment (cibles possibles du Tir). */
  private recent = new RecentChat();
  /** Chaîne dont le chat est lu (la page la renseigne) : le Tir n'agit que si c'est le compte Twitch connecté. */
  channel = "";
  /** Demandes de récompense reçues en direct (EventSub) : les protocoles « Tir » les prennent là, plus dans le chat. */
  eventSubOn = false;
  /** Messages du chat d'une récompense « Tir » en attente de leur demande en direct (repli si elle ne vient pas). */
  private matcher = new RedemptionMatcher<{ ps: Protocol[]; m: ChatMessage }>(5000, 60000);
  private lastPrune = 0;
  private queue: Job[] = [];
  private running: Job | null = null;
  private lastRun = new Map<string, number>();
  private runToken = 0;
  private seq = Date.now() % 1e9;
  private stageRef;
  private modeRef;
  private rainRef;
  /** Le mode (une scène en boucle) : ses propres sources OBS, rejouées à chaque tour. */
  private modeAnimator: ObsAnimator;
  private mode: ModeRun | null = null;
  private modeToken = 0;
  /** Demande que K-OS ne peut pas rembourser lui-même (affichée dans Live). */
  onManuel?: (pseudo: string, recompense: string) => void;
  /** Tout couper : plus rien ne se déclenche, les demandes sont remboursées. */
  private coupe = false;
  onMode?: (sceneId: string | null) => void;
  /** Tempo de la musique publié (heure serveur) et quand. */
  private pubTempo: Tempo | null = null;
  private pubAt = 0;
  /** La scène de la file suit la musique. */
  private stageMusic = false;
  private spam = new EmoteSpamCounter();
  /** Éléments vivants : à l'écran à côté de la file et du mode. */
  readonly elements: ElementRunner;
  private gifts = new GiftBombFilter();
  /** Prochaine récompense sans texte reçue en direct : sert à lier un protocole à sa récompense. */
  captureRedemption: ((r: Redemption) => void) | null = null;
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
    this.modeRef = ref(db, `relog/mode/${actor}`);
    this.rainRef = ref(db, `relog/rain/${actor}`);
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
      original: (k) => this.modeAnimator.originalOf(k),
      handOver: (k) => this.modeAnimator.drives(k),
    });
    this.modeAnimator = new ObsAnimator({
      obs: () => (this.obs?.connected ? this.obs : null),
      store: window.localStorage,
      key: `kos-obs-restore-${actor}-mode`,
      log: (kind, text) => this.log(kind === "error" ? "error" : "info", `Mode : ${text}`),
      ticker: workerTicker(),
      // Une scène de la file qui vise la même source passe en premier.
      skip: (k) => this.animator.holds(k),
      original: (k) => this.animator.originalOf(k),
      handOver: (k) => this.animator.drives(k),
    });
    this.elements = new ElementRunner({
      now: serverNow,
      // Minuteur dans un worker : une fenêtre réduite ne retarde pas les sons.
      later: (fn, ms) => {
        const stop = workerTicker()(() => {
          stop();
          fn();
        }, Math.max(1, Math.round(ms)));
        return stop;
      },
      publish: (id, p, ts) => publishElement(actor, id, p, ts),
      reaction: (id, r) => publishReaction(actor, id, r),
      unpublish: (id) => unpublishElement(actor, id),
      act: (a) => {
        if (a.type === "smoke" || a.type === "kill" || a.type === "speak") return;
        void this.runPlainAction(a.type === "sound" ? { ...a, wait: false } : a, null, this.runToken);
      },
      log: (kind, text) => this.log(kind, text),
      seed: () => Math.floor(Math.random() * 1e9),
    });
    // Page (re)chargée : aucun mode ne tourne (pas de Club fantôme sur l'overlay).
    set(this.modeRef, { seq: ++this.seq, on: false, ts: serverTimestamp() }).catch(() => {});
  }

  /** OBS (re)connecté : remet les sources restées déplacées (page fermée, OBS coupé…). */
  restorePendingObs() {
    return Promise.all([this.animator.restorePending(), this.modeAnimator.restorePending()])
      .then(() => this.modeAnimator.resume())
      .catch(() => {});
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
    this.noteChat(m);
    if (this.coupe) {
      // Écoute en direct : handleRedemption rembourse. Sinon, le chat ne donne pas le numéro de la demande.
      const p = m.rewardId && !this.eventSubOn && this.protocols.find((x) => x.enabled && x.trigger.kind === "reward" && x.trigger.rewardId === m.rewardId);
      if (p) {
        this.log("error", `Tout est coupé : rembourse ${m.user} à la main sur Twitch (« ${p.name} »).`);
        this.onManuel?.(m.user, p.name);
      }
      return;
    }
    this.spam.see(m.login, m.text, m.emotes, Date.now());
    if (m.rewardId && this.captureReward) {
      const cb = this.captureReward;
      this.captureReward = null;
      cb(m.rewardId, m);
      return;
    }
    const waiting: Protocol[] = [];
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
      let emote: { id: string; name: string } | undefined;
      if (t.kind === "emote-spam" && !m.rewardId) {
        const hit = this.spam.check(normalizeSpamRule(t), Date.now());
        if (hit) {
          // Le compte repart de zéro : il faut un nouveau spam pour relancer.
          this.spam.reset(hit.id);
          emote = hit;
          message = hit.name;
        }
      }
      if (message === null) continue;
      // Tir avec EventSub : la demande arrive par handleRedemption (avec son numéro, pour rembourser).
      if (t.kind === "reward" && this.viaRedemption(p)) {
        waiting.push(p);
        continue;
      }
      // Tir joué par le chat (écoute en direct coupée) : si sa demande arrive ensuite, ne pas le rejouer.
      if (t.kind === "reward" && m.rewardId && this.isTir(p)) this.matcher.played(`${m.login}|${m.rewardId}`, Date.now());
      this.trigger(p, m.user, message, undefined, m, emote);
    }
    if (waiting.length && m.rewardId && this.matcher.chat(`${m.login}|${m.rewardId}`, Date.now(), { ps: waiting, m })) {
      setTimeout(() => this.flushMatcher(), 5100);
    }
  }

  /** Récompense vue dans le chat sans demande en direct (elle saute la file ?) : jouée quand même, remboursement à la main. */
  private flushMatcher() {
    for (const { ps, m } of this.matcher.due(Date.now())) {
      if (!this.claim(`chat-${m.id}`)) continue; // une autre page K-OS l'a déjà joué
      this.log("info", `Demande de ${m.user} pas reçue en direct (récompense qui saute la file ?) : jouée depuis le chat.`);
      for (const p of ps) this.trigger(p, m.user, m.text, undefined, m);
    }
  }

  /** Protocole de récompense qui contient un Timeout, avec l'écoute EventSub active. */
  /** Seule une page qui lit vraiment le chat (channel renseigné) prend les demandes : pas le Cockpit en veille. */
  private viaRedemption(p: Protocol) {
    return this.eventSubOn && !!this.channel && this.isTir(p);
  }
  private isTir(p: Protocol) {
    return p.trigger.kind === "reward" && recipeHasTimeout(migrateProtocol(p).recipe);
  }

  /** Une demande (ou un message) n'est jouée que par une seule page K-OS de l'appareil. */
  private claim(id: string) {
    try {
      return claimIn(localStorage, id, Date.now());
    } catch {
      return true;
    }
  }

  /** Abonnement, cadeau ou raid vu dans le chat. Une rafale de cadeaux ne compte qu'une fois. */
  handleEvent(e: ChatEvent) {
    if (!this.gifts.keep(e) || this.coupe) return;
    for (const p of this.protocols) {
      if (!p.enabled || p.trigger.kind !== "event") continue;
      const message = eventMessage(normalizeEventRule(p.trigger), e);
      if (message !== null) this.trigger(p, e.user, message);
    }
  }

  /** Joue une réaction depuis la carte « Éléments ». */
  testReaction(id: string, state: string, message: string) {
    const vars = Object.fromEntries(Object.entries(this.vars).map(([k, v]) => [k, v.value]));
    return this.elements.react(id, state, (t) => fillText(t, { user: "Test", message, vars })).result;
  }

  /** Demande de récompense reçue en direct (EventSub). */
  handleRedemption(r: Redemption) {
    if (this.coupe) {
      const protocol = this.protocols.find((p) => p.enabled && p.trigger.kind === "reward" && p.trigger.rewardId === r.rewardId);
      if (protocol && this.channel && this.claim(r.id)) this.settle({ user: r.user, protocol, redemption: { id: r.id, rewardId: r.rewardId, resolved: false } }, "CANCELED");
      return;
    }
    // Sans texte, le chat ne la montre pas : c'est ici qu'elle se lance (sauf le Tir, plus bas).
    if (isTextless(r) && this.channel) {
      if (this.captureRedemption) {
        const cb = this.captureRedemption;
        this.captureRedemption = null;
        return cb(r);
      }
      const plain = this.protocols.filter((p) => p.enabled && p.trigger.kind === "reward" && p.trigger.rewardId === r.rewardId && !this.isTir(p));
      if (plain.length && this.claim(`${r.id}-sans-texte`)) for (const p of plain) this.trigger(p, r.user, "", undefined, redemptionChat(r));
    }
    const ps = this.protocols.filter((p) => p.enabled && p.trigger.kind === "reward" && p.trigger.rewardId === r.rewardId && this.viaRedemption(p));
    if (!ps.length) return;
    const seen = this.matcher.redemption(`${r.login}|${r.rewardId}`, Date.now());
    if (seen === "late") {
      this.log("info", `Demande de ${r.user} reçue en retard : déjà jouée depuis le chat, laissée dans la file Twitch.`);
      return;
    }
    if (!this.claim(r.id)) return;
    // Un seul état « traitée » pour tous les protocoles de cette récompense : jamais remboursée et validée à la fois.
    const red = { id: r.id, rewardId: r.rewardId, resolved: false };
    for (const p of ps) this.trigger(p, r.user, r.input, undefined, redemptionChat(r), undefined, red);
  }

  /** Valide (FULFILLED) ou rembourse (CANCELED) la demande Twitch d'un job, une seule fois. */
  private settle(job: { user: string; protocol: Protocol; redemption?: Job["redemption"] }, status: "FULFILLED" | "CANCELED") {
    const r = job.redemption;
    if (!r || r.resolved) return;
    r.resolved = true;
    resolveRedemption(r.rewardId, r.id, status).then(
      () => status === "CANCELED" && this.log("info", `↩ ${job.user} : points remboursés (« ${job.protocol.name} »).`),
      (e) => {
        this.log("error", `${status === "CANCELED" ? "Remboursement" : "Validation"} de la demande de ${job.user} impossible : ${(e as Error).message}`);
        if (status === "CANCELED") this.onManuel?.(job.user, job.protocol.name);
      },
    );
  }

  /** Mémoire du chat récent, à part de la boucle des protocoles. */
  private noteChat(m: ChatMessage) {
    const now = Date.now();
    this.recent.note(m, now);
    if (now - this.lastPrune > 60000) {
      this.lastPrune = now;
      this.recent.prune(now, Math.max(1, this.settings.kill.windowMin) * 60000);
    }
  }

  /** Lance un protocole (depuis le chat ou un bouton de test). */
  trigger(p: Protocol, user: string, message: string, extraScenes?: Record<string, Scene>, chat?: ChatMessage, emote?: { id: string; name: string }, redemption?: { id: string; rewardId: string; resolved: boolean }) {
    const now = Date.now();
    const last = this.lastRun.get(p.id) ?? 0;
    const red = redemption;
    if (p.cooldown > 0 && now - last < p.cooldown * 1000) {
      this.log("skip", `« ${p.name} » ignoré (délai de ${p.cooldown} s pas écoulé) : ${user}`);
      this.settle({ user, protocol: p, redemption: red }, "CANCELED");
      return;
    }
    this.lastRun.set(p.id, now);
    this.queue.push({ protocol: p, user, message: this.clean(message, p.maxChars), extraScenes, ...(chat ? { chat } : {}), ...(emote ? { emote } : {}), ...(red ? { redemption: red } : {}) });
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
      if (r === "refused") this.log("skip", `✗ ${job.protocol.name} refusé (voir ci-dessus)`);
      else if (token === this.runToken) this.log("done", `✓ ${job.protocol.name} terminé`);
    } catch (e) {
      this.log("error", `Erreur dans « ${job.protocol.name} » : ${(e as Error).message}`);
    } finally {
      for (const id of job.trial ?? []) this.elements.endTrial(id);
      // Demande Twitch jamais traitée (Timeout pas atteint, erreur…) : points rendus.
      if (job.redemption && !job.redemption.resolved) this.settle(job, "CANCELED");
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
        const p = this.playTimeline(this.buildTimeline(s.timeline, job, rt.vars, rt.shot), job, token, st).catch((e) => this.log("error", `Scène « ${s.name} » : ${(e as Error).message}`));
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
      ...(job.emote ? { emote: job.emote.name } : {}),
      mode: async (op, id) => {
        if (op === "off") {
          this.stopMode();
          return "ok";
        }
        return this.startMode(id, scenes);
      },
      rain: (f) => this.rain(f, job),
      react: async (id, state, wait) => {
        // Valeurs du moment : la réaction peut attendre son tour.
        const v: TextVars = { user: job.user, message: job.message, vars: { ...rt.vars }, ...(rt.shot ? { shot: rt.shot } : {}), ...(job.emote ? { emote: job.emote.name } : {}) };
        const { done } = this.elements.react(id, state, (t) => fillText(t, v));
        if (wait) await done; // « Tout couper » et « Retirer » la terminent aussi
      },
      element: async (op, id) => {
        if (op === "hide") this.elements.hide(id);
        else this.elements.show(id);
      },
      sceneName: (id) => scenes[id]?.name ?? null,
    };
    try {
      const r = await runRecipe(recipe, rt);
      this.flushVars();
      if (background) await background;
      return r;
    } finally {
      // Recette finie sans impact (scène absente, coupée…) : la cible ne reste pas 30 s.
      if (job.shot && !job.shot.done) this.shotRelease(job, token === this.runToken ? job.shot.impact : 1);
    }
  }

  /** Bloc Timeout. Sans message de chat (bouton Tester) : simulé, jamais d'appel Twitch. */
  private async runTimeout(b: Extract<Block, { type: "timeout" }>, reason: string, job: Job): Promise<Awaited<ReturnType<Runtime["timeout"]>>> {
    const shot = job.chat ? shotFromChat(job.chat.text, (s) => this.clean(s, 80)) : parseShot(job.message);
    if (!job.chat) {
      const cible = shot.target || "Cible";
      this.log("info", `(test) timeout simulé : ${cible} ${b.duration} s`);
      return { ok: true, shot: { cible, tireur: job.user, cri: shot.cry, duree: b.impact > 0 ? b.impact : b.duration } };
    }
    const no = (text: string) => {
      if (job.redemption) this.settle(job, "CANCELED");
      return { ok: false as const, text: `✗ Tir de ${job.user} sur ${shot.target || "?"} refusé : ${text}${job.redemption ? "" : " · à rembourser"}` };
    };
    const ck = checkTarget(job.chat.login, shot, this.recent, Date.now(), this.settings.kill);
    if (!ck.ok) return no(ck.text);
    const pre = banPrecheck(current(), this.channel);
    if (!pre.ok) return no(pre.text);
    // Le motif est rempli avant de connaître la cible : {tireur} et {cible} sont posés ici.
    reason = reason.replaceAll("{tireur}", job.user).replaceAll("{cible}", ck.who.user);
    const r = await this.ban(pre.id, ck.who.userId, b.duration, reason);
    if (!r.ok) return no(r.text);
    if (this.running !== job) {
      // « Tout couper » pendant l'appel : la cible est libérée tout de suite.
      this.ban(pre.id, ck.who.userId, 1, reason).then((x) => this.log(x.ok ? "info" : "error", x.ok ? "Tir : cible libérée." : `Tir : cible non libérée (${x.text}).`));
      return no("coupé");
    }
    this.log("info", `🎯 ${job.user} → ${ck.who.user} : timeout ${b.duration} s`);
    this.settle(job, "FULFILLED");
    if (b.impact > 0) job.shot = { userId: ck.who.userId, impact: b.impact, reason, done: false };
    return { ok: true, shot: { cible: ck.who.user, tireur: job.user, cri: shot.cry, duree: b.impact > 0 ? b.impact : b.duration } };
  }

  /** Appel Twitch Ban User (timeout) ; 409 = un seul nouvel essai après 1 s. */
  private async ban(broadcasterId: string, userId: string, duration: number, reason: string): Promise<{ ok: true } | { ok: false; text: string }> {
    const { path, body } = banRequest(broadcasterId, userId, duration, reason);
    for (let i = 0; i < 2; i++) {
      let status = 0;
      let msg = "";
      try {
        const res = await helix(path, { method: "POST", headers: { "Content-Type": "application/json" }, body });
        status = res.status;
        if (status !== 200) msg = String(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "");
      } catch (e) {
        return { ok: false, text: (e as Error).message || "Twitch injoignable" };
      }
      const o = banOutcome(status);
      if (o === "ok") return { ok: true };
      if (o === "retry" && i === 0) {
        await sleep(1000);
        continue;
      }
      return { ok: false, text: `Twitch a refusé (${status}${msg ? ` : ${msg.slice(0, 120)}` : ""})` };
    }
    return { ok: false, text: "Twitch occupé, réessaie" };
  }

  /** Ramène le timeout du tir à `duration` s (impact : 5 s ; annulation : 1 s = libérée). */
  private shotRelease(job: Job, duration: number) {
    const s = job.shot;
    if (!s || s.done) return;
    s.done = true;
    const pre = banPrecheck(current());
    if (!pre.ok) {
      this.log("error", `Tir : timeout non ramené à ${duration} s (${pre.text}) — la cible reste au plus le temps du début.`);
      return;
    }
    this.ban(pre.id, s.userId, duration, s.reason).then((r) => {
      if (!r.ok) this.log("error", `Tir : timeout non ramené à ${duration} s (${r.text}) — la cible reste au plus le temps du début.`);
      else if (duration <= 1) this.log("info", "Tir : cible libérée.");
    });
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
  private buildTimeline(src: Timeline, job: Job, vars: Record<string, number | string>, shot?: TextVars["shot"]): Timeline {
    const tl = normalizeTimeline(structuredClone(src));
    const v: TextVars = { message: job.message, user: job.user, vars, ...(shot ? { shot } : {}), ...(job.emote ? { emote: job.emote.name } : {}) };
    for (const l of tl.layers) if (l.text) l.text = fillText(l.text, v).slice(0, 500);
    for (const a of tl.actions) {
      if (a.type === "speak" || a.type === "terminal") a.text = fillText(a.text, v);
      else if (a.type === "kill") Object.assign(a, fillKill(a, v));
    }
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
    // Rythme « musique » : le tempo connu part avec la scène (puis à chaque changement).
    const music = tl.rhythm === "music";
    this.stageMusic = music;
    const tempo = music && this.pubTempo ? { tempo: safeAnchor(this.pubTempo, serverNow()) } : {};
    await set(this.stageRef, { seq: ++this.seq, phase: "timeline", ts: serverTimestamp(), tl: JSON.parse(JSON.stringify(publicTimeline(tl))), seg: { from: 0, at: serverTimestamp() }, hold: false, ...tempo });
    const t0 = serverNow();
    this.seg = { from: 0, at: t0, hold: false };
    const groove = () => grooveClock(t0, tl.bpm ?? DEFAULT_BPM, music ? this.pubTempo : null, serverNow());
    const clock: MotionClock = {
      t: () => clampToHold(tl, this.seg.from, this.seg.from + Math.max(0, serverNow() - this.seg.at), this.seg.hold),
      realMs: () => groove().realMs,
      now: () => performance.now(),
      bpm: () => groove().bpm,
    };
    // Chaque scène prend la main sur OBS (ce que la précédente avait déplacé et
    // que celle-ci ne vise pas est remis tout de suite).
    this.animator.start(tl, clock).catch((e) => this.log("error", `OBS : ${(e as Error).message}`));
    // Kill : le son (et le timeout ramené à 5 s) partent à l'impact, comme une action du moteur.
    type Ev = { t: number; a: TlAction; impact?: true };
    const events: Ev[] = tl.actions.map((a) => ({ t: a.t, a }));
    const kills = tl.actions.filter((a): a is Extract<TlAction, { type: "kill" }> => a.type === "kill");
    for (const k of kills) events.push({ t: k.t + (k.variant === "surcharge" ? KILL_IMPACT_MS : 0), a: k, impact: true });
    events.sort((x, y) => x.t - y.t);
    // Une voix pendant la charge d'un tir surchargé est coupée après 15 s : l'impact part quand même.
    const inCharge = (t: number) => kills.some((k) => k.variant === "surcharge" && t >= k.t && t < k.t + KILL_IMPACT_MS);
    // La première voix se calcule pendant l'entrée de l'avatar.
    const premiere = events.find((e) => e.a.type === "speak")?.a;
    if (premiere?.type === "speak" && premiere.text.trim()) preparerVoix(premiere.text.trim(), this.ton(premiere));
    let cur = 0;
    for (const ev of events) {
      const a = ev.a;
      if (!alive()) return;
      if (a.type === "smoke" || (a.type === "kill" && !ev.impact)) continue; // dessinés par l'overlay lui-même
      await this.sleepWhile(Math.max(0, ev.t - cur), alive);
      cur = ev.t;
      if (!alive()) return;
      if (ev.impact && a.type === "kill") this.killImpact(a, job);
      else if (a.type === "speak" && inCharge(a.t)) await this.speakAction(a, job, token, alive, KILL_VOICE_MAX_MS);
      else await this.runAction(a, job, token, alive);
    }
    await this.sleepWhile(Math.max(0, tl.length - cur) + 300, alive);
    if (alive()) {
      this.stageMusic = false;
      await remove(this.stageRef).catch(() => {});
      // Une nouvelle scène a pu démarrer pendant l'effacement : ne pas couper son OBS.
      if (alive()) await this.animator.restore();
    }
  }

  /** Impact d'un kill : son (ou explosion de secours) et timeout ramené à sa durée finale. */
  private killImpact(a: Extract<TlAction, { type: "kill" }>, job: Job) {
    const vol = a.volume * this.settings.volume;
    if (a.sound) playSound(a.sound, vol).then((r) => r !== "ok" && this.soundError(a.name, r));
    else if (a.variant === "surcharge") playNukeBoom(vol);
    if (job.shot?.impact && !job.shot.done) this.shotRelease(job, job.shot.impact);
  }

  /** Action d'une timeline : « parler » et « son en attendant » suspendent la scène. */
  private async runAction(a: TlAction, job: Job, token: number, alive: () => boolean) {
    if (a.type === "speak") return this.speakAction(a, job, token, alive);
    if (a.type === "smoke" || a.type === "kill") return;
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
  private async runPlainAction(a: ActionBlock | Exclude<TlAction, { type: "smoke" | "kill" }>, job: Job | null, token: number) {
    switch (a.type) {
      case "emote-rain":
        return this.rain(a, job ?? undefined);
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
        if (!this.obs?.connected) return this.log("error", "OBS non connecté : action OBS ignorée (relie OBS dans Réglages).");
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

  private async speakAction(a: Extract<TlAction, { type: "speak" }>, job: Job, token: number, alive: () => boolean, maxMs = 0) {
    const text = a.text.trim();
    if (!text) return;
    await this.setSeg(a.t, true, { text: text.slice(0, 500), who: job.user.slice(0, 40), caption: a.caption });
    const cap = maxMs > 0 ? setTimeout(taire, maxMs) : undefined;
    await this.say(text, a, token);
    clearTimeout(cap);
    // Scène remplacée entre-temps : ne pas toucher à la mise en scène de la suivante.
    if (alive()) await this.setSeg(a.t, false);
  }

  private ton(s: { voice: string; rate: number; pitch: number }) {
    return { voice: s.voice, rate: s.rate, pitch: s.pitch, volume: this.settings.volume };
  }

  /** Lit le texte et attend la fin réelle de la voix. */
  private async say(text: string, step: { voice: string; rate: number; pitch: number }, token: number): Promise<void> {
    if (token !== this.runToken) return;
    await parler(text, this.ton(step), (e) => this.log("error", e));
  }

  /** Bouton panique : coupe la voix, vide la file, retire l'avatar. */
  stopAll() {
    // Tir surchargé en cours : la cible ne reste pas muette 30 s.
    if (this.running?.shot && !this.running.shot.done) this.shotRelease(this.running, 1);
    // Demandes Twitch pas encore jouées : points rendus.
    for (const j of [...(this.running ? [this.running] : []), ...this.queue]) this.settle(j, "CANCELED");
    this.matcher.clear();
    this.runToken++;
    this.sceneToken++;
    for (const j of this.queue) for (const id of j.trial ?? []) this.elements.endTrial(id);
    this.queue = [];
    this.running = null;
    taire();
    stopAllSounds();
    stopNukeBoom();
    remove(this.stageRef).catch(() => {});
    // Tout couper : tout revient à sa place, même les sources « garder ».
    this.animator.restore(true).catch(() => {});
    this.stageMusic = false;
    this.stopMode(true);
    this.elements.restAll();
    this.emitQueue();
    this.log("info", "■ Réactions arrêtées : file vidée, avatar retiré.");
  }

  // ----- Modes : une scène en boucle, hors de la file -----

  get modeScene(): string | null {
    return this.mode?.sceneId ?? null;
  }

  get modeName(): string | null {
    return this.mode?.name ?? null;
  }

  /** Allume une scène en boucle (le mode en cours s'éteint). scenes : bibliothèque (+ scènes de test). */
  startMode(sceneId: string, scenes: Record<string, Scene> = this.scenes, test = false): "ok" | "missing" | "not-loop" {
    const s = scenes[sceneId];
    if (!s) return "missing";
    if (!s.loop) return "not-loop";
    if (this.mode) this.mode.stopTick();
    const tok = ++this.modeToken;
    const job: Job = { protocol: { id: `mode-${s.id}`, name: s.name } as Protocol, user: "", message: "" };
    const tl = this.buildTimeline(s.timeline, job, Object.fromEntries(Object.entries(this.vars).map(([k, v]) => [k, v.value])));
    const music = tl.rhythm === "music";
    set(this.modeRef, {
      seq: ++this.seq,
      on: true,
      ts: serverTimestamp(),
      name: s.name.slice(0, 60),
      tl: JSON.parse(JSON.stringify(publicTimeline(tl))),
      ...(music && this.pubTempo ? { tempo: safeAnchor(this.pubTempo, serverNow()) } : {}),
    }).catch(() => this.log("error", "Mode : publication refusée."));
    const t0 = serverNow();
    const groove = () => grooveClock(t0, tl.bpm ?? DEFAULT_BPM, music ? this.pubTempo : null, serverNow());
    const run: ModeRun = { sceneId: s.id, name: s.name, tl, t0, stopTick: () => {}, outroAt: null, ...(test ? { test: true } : {}) };
    // Intro une fois, boucle, puis sortie après l'extinction (fin de la scène = pose finale).
    const sceneT = () => (run.outroAt !== null ? (outroTime(tl, serverNow() - run.outroAt) ?? tl.length) : modeClock(tl, serverNow() - t0).t);
    this.modeAnimator
      .start(tl, { t: sceneT, realMs: () => groove().realMs, now: () => performance.now(), bpm: () => groove().bpm })
      .catch((e) => this.log("error", `Mode OBS : ${(e as Error).message}`));
    // Actions : intro une fois, boucle à chaque tour (sauf la parole, qui couvrirait celle de la file), sortie une fois.
    let prev: { t: number; lap: number } | null = null;
    let prevOut = -1;
    let toldSpeak = false;
    const step = () => {
      if (tok !== this.modeToken) return;
      let due: TlAction[];
      if (run.outroAt !== null) {
        const ot = outroTime(tl, serverNow() - run.outroAt);
        const to = ot ?? tl.length;
        due = outroActions(tl, prevOut < 0 ? loopSpan(tl).end : prevOut, to);
        prevOut = to;
        if (ot === null) {
          this.runModeActions(due, s.name, job, toldSpeak);
          this.endMode();
          return;
        }
      } else {
        const cur = modeClock(tl, serverNow() - t0);
        due = modeActions(tl, prev, cur);
        prev = cur;
      }
      if (this.runModeActions(due, s.name, job, toldSpeak)) toldSpeak = true;
    };
    run.stopTick = workerTicker()(step, 50);
    this.mode = run;
    this.log("info", `◉ Mode « ${s.name} » allumé.`);
    this.onMode?.(s.id);
    return "ok";
  }

  /** Lance les actions dues d'un mode ; renvoie true si une parole a été ignorée. */
  private runModeActions(due: TlAction[], name: string, job: Job, told: boolean): boolean {
    let skipped = false;
    for (const a of due) {
      if (a.type === "speak") {
        if (!told && !skipped) this.log("info", `Mode « ${name} » : la parole est ignorée dans un mode.`);
        skipped = true;
      } else if (a.type !== "smoke" && a.type !== "kill") {
        const plain = a.type === "sound" ? { ...a, wait: false } : a;
        void this.runPlainAction(plain, job, this.runToken).catch(() => {});
      }
    }
    return skipped;
  }

  /** Éteint le mode : joue sa sortie s'il en a une (now = tout de suite, sans sortie). Pendant la sortie, éteindre coupe net. */
  stopMode(now = false) {
    const m = this.mode;
    if (!m) return;
    if (!now && m.outroAt === null && loopSpan(m.tl).outro > 0) {
      m.outroAt = serverNow();
      update(this.modeRef, { stopAt: serverTimestamp() }).catch(() => {});
      this.log("info", `◌ Mode « ${m.name} » : sortie…`);
      return;
    }
    this.endMode();
  }

  /** Fin du mode : boucle arrêtée, sources OBS remises (même « garder »), overlay vidé. */
  private endMode() {
    const m = this.mode;
    if (!m) return;
    this.modeToken++;
    m.stopTick();
    this.mode = null;
    this.modeAnimator.restore(true).catch(() => {});
    set(this.modeRef, { seq: ++this.seq, on: false, ts: serverTimestamp() }).catch(() => {});
    this.log("info", `○ Mode « ${m.name} » éteint.`);
    this.onMode?.(null);
  }

  // ----- Tempo de la musique -----

  get tempo(): Tempo | null {
    return this.pubTempo;
  }

  /** Nouveau tempo (anchor en heure serveur) : publié s'il a assez changé, au plus une fois par seconde. */
  setTempo(t: Tempo | null) {
    // Hors des bornes de la règle (40–240), la publication de la scène entière serait refusée.
    if (!t || !(t.bpm >= 40 && t.bpm <= 240)) return;
    const now = serverNow();
    if (!shouldPublish(this.pubTempo, t, now, this.pubAt)) return;
    this.pubTempo = t;
    this.pubAt = now;
    const tempo = safeAnchor(t, now);
    if (this.mode?.tl.rhythm === "music") update(this.modeRef, { tempo }).catch(() => {});
    if (this.stageMusic) update(this.stageRef, { tempo }).catch(() => {});
  }

  // ----- Pluie d'emotes -----

  /** Publie une pluie : emote nommée (vue dans le chat), sinon celle du déclencheur. */
  async rain(f: RainFields, job?: Job) {
    const r = normalizeRain(f);
    let id: string | null = null;
    if (r.emote) id = this.spam.idOf(r.emote) ?? (/^(\d+|emotesv2_[0-9a-f]+)$/.test(r.emote) ? r.emote : null);
    else id = job?.emote?.id ?? null;
    if (!id) {
      this.log("error", r.emote ? `Pluie d'emotes : « ${r.emote} » pas encore vue dans le chat, rien ne tombe.` : "Pluie d'emotes : emote inconnue (pas de spam d'emote), rien ne tombe.");
      return;
    }
    await set(this.rainRef, { seq: ++this.seq, ts: serverTimestamp(), emote: id, count: r.count, durationMs: r.durationMs, size: r.size }).catch(() => this.log("error", "Pluie d'emotes : publication refusée."));
  }

  /** Teste une scène en boucle : allume son mode (même pas enregistré), ou l'éteint s'il tourne déjà. */
  testMode(scene: Scene): "on" | "off" {
    if (this.mode?.sceneId === scene.id) {
      this.stopMode();
      return "off";
    }
    this.startMode(scene.id, { ...this.scenes, [scene.id]: { ...scene, loop: true } }, true);
    return "on";
  }

  /** « Essayer » : joue un protocole même pas enregistré, sans délai. Ses éléments sont mis à l'écran. */
  tryProtocol(p: Protocol, message: string, scenes: Record<string, Scene>, elements: LivingElement[]): "ok" | "full" {
    // Compté d'abord : pas d'élément mis à l'écran pour un essai refusé.
    const live = this.elements.live;
    if (Object.keys(live).length + elements.filter((e) => !live[e.id]).length > MAX_ELEMENTS) return "full";
    for (const e of elements) this.elements.preview(e);
    this.queue.push({ protocol: { ...p, cooldown: 0 }, user: "Test", message: this.clean(message, p.maxChars), extraScenes: scenes, trial: elements.map((e) => e.id) });
    this.log("trigger", `« ${p.name} » essayé`);
    this.emitQueue();
    this.pump();
    return "ok";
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

  setCoupe(on: boolean) {
    if (on === this.coupe) return;
    this.coupe = on;
    if (!on) return this.log("info", "Reprise : le chat est de nouveau écouté.");
    // Demandes lues dans le chat : sans numéro, K-OS ne peut pas les rembourser.
    for (const j of [...(this.running ? [this.running] : []), ...this.queue]) {
      if (j.redemption || !j.chat?.rewardId) continue;
      this.log("error", `Rembourse ${j.user} à la main sur Twitch (« ${j.protocol.name} »).`);
      this.onManuel?.(j.user, j.protocol.name);
    }
    this.stopAll();
  }

  setPaused(paused: boolean) {
    this.settings.paused = paused;
    if (!paused) this.pump();
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
