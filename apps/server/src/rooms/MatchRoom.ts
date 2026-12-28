import type { NightfallConfig } from "@nightfall/config";
import type {
  BotDifficulty,
  Envelope,
  EquippedCosmetics,
  EventMessage,
  InputMessage,
  KillEvent,
  MapConfig,
  MatchStatus,
  RoomState,
  SnapshotMessage,
} from "@nightfall/protocol";
import {
  applyLook,
  buildWorld,
  movementContext,
  resolveCosmetics,
  sanitizeKeys,
  stepPlayerMovement,
  stepWeapon,
  tickDeltaSeconds,
  type WorldGeometry,
} from "@nightfall/shared";
import { BotController } from "../bots/BotController";
import { NavGrid } from "../bots/NavGrid";
import type { GameMode } from "../modes/GameMode";
import { FreeForAll } from "../modes/freeforall";
import { resolveHitscan, resolveMelee, type ShotResult, type TargetPose } from "../simulation/HitResolver";
import { PlayerEntity } from "../simulation/PlayerEntity";
import { chooseSpawn } from "../simulation/spawn";

/** Inputs one player may catch up on in a single tick after a network stall. */
const MAX_INPUT_BURST = 4;
/** Ticks without input before a disconnected-looking player is simulated as idle. */
const IDLE_GRACE_TICKS = 5;
const STREAK_MEDALS = ["double-kill", "triple-kill", "rampage", "dominating"] as const;

const NO_KEYS: InputMessage["keys"] = {
  forward: false, backward: false, left: false, right: false, jump: false, sprint: false,
  crouch: false, firing: false, ads: false, reload: false, weaponSwitch: null, melee: false, ability: false,
};

/** Sends to one player, or to everyone in the room when `playerId` is null. */
export type Send = (playerId: string | null, message: Envelope) => void;

export interface MatchRoomOptions {
  id: string;
  name: string;
  code: string | null;
  map: MapConfig;
  config: NightfallConfig;
  botDifficulty: BotDifficulty;
  send: Send;
  random?: () => number;
}

/** One authoritative match. `tick()` is driven externally at the configured rate. */
export class MatchRoom {
  readonly id: string;
  readonly code: string | null;
  readonly players = new Map<string, PlayerEntity>();
  readonly maxPlayers: number;
  status: MatchStatus = "pregame";

  private readonly bots = new Map<string, BotController>();
  private readonly world: WorldGeometry;
  private readonly nav: NavGrid;
  private readonly mode: GameMode;
  private readonly config: NightfallConfig;
  private readonly random: () => number;
  private readonly dt: number;
  private readonly history = new Map<number, TargetPose[]>();
  private tickCount = 0;
  private phaseLeft: number;
  private firstBloodTaken = false;
  private nextBotId = 1;
  private lastCountdown = -1;

  constructor(private readonly options: MatchRoomOptions) {
    this.id = options.id;
    this.code = options.code;
    this.config = options.config;
    this.random = options.random ?? Math.random;
    this.dt = tickDeltaSeconds(this.config.movement);
    this.world = buildWorld(options.map);
    const { playerRadius, standHeight } = this.config.movement;
    this.nav = new NavGrid(this.world, options.map.navCellSize, playerRadius, standHeight);
    this.mode = new FreeForAll(this.config.match.scoreLimits.ffa);
    this.maxPlayers = this.code ? this.config.match.privateMaxPlayers : this.config.match.publicMaxPlayers;
    this.phaseLeft = this.config.match.preMatchCountdownSec;
  }

  get humanCount(): number {
    return this.players.size - this.bots.size;
  }

  get isFull(): boolean {
    return this.humanCount >= this.maxPlayers;
  }

  addHuman(id: string, username: string, classId: string, cosmetics?: EquippedCosmetics): void {
    this.addPlayer(id, username, false, classId, cosmetics);
    this.balanceBots();
    this.broadcastRoomState();
  }

  removePlayer(id: string): void {
    if (!this.players.delete(id)) return;
    this.balanceBots();
    this.broadcastRoomState();
  }

  handleInput(id: string, input: InputMessage): void {
    this.players.get(id)?.enqueue(input);
  }

  tick(): void {
    this.tickCount += 1;
    this.phaseLeft = Math.max(0, this.phaseLeft - this.dt);

    if (this.status === "live") {
      for (const [id, bot] of this.bots) {
        this.players.get(id)!.enqueue(bot.think(this.players.values(), this.dt, this.tickCount * this.dt * 1000));
      }
      for (const player of this.players.values()) this.processInputs(player);
      this.mode.onTick(this.players.values(), this.dt);
      if (this.phaseLeft <= 1e-9 || this.mode.checkWinCondition(this.players.values())) {
        this.enterPhase("postgame", this.config.match.mapVoteSec);
      }
    } else {
      for (const player of this.players.values()) this.discardInputs(player);
      if (this.phaseLeft <= 1e-9) {
        if (this.status === "pregame") this.startMatch();
        else this.enterPhase("pregame", this.config.match.preMatchCountdownSec);
      } else if (this.status === "pregame") {
        this.announceCountdown();
      }
    }

    this.recordHistory();
    this.options.send(null, { type: "snapshot", payload: this.snapshot() });
  }

  snapshot(): SnapshotMessage {
    return {
      tick: this.tickCount,
      timeRemainingSec: Math.ceil(this.phaseLeft - 1e-9),
      mode: "ffa",
      status: this.status,
      scoreboard: { red: 0, blue: 0 },
      hardpointZones: [],
      flags: null,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        isBot: p.isBot,
        classId: p.cls.id,
        team: null,
        position: p.physics.position,
        velocity: p.physics.velocity,
        yaw: p.look.yaw,
        pitch: p.look.pitch,
        grounded: p.physics.grounded,
        crouching: p.physics.crouching,
        weaponId: p.weapon.config.id,
        reloading: p.weapon.state.reloadLeft > 0,
        health: Math.ceil(p.health),
        ammoMag: p.weapon.state.mag,
        ammoReserve: p.weapon.state.reserve,
        alive: p.health > 0,
        lastProcessedInputSeq: p.lastProcessedSeq,
        score: p.score,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        headshots: p.headshots,
      })),
    };
  }

  roomState(): RoomState {
    return {
      roomId: this.id,
      name: this.options.name,
      mode: "ffa",
      mapId: this.options.map.id,
      isPrivate: this.code !== null,
      maxPlayers: this.maxPlayers,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        username: p.username,
        isHost: false,
        isBot: p.isBot,
        classId: p.cls.id,
        cosmetics: p.cosmetics,
        team: null,
        ready: true,
      })),
      countdownSec: this.status === "pregame" ? Math.ceil(this.phaseLeft) : null,
    };
  }

  // --- match phases ---

  private enterPhase(status: MatchStatus, seconds: number): void {
    this.status = status;
    this.phaseLeft = seconds;
    this.lastCountdown = -1;
  }

  private startMatch(): void {
    this.enterPhase("live", this.config.match.durationSec);
    this.firstBloodTaken = false;
    for (const player of this.players.values()) {
      player.resetStats();
      this.spawn(player);
    }
  }

  private announceCountdown(): void {
    const seconds = Math.ceil(this.phaseLeft);
    if (seconds === this.lastCountdown) return;
    this.lastCountdown = seconds;
    this.options.send(null, { type: "lobby", payload: { kind: "match-countdown", payload: { roomId: this.id, seconds } } });
  }

  // --- roster ---

  private addPlayer(id: string, username: string, isBot: boolean, classId: string, wanted?: Partial<EquippedCosmetics>): PlayerEntity {
    const cosmetics = resolveCosmetics(this.config.cosmetics, classId, wanted);
    const player = new PlayerEntity(id, username, isBot, this.config.classes[classId]!, cosmetics, this.config);
    this.players.set(id, player);
    this.mode.onPlayerJoin(player);
    this.spawn(player);
    return player;
  }

  /** Tops the match up to the fill target, dropping the lowest-score bot when humans join. */
  private balanceBots(): void {
    const { fillTarget, names } = this.config.bots;
    while (this.bots.size > 0 && this.players.size > Math.max(fillTarget, this.humanCount)) {
      const worst = [...this.bots.keys()].map((id) => this.players.get(id)!).sort((a, b) => a.score - b.score)[0]!;
      this.bots.delete(worst.id);
      this.players.delete(worst.id);
    }
    while (this.players.size < fillTarget && this.humanCount > 0) {
      const id = `bot-${this.nextBotId++}`;
      const used = new Set([...this.players.values()].map((p) => p.username));
      const free = names.filter((n) => !used.has(n));
      const name = free[Math.floor(this.random() * free.length)] ?? id;
      const any = <T>(items: T[]): T => items[Math.floor(this.random() * items.length)]!;
      const { heads, dyes } = this.config.cosmetics;
      const bot = this.addPlayer(id, name, true, any(this.config.rollout.classIds), { headId: any(heads).id, dyeId: any(dyes).id });
      this.bots.set(id, new BotController(bot, this.nav, this.world, this.config, this.options.botDifficulty, this.random));
    }
  }

  private broadcastRoomState(): void {
    this.options.send(null, { type: "lobby", payload: { kind: "room-state", payload: this.roomState() } });
  }

  private spawn(player: PlayerEntity): void {
    const enemies = [...this.players.values()].filter((p) => p !== player).map((p) => p.physics.position);
    player.spawn(chooseSpawn(this.options.map.spawnPoints.ffa, enemies, this.world, this.config, this.random));
    this.bots.get(player.id)?.reset();
  }

  // --- per-player simulation ---

  private processInputs(player: PlayerEntity): void {
    player.inputBudget = Math.min(player.inputBudget + 1, MAX_INPUT_BURST);
    if (player.queue.length === 0) {
      if (++player.idleTicks > IDLE_GRACE_TICKS) {
        this.simulate(player, { seq: player.lastProcessedSeq, timestampMs: 0, keys: NO_KEYS, look: { yaw: 0, pitch: 0 } });
      }
      return;
    }
    player.idleTicks = 0;
    while (player.inputBudget >= 1 && player.queue.length > 0) {
      player.inputBudget -= 1;
      this.simulate(player, player.queue.shift()!);
    }
  }

  private discardInputs(player: PlayerEntity): void {
    const last = player.queue.at(-1);
    if (last) player.lastProcessedSeq = last.seq;
    player.queue = [];
  }

  private simulate(player: PlayerEntity, input: InputMessage): void {
    const keys = sanitizeKeys(input.keys);
    player.lastProcessedSeq = input.seq;
    player.look = applyLook(player.look, input.look);
    if (keys.weaponSwitch !== null) player.switchWeapon(keys.weaponSwitch);

    const { config: weapon } = player.weapon;
    player.physics = stepPlayerMovement(
      player.physics,
      { ...keys, yaw: player.look.yaw },
      this.config.movement,
      this.world,
      movementContext(player.cls, weapon),
      this.dt,
    );

    const stepped = stepWeapon(player.weapon.state, keys, weapon, this.dt);
    player.weapon.state = stepped.state;
    player.meleeCooldown = Math.max(0, player.meleeCooldown - this.dt);

    if (stepped.shot && weapon.hitModel === "hitscan") {
      const targets = this.targetsFor(player, input.timestampMs);
      const result = resolveHitscan(
        player, weapon, stepped.state.adsProgress, targets, this.world, this.config, this.random,
      );
      this.applyShot(player, weapon.id, result, false);
    } else if (keys.melee && player.meleeCooldown === 0) {
      player.meleeCooldown = this.config.combat.meleeCooldownSec;
      const result = resolveMelee(player, this.targetsFor(player, input.timestampMs), this.world, this.config);
      this.applyShot(player, weapon.id, result, true);
    }
  }

  // --- lag compensation ---

  private recordHistory(): void {
    this.history.set(
      this.tickCount,
      [...this.players.values()].map((p) => ({
        id: p.id,
        position: { ...p.physics.position },
        crouching: p.physics.crouching,
      })),
    );
    const keep = Math.ceil(this.config.combat.maxRewindMs / 1000 / this.dt) + 2;
    this.history.delete(this.tickCount - keep);
  }

  /** Enemy poses at the time the shooter was seeing, bounded by maxRewindMs. */
  private targetsFor(shooter: PlayerEntity, seenAtMs: number): TargetPose[] {
    const tickMs = this.dt * 1000;
    const maxTicks = this.config.combat.maxRewindMs / tickMs;
    const seenTick = Math.min(Math.max(seenAtMs / tickMs, this.tickCount - maxTicks), this.tickCount);
    const base = Math.floor(seenTick);
    const blend = seenTick - base;
    const from = this.history.get(base);
    const to = this.history.get(base + 1);
    const poses: TargetPose[] = [];
    for (const p of this.players.values()) {
      if (p === shooter || p.health <= 0) continue;
      const now: TargetPose = { id: p.id, position: p.physics.position, crouching: p.physics.crouching };
      const a = from?.find((h) => h.id === p.id) ?? now;
      const b = to?.find((h) => h.id === p.id) ?? now;
      const lerp = (k: "x" | "y" | "z") => a.position[k] + (b.position[k] - a.position[k]) * blend;
      // A gap this large within one tick is a respawn, not movement.
      const jumped = Math.hypot(now.position.x - a.position.x, now.position.z - a.position.z) > 8;
      poses.push(jumped ? now : { id: p.id, crouching: a.crouching, position: { x: lerp("x"), y: lerp("y"), z: lerp("z") } });
    }
    return poses;
  }

  // --- damage and scoring ---

  private event(payload: EventMessage, to: string | null = null): void {
    this.options.send(to, { type: "event", payload });
  }

  private applyShot(attacker: PlayerEntity, weaponId: string, result: ShotResult, melee: boolean): void {
    this.event({
      kind: "shot",
      payload: { shooterId: attacker.id, weaponId, melee, origin: result.origin, impacts: result.impacts },
    });
    for (const hit of result.hits) {
      const victim = this.players.get(hit.targetId)!;
      const damage = Math.min(hit.damage, victim.health);
      victim.health -= damage;
      victim.recentDamage.push({ attackerId: attacker.id, amount: damage, atTick: this.tickCount });
      const payload = {
        targetId: victim.id,
        attackerId: attacker.id,
        damage: hit.damage,
        isHeadshot: hit.isHeadshot,
        distance: hit.distance,
      };
      for (const p of [attacker, victim]) if (!p.isBot) this.event({ kind: "damage", payload }, p.id);
      if (victim.health <= 1e-9) this.kill(attacker, victim, weaponId, hit.isHeadshot);
    }
  }

  private kill(killer: PlayerEntity, victim: PlayerEntity, weaponId: string, isHeadshot: boolean): void {
    const { combat } = this.config;
    const ticks = (seconds: number) => seconds / this.dt;
    killer.kills += 1;
    if (isHeadshot) killer.headshots += 1;
    victim.deaths += 1;
    victim.streak = 0;
    killer.streak = this.tickCount - killer.lastKillTick <= ticks(combat.killstreakWindowSec) ? killer.streak + 1 : 1;
    killer.lastKillTick = this.tickCount;
    this.mode.onScoreEvent({ type: "kill", killer, victim });

    const isFirstBlood = !this.firstBloodTaken;
    this.firstBloodTaken = true;
    const medal: KillEvent["medal"] =
      killer.streak >= 2 ? STREAK_MEDALS[Math.min(killer.streak - 2, STREAK_MEDALS.length - 1)]! : null;
    this.event({
      kind: "kill",
      payload: { killerId: killer.id, victimId: victim.id, weaponId, isHeadshot, isFirstBlood, medal, flagCarrierKill: false },
    });
    this.event({
      kind: "death",
      payload: { victimId: victim.id, killerId: killer.id, weaponId, position: { ...victim.physics.position }, isHeadshot },
    });
    for (const m of [medal, isHeadshot ? "headshot" as const : null, isFirstBlood ? "first-blood" as const : null]) {
      if (m) this.event({ kind: "medal", payload: { playerId: killer.id, medal: m } });
    }

    const dealt = new Map<string, number>();
    for (const d of victim.recentDamage) {
      if (d.attackerId === killer.id || this.tickCount - d.atTick > ticks(combat.assistWindowSec)) continue;
      dealt.set(d.attackerId, (dealt.get(d.attackerId) ?? 0) + d.amount);
    }
    for (const [id, amount] of dealt) {
      const helper = this.players.get(id);
      if (!helper || amount < combat.assistDamageThreshold) continue;
      helper.assists += 1;
      this.event({ kind: "assist", payload: { assistantId: id, killerId: killer.id, victimId: victim.id } });
    }

    this.spawn(victim); // respawnSec is 0: instant respawn
  }
}
