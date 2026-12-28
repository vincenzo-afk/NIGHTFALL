import * as THREE from "three";
import type { WeaponConfig } from "@nightfall/protocol";
import { config } from "../config";
import { VIEWMODEL_LAYER } from "../core/SceneManager";
import { gloveHand } from "../procedural/characters/humanoid";
import { PartBuilder } from "../procedural/geometry";
import { surface } from "../procedural/materials";
import { muzzleOffset, weaponMesh } from "../procedural/weapons/weaponMeshes";

const HIP = new THREE.Vector3(0.23, -0.24, -0.6);
/** Sight height differs per model, so each has its own centered aim pose. */
const AIM: Record<string, THREE.Vector3> = {
  "assault-rifle": new THREE.Vector3(0, -0.215, -0.5),
  shotgun: new THREE.Vector3(0, -0.13, -0.5),
  "p-18-pistol": new THREE.Vector3(0, -0.063, -0.4),
};

/** First-person weapon attached to the camera. */
export class Viewmodel {
  readonly root = new THREE.Group();
  private readonly holder = new THREE.Group();
  private weaponId = "";
  private kick = 0;
  private slash = 0;
  private bob = 0;
  private lower = 0;
  private dip = 0;
  private swayX = 0;
  private swayY = 0;

  constructor(cloth: number, private readonly skins: { primarySkinId: string; secondarySkinId: string }) {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const glove = 0x2a2b2d;
    const cuff = new THREE.Color(cloth).multiplyScalar(0.78).getHex();
    const b = new PartBuilder()
      .limb(v(0.045, -0.15, 0.24), v(0.16, -0.32, 0.55), 0.044, 0.058, cloth, 0.003)
      .limb(v(0.04, -0.142, 0.225), v(0.052, -0.16, 0.255), 0.047, 0.047, cuff)
      .limb(v(0.008, -0.095, 0.14), v(0.045, -0.15, 0.24), 0.032, 0.035, glove)
      .limb(v(-0.09, -0.15, -0.04), v(-0.32, -0.36, 0.28), 0.044, 0.058, cloth, 0.003)
      .limb(v(-0.085, -0.146, -0.047), v(-0.105, -0.164, -0.02), 0.047, 0.047, cuff)
      .limb(v(-0.02, -0.085, -0.14), v(-0.09, -0.15, -0.04), 0.032, 0.035, glove);
    gloveHand(b, v(0.004, -0.075, 0.12), 1);
    // The support hand lies open under the barrel.
    b.pad([0.085, 0.032, 0.09], glove, [-0.004, -0.072, -0.165], [0, 0, -0.1], 0.014);
    for (let i = 0; i < 4; i++) {
      const z = -0.2 + i * 0.022;
      b.limb(v(0.03, -0.07, z), v(0.047, -0.045, z), 0.0105, 0.0095, glove).limb(v(0.047, -0.045, z), v(0.04, -0.024, z), 0.0095, 0.0085, glove);
    }
    b.limb(v(-0.04, -0.066, -0.15), v(-0.047, -0.032, -0.17), 0.012, 0.0095, glove);
    const arms = b.build(surface({ vertexColors: true, roughness: 0.85 }));
    arms.castShadow = false;
    this.root.add(this.holder, arms);
    this.root.position.copy(HIP);
  }

  setWeapon(weapon: WeaponConfig): void {
    if (weapon.id === this.weaponId) return;
    this.weaponId = weapon.id;
    this.holder.clear();
    this.holder.add(weaponMesh(weapon.id, weapon.slot === "secondary" ? this.skins.secondarySkinId : this.skins.primarySkinId));
    // Raise the new weapon into view; purely visual, switching itself is instant.
    this.lower = 1;
    this.root.traverse((node) => node.layers.set(VIEWMODEL_LAYER));
  }

  /** The visible kick follows the same switch as the aim kick. */
  fire(): void {
    this.kick = config.combat.recoilScale;
  }

  /** Dips the weapon after a fall. */
  land(speed: number): void {
    this.dip = Math.min(speed / 12, 1);
  }

  melee(): void {
    this.slash = 1;
  }

  update(dt: number, state: { ads: number; speed: number; grounded: boolean; reload: number; scoped: boolean; turn: { yaw: number; pitch: number } }): void {
    this.kick *= Math.exp(-dt * 14);
    this.dip *= Math.exp(-dt * 9);
    // The weapon trails quick turns slightly, less so while aiming.
    const follow = 1 - Math.exp(-dt * 10);
    const limit = (a: number) => THREE.MathUtils.clamp(a, -0.05, 0.05) * (1 - state.ads * 0.85);
    this.swayX += (limit(state.turn.yaw * 0.6) - this.swayX) * follow;
    this.swayY += (limit(state.turn.pitch * 0.6) - this.swayY) * follow;
    this.slash = Math.max(0, this.slash - dt * 3.5);
    this.lower += ((state.reload > 0 ? 1 : 0) - this.lower) * Math.min(1, dt * 9);
    if (state.grounded) this.bob += state.speed * dt * 1.5;
    const sway = Math.min(state.speed / 7, 1.4) * (1 - state.ads * 0.85);
    this.root.position.lerpVectors(HIP, AIM[this.weaponId] ?? HIP, state.ads);
    this.root.position.x += Math.sin(this.bob) * 0.008 * sway - Math.sin(this.slash * Math.PI) * 0.16;
    this.root.position.y += -Math.abs(Math.cos(this.bob)) * 0.01 * sway - this.lower * 0.13 - this.dip * 0.05;
    this.root.position.z += this.kick * 0.05 - Math.sin(this.slash * Math.PI) * 0.22;
    this.root.rotation.set(this.kick * 0.05 - this.lower * 0.6 - this.dip * 0.08 + this.swayY, Math.sin(this.slash * Math.PI) * 0.7 + this.swayX, this.lower * 0.35);
    this.root.visible = !state.scoped;
  }

  muzzle(target: THREE.Vector3): THREE.Vector3 {
    return this.holder.localToWorld(target.set(0, 0.02, -muzzleOffset(this.weaponId)));
  }
}
