import * as THREE from "three";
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

  constructor(cloth: number) {
    const glove = 0x2a2b2d;
    const arms = new PartBuilder()
      .bone(new THREE.Vector3(0.01, -0.1, 0.14), new THREE.Vector3(0.14, -0.3, 0.5), 0.075, cloth)
      .box([0.055, 0.07, 0.08], glove, [0, -0.07, 0.1])
      .bone(new THREE.Vector3(-0.03, -0.1, -0.13), new THREE.Vector3(-0.3, -0.36, 0.25), 0.075, cloth)
      .box([0.075, 0.05, 0.1], glove, [-0.005, -0.065, -0.16])
      .build(surface({ vertexColors: true, roughness: 0.85 }));
    arms.castShadow = false;
    this.root.add(this.holder, arms);
    this.root.position.copy(HIP);
  }

  setWeapon(id: string): void {
    if (id === this.weaponId) return;
    this.weaponId = id;
    this.holder.clear();
    this.holder.add(weaponMesh(id));
  }

  fire(): void {
    this.kick = 1;
  }

  melee(): void {
    this.slash = 1;
  }

  update(dt: number, state: { ads: number; speed: number; grounded: boolean; reload: number; scoped: boolean }): void {
    this.kick *= Math.exp(-dt * 14);
    this.slash = Math.max(0, this.slash - dt * 3.5);
    this.lower += ((state.reload > 0 ? 1 : 0) - this.lower) * Math.min(1, dt * 9);
    if (state.grounded) this.bob += state.speed * dt * 1.5;
    const sway = Math.min(state.speed / 7, 1.4) * (1 - state.ads * 0.85);
    this.root.position.lerpVectors(HIP, AIM[this.weaponId] ?? HIP, state.ads);
    this.root.position.x += Math.sin(this.bob) * 0.008 * sway - Math.sin(this.slash * Math.PI) * 0.16;
    this.root.position.y += -Math.abs(Math.cos(this.bob)) * 0.01 * sway - this.lower * 0.13;
    this.root.position.z += this.kick * 0.05 - Math.sin(this.slash * Math.PI) * 0.22;
    this.root.rotation.set(this.kick * 0.05 - this.lower * 0.6, Math.sin(this.slash * Math.PI) * 0.7, this.lower * 0.35);
    this.root.visible = !state.scoped;
  }

  muzzle(target: THREE.Vector3): THREE.Vector3 {
    return this.holder.localToWorld(target.set(0, 0.02, -muzzleOffset(this.weaponId)));
  }
}
