import type { NightfallConfig, WeaponConfig } from "@nightfall/config";
import type { ClassConfig, EquippedCosmetics } from "@nightfall/protocol";
import type { InputMessage } from "@nightfall/protocol";
import {
  applyLook,
  createWeaponState,
  holsterWeapon,
  type Look,
  type PlayerPhysicsState,
  type WeaponState,
} from "@nightfall/shared";

/** Unprocessed inputs beyond this are merged so a stalled client cannot bank time. */
const MAX_QUEUE = 20;

export interface DamageRecord {
  attackerId: string;
  amount: number;
  atTick: number;
}

export interface WeaponSlot {
  config: WeaponConfig;
  state: WeaponState;
}

export type TeamId = "red" | "blue";

/** Authoritative state of one human or bot player in a match. */
export class PlayerEntity {
  physics: PlayerPhysicsState = {
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    grounded: true,
    crouching: false,
  };
  /** Null in modes without teams. */
  team: TeamId | null = null;
  look: Look = { yaw: 0, pitch: 0 };
  health: number;
  weapons: WeaponSlot[] = [];
  activeSlot = 0;
  meleeCooldown = 0;

  queue: InputMessage[] = [];
  /** Inputs this player may still simulate; refilled by one each tick. */
  inputBudget = 1;
  idleTicks = 0;
  lastProcessedSeq = 0;

  kills = 0;
  deaths = 0;
  assists = 0;
  headshots = 0;
  score = 0;
  streak = 0;
  lastKillTick = -Infinity;
  recentDamage: DamageRecord[] = [];

  constructor(
    readonly id: string,
    readonly username: string,
    readonly isBot: boolean,
    readonly cls: ClassConfig,
    readonly cosmetics: EquippedCosmetics,
    private readonly config: NightfallConfig,
  ) {
    this.health = cls.hp;
    this.resetLoadout();
  }

  get weapon(): WeaponSlot {
    return this.weapons[this.activeSlot]!;
  }

  enqueue(input: InputMessage): void {
    const last = this.queue.at(-1);
    if (input.seq <= (last?.seq ?? this.lastProcessedSeq)) return;
    if (last && this.queue.length >= MAX_QUEUE) {
      // Keep the mouse movement so the player's aim does not drift.
      last.seq = input.seq;
      last.look = applyLook(last.look, input.look);
      return;
    }
    this.queue.push(input);
  }

  switchWeapon(slot: number): void {
    if (slot === this.activeSlot || !this.weapons[slot]) return;
    this.weapon.state = holsterWeapon(this.weapon.state);
    this.activeSlot = slot;
  }

  spawn(at: { x: number; y: number; z: number; yaw: number }): void {
    this.physics = {
      position: { x: at.x, y: at.y, z: at.z },
      velocity: { x: 0, y: 0, z: 0 },
      grounded: true,
      crouching: false,
    };
    this.look = { yaw: at.yaw, pitch: 0 };
    this.health = this.cls.hp;
    this.recentDamage = [];
    this.resetLoadout();
  }

  resetStats(): void {
    this.kills = this.deaths = this.assists = this.headshots = this.score = this.streak = 0;
    this.lastKillTick = -Infinity;
  }

  private resetLoadout(): void {
    const ids = [this.cls.primaryWeapon, this.cls.secondaryWeapon].filter((id) => id !== null);
    this.weapons = ids.map((id) => {
      const weapon = this.config.weapons[id]!;
      return { config: weapon, state: createWeaponState(weapon) };
    });
    this.activeSlot = 0;
    this.meleeCooldown = 0;
  }
}
