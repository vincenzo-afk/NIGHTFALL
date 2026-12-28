import type * as THREE from "three";
import { groundHeight, raycastWorld, type Vec3, type WorldGeometry } from "@nightfall/shared";
import { config } from "../config";
import type { BodyPose, RemotePlayer } from "./RemotePlayer";

const LIE_SECONDS = 3;
const SINK_SECONDS = 0.8;
const FRICTION = 5;
/** Half the thickness of a body, so it lies on the floor instead of in it. */
const THICKNESS = 0.16;

interface Body {
  model: RemotePlayer;
  velocity: Vec3;
  /** Fall angle: 0 standing, 90 degrees lying. */
  angle: number;
  spin: number;
  /** 1 falls backwards, -1 forwards. */
  direction: 1 | -1;
  age: number;
}

/** Bodies left behind by the instant respawn: they slide on, topple over and sink away. */
export class Fallen {
  private bodies: Body[] = [];

  constructor(private readonly scene: THREE.Scene, private readonly limit: number) {}

  add(model: RemotePlayer, last: BodyPose, at: Vec3, world: WorldGeometry): void {
    if (this.limit === 0) return model.dispose();
    model.update({ ...last, position: at, pitch: 0, velocity: { x: 0, y: 0, z: 0 } }, 1 / 60);
    // Fall toward whichever side has room, backwards when both do.
    const chest = { x: at.x, y: at.y + 0.6, z: at.z };
    const sin = Math.sin(last.yaw);
    const cos = Math.cos(last.yaw);
    const behind = raycastWorld(world, chest, { x: sin, y: 0, z: cos }, 1.8);
    const ahead = raycastWorld(world, chest, { x: -sin, y: 0, z: -cos }, 1.8);
    this.scene.add(model.root);
    this.bodies.push({ model, velocity: { ...last.velocity }, angle: 0, spin: 1.2, direction: behind >= ahead ? 1 : -1, age: 0 });
    while (this.bodies.length > this.limit) this.bodies.shift()!.model.dispose();
  }

  update(dt: number, world: WorldGeometry): void {
    if (this.bodies.length === 0) return;
    for (const body of this.bodies) this.step(body, dt, world);
    this.bodies = this.bodies.filter((b) => {
      if (b.age < LIE_SECONDS + SINK_SECONDS) return true;
      b.model.dispose();
      return false;
    });
  }

  clear(): void {
    for (const b of this.bodies) b.model.dispose();
    this.bodies = [];
  }

  private step(body: Body, dt: number, world: WorldGeometry): void {
    const { gravity, playerRadius } = config.movement;
    const { root } = body.model;
    const { position } = root;
    const v = body.velocity;
    body.age += dt;

    // Carry on in the direction of travel, stopping at walls.
    const speed = Math.hypot(v.x, v.z);
    if (speed > 0.05) {
      const shin = { x: position.x, y: position.y + 0.3, z: position.z };
      const free = raycastWorld(world, shin, { x: v.x / speed, y: 0, z: v.z / speed }, 2) - playerRadius;
      const step = Math.max(0, Math.min(speed * dt, free));
      position.x += (v.x / speed) * step;
      position.z += (v.z / speed) * step;
      const slow = Math.max(0, 1 - FRICTION * dt);
      v.x *= slow;
      v.z *= slow;
    }

    // An upright pole tips faster the further it leans.
    body.spin += (gravity / 1.8) * Math.sin(body.angle + 0.08) * dt;
    body.angle = Math.min(Math.PI / 2, body.angle + body.spin * dt);
    root.rotation.set(body.angle * body.direction, root.rotation.y, 0, "YXZ");

    const floor = groundHeight(world, { x: position.x, y: position.y + 0.05, z: position.z }, 0.1) + Math.sin(body.angle) * THICKNESS;
    const sunk = body.age - LIE_SECONDS;
    if (sunk > 0) {
      position.y -= (0.5 / SINK_SECONDS) * dt;
      return;
    }
    v.y -= gravity * dt;
    position.y += v.y * dt;
    if (position.y > floor) return;
    position.y = floor;
    v.y = 0;
  }
}
