import type { NightfallConfig } from "@nightfall/config";
import type { BotDifficulty, InputMessage } from "@nightfall/protocol";
import {
  clamp,
  eyePosition,
  hasLineOfSight,
  lookDirection,
  magazineSize,
  playerHeight,
  type Vec3,
} from "@nightfall/shared";
import type { BotGoal, GameMode } from "../modes/GameMode";
import type { Arena } from "../rooms/arena";
import type { PlayerEntity } from "../simulation/PlayerEntity";

const DEG = Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Drives one bot by producing the same input messages a client would send, so
 * bots go through exactly the same validation and simulation as humans.
 */
export class BotController {
  private seq = 0;
  private path: Vec3[] = [];
  private enemies: PlayerEntity[] = [];
  /** Goal the current path leads to; null while roaming. */
  private goal: BotGoal | null = null;
  private targetId: string | null = null;
  private seenForMs = 0;
  private strafe = 1;
  private strafeLeft = 0;
  private aimError = { yaw: 0, pitch: 0 };
  private aimErrorLeft = 0;
  private triggerDown = false;
  private stuckTicks = 0;
  private lastPosition: Vec3 | null = null;

  constructor(
    private readonly self: PlayerEntity,
    private readonly config: NightfallConfig,
    private readonly difficulty: BotDifficulty,
    private readonly random: () => number,
  ) {}

  /** Forget navigation and target state after a respawn. */
  reset(): void {
    this.path = [];
    this.goal = null;
    this.targetId = null;
    this.seenForMs = 0;
    this.lastPosition = null;
  }

  think(players: readonly PlayerEntity[], dt: number, timestampMs: number, arena: Arena, mode: GameMode): InputMessage {
    const skill = this.config.bots.difficulties[this.difficulty];
    const target = this.pickTarget(players, arena);
    const goal = mode.botGoal(this.self);
    this.enemies = players.filter((p) => p !== this.self && (p.team === null || p.team !== this.self.team));
    if (target?.id !== this.targetId) {
      this.targetId = target?.id ?? null;
      this.seenForMs = 0;
    } else if (target) {
      this.seenForMs += dt * 1000;
    }

    const keys: InputMessage["keys"] = {
      forward: false, backward: false, left: false, right: false, jump: false, sprint: false,
      crouch: false, firing: false, ads: false, reload: false, weaponSwitch: null, melee: false, ability: false,
    };
    const { config: weapon, state } = this.self.weapon;
    const secondary = this.self.weapons[1];
    if (state.mag + state.reserve === 0 && secondary && this.self.activeSlot === 0) keys.weaponSwitch = 1;

    let aim: { yaw: number; pitch: number };
    if (target) {
      aim = this.aimAt(target, skill.aimErrorDeg, dt);
      const distance = this.distanceTo(target.physics.position);
      this.strafeLeft -= dt;
      if (this.strafeLeft <= 0) {
        this.strafe = this.random() < 0.5 ? -1 : 1;
        this.strafeLeft = skill.strafeChangeSec * (0.5 + this.random());
      }
      keys.left = this.strafe < 0;
      keys.right = this.strafe > 0;
      const retreating = this.self.health < this.self.cls.hp * this.config.bots.retreatBelowHealthRatio;
      keys.forward = !retreating && distance > weapon.range * 0.6;
      keys.backward = retreating;
      if (goal?.urgent) {
        const next = this.nextWaypoint(goal, arena);
        if (next) this.walkToward(next, keys);
      } else {
        this.path = [];
      }

      const off = Math.abs(wrap(aim.yaw - this.self.look.yaw)) + Math.abs(aim.pitch - this.self.look.pitch);
      const ready = this.seenForMs >= skill.reactionMs && off < 8 * DEG && state.reloadLeft === 0;
      // Semi-automatic weapons need the trigger released between shots.
      this.triggerDown = ready && (weapon.fireMode === "auto" || !this.triggerDown);
      keys.firing = this.triggerDown;
      keys.melee = distance < this.config.combat.meleeRange && this.seenForMs >= skill.reactionMs;
    } else {
      this.triggerDown = false;
      aim = this.followPath(keys, goal, arena);
      keys.reload = state.mag < magazineSize(weapon) * this.config.bots.reloadBelowRatio;
    }

    const maxTurn = skill.turnRateDeg * DEG * dt;
    return {
      seq: ++this.seq,
      timestampMs,
      keys,
      look: {
        yaw: clamp(wrap(aim.yaw - this.self.look.yaw), -maxTurn, maxTurn),
        pitch: clamp(aim.pitch - this.self.look.pitch, -maxTurn, maxTurn),
      },
    };
  }

  private eye(player: PlayerEntity): Vec3 {
    return eyePosition(player.physics.position, player.physics.crouching, this.config.movement, this.config.combat);
  }

  private distanceTo(p: Vec3): number {
    const s = this.self.physics.position;
    return Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z);
  }

  /** Visible enemies scored by distance and remaining health; sticky on the current target. */
  private pickTarget(players: Iterable<PlayerEntity>, { world }: Arena): PlayerEntity | null {
    const eye = this.eye(this.self);
    const facing = lookDirection(this.self.look);
    const cosCone = Math.cos((this.config.bots.visionConeDeg / 2) * DEG);
    let best: PlayerEntity | null = null;
    let bestScore = Infinity;
    for (const p of players) {
      if (p === this.self || (p.team !== null && p.team === this.self.team)) continue;
      const distance = this.distanceTo(p.physics.position);
      if (distance > this.config.bots.visionRange) continue;
      const to = this.eye(p);
      const v = { x: to.x - eye.x, y: to.y - eye.y, z: to.z - eye.z };
      const len = Math.hypot(v.x, v.y, v.z) || 1;
      const dot = (v.x * facing.x + v.y * facing.y + v.z * facing.z) / len;
      if (dot < cosCone && p.id !== this.targetId) continue;
      if (!hasLineOfSight(world, eye, to)) continue;
      const score = distance + (p.health / p.cls.hp) * 10 - (p.id === this.targetId ? 8 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  private aimAt(target: PlayerEntity, errorDeg: number, dt: number) {
    this.aimErrorLeft -= dt;
    if (this.aimErrorLeft <= 0) {
      const r = errorDeg * DEG * Math.sqrt(this.random());
      const a = this.random() * Math.PI * 2;
      this.aimError = { yaw: r * Math.cos(a), pitch: r * Math.sin(a) };
      this.aimErrorLeft = 0.25;
    }
    const eye = this.eye(this.self);
    const p = target.physics.position;
    const chest = p.y + playerHeight(this.config.movement, target.physics.crouching) * 0.65;
    const dx = p.x - eye.x;
    const dz = p.z - eye.z;
    return {
      yaw: Math.atan2(-dx, -dz) + this.aimError.yaw,
      pitch: Math.atan2(chest - eye.y, Math.hypot(dx, dz)) + this.aimError.pitch,
    };
  }

  /** Next point on the way to the goal, planning a new path when needed. */
  private nextWaypoint(goal: BotGoal | null, { nav }: Arena): Vec3 | null {
    const pos = this.self.physics.position;
    const moved = this.lastPosition ? Math.hypot(pos.x - this.lastPosition.x, pos.z - this.lastPosition.z) : 1;
    this.lastPosition = { ...pos };
    this.stuckTicks = moved < 0.02 && this.path.length > 0 ? this.stuckTicks + 1 : 0;
    const goalMoved = goal && this.goal ? Math.hypot(goal.at.x - this.goal.at.x, goal.at.z - this.goal.at.z) > 2 : goal !== this.goal;
    if (this.stuckTicks > 10 || goalMoved) {
      this.path = [];
      this.stuckTicks = 0;
    }
    if (this.path.length === 0) {
      this.goal = goal && { ...goal, at: { ...goal.at } };
      this.path = nav.findPath(pos, goal ? this.pointNear(goal) : this.roamPoint(nav));
    }
    while (this.path[0] && Math.hypot(this.path[0].x - pos.x, this.path[0].z - pos.z) < 0.45) this.path.shift();
    return this.path[0] ?? null;
  }

  /** Without an objective a bot mostly looks for a fight, and sometimes just wanders. */
  private roamPoint(nav: Arena["nav"]): Vec3 {
    const enemy = this.enemies[Math.floor(this.random() * this.enemies.length)];
    if (!enemy || this.random() >= this.config.bots.huntChance) return nav.randomPoint(this.random);
    return this.pointNear({ at: enemy.physics.position, radius: 6, urgent: false });
  }

  private pointNear({ at, radius }: BotGoal): Vec3 {
    const r = radius * Math.sqrt(this.random());
    const a = this.random() * Math.PI * 2;
    return { x: at.x + Math.cos(a) * r, y: at.y, z: at.z + Math.sin(a) * r };
  }

  /** Presses the movement keys that lead toward a point without turning. */
  private walkToward(to: Vec3, keys: InputMessage["keys"]): void {
    const pos = this.self.physics.position;
    const off = wrap(Math.atan2(-(to.x - pos.x), -(to.z - pos.z)) - this.self.look.yaw);
    keys.forward = Math.cos(off) > 0.38;
    keys.backward = Math.cos(off) < -0.38;
    keys.left = Math.sin(off) > 0.38;
    keys.right = Math.sin(off) < -0.38;
  }

  private followPath(keys: InputMessage["keys"], goal: BotGoal | null, arena: Arena) {
    const pos = this.self.physics.position;
    const next = this.nextWaypoint(goal, arena);
    if (!next) return { yaw: this.self.look.yaw, pitch: 0 };
    const yaw = Math.atan2(-(next.x - pos.x), -(next.z - pos.z));
    // Turn first when facing well away, so the bot does not run into walls.
    keys.forward = Math.abs(wrap(yaw - this.self.look.yaw)) < 25 * DEG;
    return { yaw, pitch: 0 };
  }
}
