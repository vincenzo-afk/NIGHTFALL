import * as THREE from "three";
import type { EquippedCosmetics, SnapshotPlayer } from "@nightfall/protocol";
import { config } from "../config";
import { buildCharacter, type CharacterRig } from "../procedural/characters";
import { TEAM_COLOR, type TeamId } from "../state/store";
import { distantVersion } from "../procedural/geometry";
import { ANKLE, HIP_HEIGHT, SHIN, THIGH } from "../procedural/characters/humanoid";
import { farWeaponMesh, muzzleOffset, weaponMesh } from "../procedural/weapons/weaponMeshes";

function nameplate(text: string, color: string, throughWalls: boolean): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "600 28px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(0,0,0,.75)";
  ctx.fillStyle = color;
  ctx.strokeText(text, 128, 34);
  ctx.fillText(text, 128, 34);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, depthTest: !throughWalls }));
  sprite.scale.set(1.3, 0.24, 1);
  return sprite;
}

/** Everything the body animation needs; a subset of a snapshot player. */
export type BodyPose = Pick<SnapshotPlayer, "weaponId" | "position" | "velocity" | "yaw" | "pitch" | "grounded" | "crouching">;

const STEP_LENGTH = 0.36;
const STEP_LIFT = 0.13;
/** Grid a distant gun snaps to, in meters. */
const FAR_GUN_CELL = 0.035;

/** Another player's (or the menu preview's) animated body. */
export class RemotePlayer {
  readonly root: THREE.Group;
  private readonly rig: CharacterRig;
  private readonly plate: THREE.Sprite | null;
  private weaponId = "";
  private gun: THREE.Mesh | null = null;
  private gunNear: THREE.BufferGeometry | null = null;
  private far = false;
  private phase = 0;
  private time = Math.random() * 10;
  private crouch = 0;
  private air = 0;
  private moveForward = 0;
  private moveRight = 0;

  constructor(
    readonly classId: string,
    readonly cosmetics: EquippedCosmetics,
    label: string | null,
    private readonly closeUp = false,
    readonly team: TeamId | null = null,
    /** Teammates' names show through walls. */
    friendly = false,
  ) {
    this.rig = buildCharacter(classId, cosmetics, team);
    this.root = this.rig.root;
    this.plate = label ? nameplate(label, team ? TEAM_COLOR[team].light : "#fff", friendly) : null;
    if (this.plate) this.root.add(this.plate);
  }

  /** Switches to the lighter model for players far from the camera. */
  setFar(far: boolean): void {
    if (far === this.far) return;
    this.far = far;
    this.rig.setFar(far);
    this.showGun();
  }

  private setWeapon(id: string): void {
    if (id === this.weaponId) return;
    this.weaponId = id;
    const { primarySkinId, secondarySkinId } = this.cosmetics;
    const skin = config.weapons[id]?.slot === "secondary" ? secondarySkinId : primarySkinId;
    this.rig.hands.clear();
    if (this.closeUp) {
      this.rig.hands.add(weaponMesh(id, skin));
      return;
    }
    this.gun = farWeaponMesh(id, skin);
    this.gunNear = this.gun.geometry;
    this.rig.hands.add(this.gun);
    this.showGun();
  }

  private showGun(): void {
    if (this.gun && this.gunNear) this.gun.geometry = this.far ? distantVersion(this.gunNear, FAR_GUN_CELL) : this.gunNear;
  }

  update(p: BodyPose, dt: number): void {
    this.setWeapon(p.weaponId);
    this.root.position.set(p.position.x, p.position.y, p.position.z);
    this.root.rotation.y = p.yaw;
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    this.time += dt;
    this.crouch += ((p.crouching ? 1 : 0) - this.crouch) * ease(14);
    this.air += ((p.grounded ? 0 : 1) - this.air) * ease(12);

    // Velocity in body space, so feet step the way the player actually moves.
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    const full = config.movement.baseSpeed;
    const forward = (-p.velocity.x * sin - p.velocity.z * cos) / full;
    const right = (p.velocity.x * cos - p.velocity.z * sin) / full;
    this.moveForward += (forward - this.moveForward) * ease(12);
    this.moveRight += (right - this.moveRight) * ease(12);
    const pace = Math.min(1.5, Math.hypot(this.moveForward, this.moveRight));
    this.phase += pace * full * dt * 2;

    const { legs, torso, head, hands } = this.rig;
    const bob = Math.abs(Math.sin(this.phase)) * 0.035 * Math.min(pace, 1) * (1 - this.air);
    const breath = Math.sin(this.time * 1.7) * 0.004;
    const hip = HIP_HEIGHT - 0.012 - bob - this.crouch * 0.62;
    torso.position.y = hip + breath;
    legs.forEach((leg, i) => {
      const side = i === 0 ? -1 : 1;
      const phase = this.phase + i * Math.PI;
      const reach = Math.sin(phase) * STEP_LENGTH;
      const lift = Math.max(0, Math.cos(phase)) * STEP_LIFT * Math.min(pace, 1);
      // Crouched, one knee is up and the other rests near the ground.
      const stance = this.crouch * (i === 0 ? 0.2 : -0.02);
      const ahead = reach * this.moveForward + stance;
      const aside = reach * this.moveRight + side * 0.02;
      const drop = hip - ANKLE - lift - this.air * (i === 0 ? 0.3 : 0.14);

      const distance = Math.min(Math.hypot(ahead, drop), THIGH + SHIN - 1e-3);
      const knee = Math.acos((THIGH ** 2 + SHIN ** 2 - distance ** 2) / (2 * THIGH * SHIN));
      const lead = Math.acos((THIGH ** 2 + distance ** 2 - SHIN ** 2) / (2 * THIGH * distance));
      const thigh = Math.atan2(ahead, drop) + lead;
      leg.thigh.position.y = hip;
      leg.thigh.rotation.set(thigh, 0, Math.atan2(aside, drop), "ZXY");
      leg.shin.rotation.x = knee - Math.PI;
      // Keep the sole level, with a little toe-off while the foot is in the air.
      leg.foot.rotation.x = Math.PI - knee - thigh - (lift / STEP_LIFT) * 0.35 - this.air * 0.4;
    });

    const lean = -Math.min(0.16, Math.max(-0.08, this.moveForward * 0.11));
    torso.rotation.set(p.pitch * 0.75 - this.crouch * 0.32 + lean, 0, -this.moveRight * 0.05);
    head.rotation.x = p.pitch * 0.25 + this.crouch * 0.32 - lean;
    // Keep the gun pointing where the player looks while the body leans.
    hands.rotation.x = head.rotation.x;
    hands.position.y = 0.36 + breath;
    if (this.plate) this.plate.position.y = 2.05 - this.crouch * 0.75;
  }

  muzzle(target: THREE.Vector3): THREE.Vector3 {
    return this.rig.hands.localToWorld(target.set(0, 0, -muzzleOffset(this.weaponId)));
  }

  /** Body and weapon geometry are shared between players, so only the name plate is freed. */
  dispose(): void {
    this.root.removeFromParent();
    this.plate?.material.map?.dispose();
    this.plate?.material.dispose();
  }
}
