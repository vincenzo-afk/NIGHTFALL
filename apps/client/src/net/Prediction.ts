import type { ClassConfig, InputMessage, RecoilStep, SnapshotPlayer, WeaponConfig } from "@nightfall/protocol";
import {
  applyLook,
  createWeaponState,
  holsterWeapon,
  movementContext,
  stepPlayerMovement,
  stepWeapon,
  tickDeltaSeconds,
  type Look,
  type PlayerPhysicsState,
  type Vec3,
  type WeaponState,
  type WorldGeometry,
} from "@nightfall/shared";
import { config } from "../config";

const DT = tickDeltaSeconds(config.movement);
/** Corrections larger than this are respawns or teleports and are not smoothed. */
const SNAP_DISTANCE = 3;

/**
 * Local player simulation: applies each input immediately with the same shared
 * code the server runs, then rewinds and replays when a snapshot arrives.
 */
export class Prediction {
  physics: PlayerPhysicsState;
  previous: Vec3;
  look: Look;
  slot = 0;
  /** Other living players, who block the way; refreshed from every snapshot. */
  neighbours: Vec3[] = [];
  /** Visual offset left over from the last correction; decays to zero. */
  readonly error: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly weapons: { config: WeaponConfig; state: WeaponState }[];
  /** Unacknowledged inputs with the weapon each was made with, which affects speed. */
  private pending: { input: InputMessage; weapon: WeaponConfig }[] = [];

  constructor(
    private readonly cls: ClassConfig,
    private readonly world: WorldGeometry,
    start: SnapshotPlayer,
  ) {
    this.physics = Prediction.physicsOf(start);
    this.previous = { ...start.position };
    this.look = { yaw: start.yaw, pitch: start.pitch };
    this.weapons = [cls.primaryWeapon, cls.secondaryWeapon]
      .filter((id) => id !== null)
      .map((id) => ({ config: config.weapons[id]!, state: createWeaponState(config.weapons[id]!) }));
  }

  get weapon() {
    return this.weapons[this.slot]!;
  }

  get weaponCount(): number {
    return this.weapons.length;
  }

  /** Applies one input; returns the recoil step when it fired a shot. */
  apply(input: InputMessage): RecoilStep | null {
    this.previous = this.physics.position;
    const slot = input.keys.weaponSwitch;
    if (slot !== null && slot !== this.slot && this.weapons[slot]) {
      this.weapon.state = holsterWeapon(this.weapon.state);
      this.slot = slot;
    }
    this.pending.push({ input, weapon: this.weapon.config });
    this.move(input, this.weapon.config);
    const { state, shot } = stepWeapon(this.weapon.state, input.keys, this.weapon.config, DT);
    this.weapon.state = state;
    return shot;
  }

  reconcile(server: SnapshotPlayer): void {
    this.pending = this.pending.filter((p) => p.input.seq > server.lastProcessedInputSeq);
    const before = this.physics.position;
    this.physics = Prediction.physicsOf(server);
    this.look = { yaw: server.yaw, pitch: server.pitch };
    for (const p of this.pending) this.move(p.input, p.weapon);

    const now = this.physics.position;
    const d = { x: before.x - now.x, y: before.y - now.y, z: before.z - now.z };
    if (Math.hypot(d.x, d.y, d.z) > SNAP_DISTANCE) {
      this.previous = { ...now };
      this.error.x = this.error.y = this.error.z = 0;
    } else {
      this.previous = { x: this.previous.x - d.x, y: this.previous.y - d.y, z: this.previous.z - d.z };
      this.error.x += d.x;
      this.error.y += d.y;
      this.error.z += d.z;
    }

    // Adopt server ammo once nothing in flight could still change it.
    const { state, config: weapon } = this.weapon;
    const quiet = !this.pending.some(
      ({ input: { keys } }) => keys.firing || keys.reload || keys.weaponSwitch !== null,
    );
    if (quiet && server.weaponId === weapon.id && !server.reloading && state.reloadLeft === 0) {
      state.mag = server.ammoMag;
      state.reserve = server.ammoReserve;
    }
  }

  /** The server just respawned us: fresh loadout. */
  respawn(): void {
    for (const w of this.weapons) w.state = createWeaponState(w.config);
    this.slot = 0;
  }

  /** Drops unacknowledged inputs (used while the match is not live). */
  clearPending(): void {
    this.pending = [];
  }

  decayError(dt: number): void {
    const k = Math.exp(-dt * 12);
    this.error.x *= k;
    this.error.y *= k;
    this.error.z *= k;
  }

  private move(input: InputMessage, weapon: WeaponConfig): void {
    this.look = applyLook(this.look, input.look);
    this.physics = stepPlayerMovement(
      this.physics,
      { ...input.keys, yaw: this.look.yaw },
      config.movement,
      this.world,
      { ...movementContext(this.cls, weapon), neighbours: this.neighbours },
      DT,
    );
  }

  private static physicsOf(p: SnapshotPlayer): PlayerPhysicsState {
    return { position: { ...p.position }, velocity: { ...p.velocity }, grounded: p.grounded, crouching: p.crouching };
  }
}
