import * as THREE from "three";
import type { SnapshotPlayer } from "@nightfall/protocol";
import { buildCharacter, type CharacterRig } from "../procedural/characters";
import { muzzleOffset, weaponMesh } from "../procedural/weapons/weaponMeshes";

function nameplate(text: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "600 28px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(0,0,0,.75)";
  ctx.fillStyle = "#fff";
  ctx.strokeText(text, 128, 34);
  ctx.fillText(text, 128, 34);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false }));
  sprite.scale.set(1.3, 0.24, 1);
  return sprite;
}

/** Another player's (or the menu preview's) animated body. */
export class RemotePlayer {
  readonly root: THREE.Group;
  private readonly rig: CharacterRig;
  private readonly plate: THREE.Sprite | null;
  private weaponId = "";
  private stride = 0;
  private crouch = 0;

  constructor(readonly classId: string, label: string | null) {
    this.rig = buildCharacter(classId);
    this.root = this.rig.root;
    this.plate = label ? nameplate(label) : null;
    if (this.plate) this.root.add(this.plate);
  }

  setWeapon(id: string): void {
    if (id === this.weaponId) return;
    this.weaponId = id;
    this.rig.hands.clear();
    this.rig.hands.add(weaponMesh(id));
  }

  update(p: SnapshotPlayer, dt: number): void {
    this.setWeapon(p.weaponId);
    this.root.position.set(p.position.x, p.position.y, p.position.z);
    this.root.rotation.y = p.yaw;
    this.crouch += ((p.crouching ? 1 : 0) - this.crouch) * Math.min(1, dt * 14);

    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    this.stride += speed * dt * 2.1;
    const swing = p.grounded ? Math.sin(this.stride) * Math.min(speed / 7, 1) * 0.65 : 0.35;
    const { leftLeg, rightLeg, torso, head } = this.rig;
    // Legs fold forward and the hips drop so the body matches the crouched hitbox.
    const drop = this.crouch * 0.62;
    torso.position.y = 0.9 - drop;
    leftLeg.position.y = rightLeg.position.y = 0.9 - drop;
    leftLeg.scale.y = rightLeg.scale.y = 1 - this.crouch * 0.68;
    leftLeg.rotation.x = swing;
    rightLeg.rotation.x = -swing;
    torso.rotation.x = p.pitch * 0.75 - this.crouch * 0.45;
    head.rotation.x = p.pitch * 0.25 + this.crouch * 0.45;
    if (this.plate) this.plate.position.y = 2.05 - this.crouch * 0.75;
  }

  muzzle(target: THREE.Vector3): THREE.Vector3 {
    return this.rig.hands.localToWorld(target.set(0, 0, -muzzleOffset(this.weaponId)));
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((node) => {
      // Weapon geometry is shared between players, so only free this body's own.
      if (node instanceof THREE.Mesh && node.parent?.parent !== this.rig.hands) node.geometry.dispose();
    });
    this.plate?.material.map?.dispose();
    this.plate?.material.dispose();
  }
}
