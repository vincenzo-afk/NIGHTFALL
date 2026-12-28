import type { NightfallConfig } from "@nightfall/config";
import type {
  BotDifficulty,
  Envelope,
  EquippedCosmetics,
  EventMessage,
  GameMode as GameModeId,
  InputMessage,
  KillEvent,
  MapConfig,
  MatchStatus,
  RoomState,
  SnapshotMessage,
  VoteMapId,
} from "@nightfall/protocol";
import {
  applyLook,
  movementContext,
  resolveCosmetics,
  sanitizeKeys,
  stepPlayerMovement,
  stepWeapon,
  tickDeltaSeconds,
  type Vec3,
} from "@nightfall/shared";
import { BotController } from "../bots/BotController";
import { createMode } from "../modes";
import type { GameMode } from "../modes/GameMode";
import { resolveHitscan, resolveMelee, type ShotResult, type TargetPose } from "../simulation/HitResolver";
import { PlayerEntity, type TeamId } from "../simulation/PlayerEntity";
import { chooseSpawn } from "../simulation/spawn";
import { arenaFor, type Arena } from "./arena";
import { MapVote } from "./MapVote";
import { botsNeeded, countTeams, TEAMS, teamForHuman } from "./teams";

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
  /** Map of the first match; later ones are voted on. */
  map: MapConfig;
  mode?: GameModeId;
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
  private arena: Arena;
  private mode: GameMode;
  private vote: MapVote | null = null;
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
    this.arena = arenaFor(options.map, this.config);
    this.mode = this.newMode();
    this.maxPlayers = this.code ? this.config.match.privateMaxPlayers : this.config.match.publicMaxPlayers;
    this.phaseLeft = this.config.match.preMatchCountdownSec;
  }

  get modeId(): GameModeId {
    return this.options.mode ?? "ffa";
  }

  get mapId(): string {
    return this.arena.map.id;
  }

  private newMode(): GameMode {
    return createMode(this.modeId, {
      config: this.config,
      map: this.arena.map,
      world: this.arena.world,
      emit: (payload) => this.event({ kind: "objective", payload }),
    });
  }

  get humanCount(): number {
    return this.players.size - this.bots.size;
  }

  get isFull(): boolean {
    return this.humanCount >= this.maxPlayers;
  }

  addHuman(id: string, username: string, classId: string, cosmetics?: EquippedCosmetics): void {
    const team = this.mode.teams ? teamForHuman(this.players.values()) : null;
    this.addPlayer(id, username, false, team, classId, cosmetics);
    this.balanceBots();
    this.broadcastRoomState();
  }

  removePlayer(id: string): void {
    if (!this.dropPlayer(id)) return;
    if (this.vote) {
      this.vote.remove(id);
      this.broadcastTally();
    }
    this.balanceBots();
    this.broadcastRoomState();
  }

  /** Votes for the next map; ignored outside the post-match vote. */
  castVote(id: string, mapId: VoteMapId): void {
    if (!this.vote || !this.players.has(id) || !this.vote.cast(id, mapId)) return;
    this.broadcastTally();
    // Nobody is left to wait for once every human has voted.
    if (this.vote.size >= this.humanCount) this.phaseLeft = Math.min(this.phaseLeft, this.config.match.mapVoteSettledSec);
  }

  handleInput(id: string, input: InputMessage): void {
    this.players.get(id)?.enqueue(input);
  }

  tick(): void {
    this.tickCount += 1;
    this.phaseLeft = Math.max(0, this.phaseLeft - this.dt);

    if (this.status === "live") {
      const everyone = [...this.players.values()];
      for (const [id, bot] of this.bots) {
        this.players.get(id)!.enqueue(bot.think(everyone, this.dt, this.tickCount * this.dt * 1000, this.arena, this.mode));
      }
      for (const player of this.players.values()) this.processInputs(player);
      this.mode.onTick(this.players.values(), this.dt);
      if (this.phaseLeft <= 1e-9 || this.mode.checkWinCondition(this.players.values())) {
        this.enterPhase("postgame", this.config.match.mapVoteSec);
        this.vote = new MapVote(this.config.rollout.mapIds as VoteMapId[]);
        this.broadcastTally();
      }
    } else {
      for (const player of this.players.values()) this.discardInputs(player);
      if (this.phaseLeft <= 1e-9) {
        if (this.status === "pregame") this.startMatch();
        else this.nextMap();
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
      mode: this.modeId,
      status: this.status,
      scoreboard: this.mode.scoreboard(),
      hardpointZones: this.mode.hardpointZones(),
      flags: this.mode.flags(),
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        isBot: p.isBot,
        classId: p.cls.id,
        team: p.team,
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
      mode: this.modeId,
      mapId: this.mapId,
      isPrivate: this.code !== null,
      maxPlayers: this.maxPlayers,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        username: p.username,
        isHost: false,
        isBot: p.isBot,
        classId: p.cls.id,
        cosmetics: p.cosmetics,
        team: p.team,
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
    this.mode = this.newMode();
    for (const player of this.players.values()) {
      player.resetStats();
      this.spawn(player);
    }
  }

  /** Closes the vote and moves everyone to the winning map. */
  private nextMap(): void {
    if (this.vote) {
      const counts = this.vote.counts();
      const winner = this.vote.winner(this.random);
      this.vote = null;
      this.options.send(null, { type: "lobby", payload: { kind: "map-vote-result", payload: { roomId: this.id, counts, winner } } });
      this.arena = arenaFor(this.config.maps[winner]!, this.config);
    }
    this.enterPhase("pregame", this.config.match.preMatchCountdownSec);
    this.mode = this.newMode();
    this.history.clear();
    for (const player of this.players.values()) this.spawn(player);
    this.broadcastRoomState();
  }

  private broadcastTally(): void {
    if (!this.vote) return;
    this.options.send(null, {
      type: "lobby",
      payload: { kind: "map-vote-tally", payload: { roomId: this.id, counts: this.vote.counts() } },
    });
  }

  private announceCountdown(): void {
    const seconds = Math.ceil(this.phaseLeft);
    if (seconds === this.lastCountdown) return;
    this.lastCountdown = seconds;
    this.options.send(null, { type: "lobby", payload: { kind: "match-countdown", payload: { roomId: this.id, seconds } } });
  }

  // --- roster ---

  private addPlayer(id: string, username: string, isBot: boolean, team: TeamId | null, classId: string, wanted?: Partial<EquippedCosmetics>): PlayerEntity {
    const cosmetics = resolveCosmetics(this.config.cosmetics, classId, wanted);
    const player = new PlayerEntity(id, username, isBot, this.config.classes[classId]!, cosmetics, this.config);
    player.team = team;
    this.players.set(id, player);
    this.mode.onPlayerJoin(player);
    this.spawn(player);
    return player;
  }

  private dropPlayer(id: string): boolean {
    const player = this.players.get(id);
    if (!player) return false;
    this.mode.onPlayerLeave(player);
    this.players.delete(id);
    this.bots.delete(id);
    return true;
  }

  /** Adds or drops bots (lowest score first) to reach the fill target, evenly per team. */
  private balanceBots(): void {
    const { fillTarget, teamFillTarget } = this.config.bots;
    if (!this.mode.teams) {
      this.setBots(null, this.humanCount > 0 ? Math.max(0, fillTarget - this.humanCount) : 0);
      return;
    }
    const { red, blue } = countTeams(this.players.values());
    const needed = botsNeeded({ red: red.humans, blue: blue.humans }, teamFillTarget, this.maxPlayers);
    for (const team of TEAMS) this.setBots(team, needed[team]);
  }

  private setBots(team: TeamId | null, count: number): void {
    const current = [...this.players.values()].filter((p) => p.isBot && p.team === team).sort((a, b) => a.score - b.score);
    for (const bot of current.slice(0, Math.max(0, current.length - count))) this.dropPlayer(bot.id);
    for (let i = current.length; i < count; i++) this.addBot(team);
  }

  private addBot(team: TeamId | null): void {
    const id = `bot-${this.nextBotId++}`;
    const used = new Set([...this.players.values()].map((p) => p.username));
    const free = this.config.bots.names.filter((n) => !used.has(n));
    const name = free[Math.floor(this.random() * free.length)] ?? id;
    const any = <T>(items: T[]): T => items[Math.floor(this.random() * items.length)]!;
    const { heads, dyes } = this.config.cosmetics;
    const bot = this.addPlayer(id, name, true, team, any(this.config.rollout.classIds), { headId: any(heads).id, dyeId: any(dyes).id });
    this.bots.set(id, new BotController(bot, this.config, this.options.botDifficulty, this.random));
  }

  private broadcastRoomState(): void {
    this.options.send(null, { type: "lobby", payload: { kind: "room-state", payload: this.roomState() } });
  }

  private spawn(player: PlayerEntity): void {
    const enemies = [...this.players.values()].filter((p) => this.areEnemies(player, p)).map((p) => p.physics.position);
    const { map, world } = this.arena;
    player.spawn(chooseSpawn(map.spawnPoints[player.team ?? "ffa"], enemies, world, this.config, this.random));
    this.bots.get(player.id)?.reset();
  }

  private areEnemies(a: PlayerEntity, b: PlayerEntity): boolean {
    return a !== b && (a.team === null || a.team !== b.team);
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
      this.arena.world,
      { ...movementContext(player.cls, weapon), neighbours: this.othersNear(player) },
      this.dt,
    );

    const stepped = stepWeapon(player.weapon.state, keys, weapon, this.dt);
    player.weapon.state = stepped.state;
    player.meleeCooldown = Math.max(0, player.meleeCooldown - this.dt);

    if (stepped.shot && weapon.hitModel === "hitscan") {
      const targets = this.targetsFor(player, input.timestampMs);
      const result = resolveHitscan(
        player, weapon, stepped.state.adsProgress, targets, this.arena.world, this.config, this.random,
      );
      this.applyShot(player, weapon.id, result, false);
    } else if (keys.melee && player.meleeCooldown === 0) {
      player.meleeCooldown = this.config.combat.meleeCooldownSec;
      const result = resolveMelee(player, this.targetsFor(player, input.timestampMs), this.arena.world, this.config);
      this.applyShot(player, weapon.id, result, true);
    }
  }

  private othersNear(player: PlayerEntity): Vec3[] {
    const others: Vec3[] = [];
    for (const p of this.players.values()) if (p !== player && p.health > 0) others.push(p.physics.position);
    return others;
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
      if (!this.areEnemies(shooter, p) || p.health <= 0) continue; // no friendly fire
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
    const flagCarrierKill = this.mode.isFlagCarrier(victim);
    this.mode.onScoreEvent({ type: "kill", killer, victim });

    const isFirstBlood = !this.firstBloodTaken;
    this.firstBloodTaken = true;
    const medal: KillEvent["medal"] =
      killer.streak >= 2 ? STREAK_MEDALS[Math.min(killer.streak - 2, STREAK_MEDALS.length - 1)]! : null;
    this.event({
      kind: "kill",
      payload: { killerId: killer.id, victimId: victim.id, weaponId, isHeadshot, isFirstBlood, medal, flagCarrierKill },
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
