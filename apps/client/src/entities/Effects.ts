import * as THREE from "three";
import { groundHeight, type WorldGeometry } from "@nightfall/shared";
import { detailedMaterials } from "../procedural/materials";

/** Star-shaped burst with a bright core. */
function flashTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(32, 32);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.fillStyle = "rgba(255,150,50,.5)";
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(0, -(i % 2 ? 31 : 21));
    ctx.lineTo(6, 0);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 18);
  g.addColorStop(0, "#fff6d8");
  g.addColorStop(0.4, "rgba(255,190,90,.8)");
  g.addColorStop(1, "rgba(255,120,30,0)");
  ctx.fillStyle = g;
  ctx.fillRect(-32, -32, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const TRACERS = 48;
const SPARKS = 256;
const CASINGS = 24;
const CASING_SECONDS = 2;
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);

interface Casing {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  turn: THREE.Euler;
  floor: number;
  life: number;
}

/** Pooled tracers, sparks, bullet casings and muzzle flashes: four draw calls in total. */
export class Effects {
  readonly root = new THREE.Group();
  private readonly tracerLife = new Float32Array(TRACERS);
  private readonly tracerPos = new Float32Array(TRACERS * 6);
  private readonly tracerColor = new Float32Array(TRACERS * 6);
  private readonly tracers: THREE.LineSegments;
  private nextTracer = 0;

  private readonly sparkPos = new Float32Array(SPARKS * 3).fill(-1000);
  private readonly sparkVel = new Float32Array(SPARKS * 3);
  private readonly sparkLife = new Float32Array(SPARKS);
  private readonly sparks: THREE.Points;
  private nextSpark = 0;

  private casings: Casing[] = [];
  private readonly casingMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.0055, 0.0055, 0.032, 6),
    new THREE.MeshLambertMaterial({ color: 0xd9a441, emissive: 0x4a3208 }),
    CASINGS,
  );
  private readonly matrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();

  private readonly flash: THREE.Sprite;
  /** A light costs every pixel on screen, so simple presets only get the sprite. */
  private readonly light = detailedMaterials() ? new THREE.PointLight(0xffc36b, 0, 9) : null;

  /** False while no tracer or spark is alive, so idle frames upload nothing. */
  private active = true;

  constructor() {
    const attr = (a: Float32Array) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage);
    const lines = new THREE.BufferGeometry().setAttribute("position", attr(this.tracerPos)).setAttribute("color", attr(this.tracerColor));
    this.tracers = new THREE.LineSegments(
      lines,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.sparks = new THREE.Points(
      new THREE.BufferGeometry().setAttribute("position", attr(this.sparkPos)),
      new THREE.PointsMaterial({ color: 0xffcf8a, size: 0.035, transparent: true, depthWrite: false }),
    );
    this.tracers.frustumCulled = this.sparks.frustumCulled = false;
    this.flash = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }),
    );
    this.casingMesh.frustumCulled = this.casingMesh.visible = false;
    this.root.add(this.tracers, this.sparks, this.flash, this.casingMesh);
    if (this.light) this.root.add(this.light);
  }

  shot(from: THREE.Vector3, impacts: { x: number; y: number; z: number }[]): void {
    this.muzzleFlash(from);
    this.active = true;
    for (const to of impacts) {
      const i = this.nextTracer++ % TRACERS;
      this.tracerPos.set([from.x, from.y, from.z, to.x, to.y, to.z], i * 6);
      this.tracerLife[i] = 1;
      // Sparks right in front of the camera would fill the screen.
      const near = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) < 1.5;
      for (let n = 0; n < (near ? 0 : impacts.length > 1 ? 2 : 6); n++) {
        const s = this.nextSpark++ % SPARKS;
        this.sparkPos.set([to.x, to.y, to.z], s * 3);
        this.sparkVel.set([(Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4], s * 3);
        this.sparkLife[s] = 0.35;
      }
    }
  }

  /** Throws a spent casing to the shooter's right; it bounces and comes to rest. */
  casing(at: THREE.Vector3, yaw: number, world: WorldGeometry): void {
    if (this.casings.length >= CASINGS) this.casings.shift();
    const side = 1.6 + Math.random() * 0.8;
    this.casings.push({
      position: at.clone(),
      velocity: new THREE.Vector3(Math.cos(yaw) * side, 1.8 + Math.random() * 0.8, -Math.sin(yaw) * side),
      spin: new THREE.Vector3(12 + Math.random() * 16, Math.random() * 10, 14 + Math.random() * 12),
      turn: new THREE.Euler(Math.random() * 6, yaw, Math.PI / 2),
      floor: groundHeight(world, at, 0.01) + 0.006,
      life: CASING_SECONDS,
    });
  }

  private updateCasings(dt: number): void {
    this.casingMesh.visible = this.casings.length > 0;
    if (this.casings.length === 0) return;
    this.casings = this.casings.filter((c) => (c.life -= dt) > 0);
    this.casingMesh.count = this.casings.length;
    this.casings.forEach((c, i) => {
      c.velocity.y -= 14 * dt;
      c.position.addScaledVector(c.velocity, dt);
      if (c.position.y <= c.floor && c.velocity.y < 0) {
        c.position.y = c.floor;
        const resting = c.velocity.y > -0.6;
        c.velocity.set(c.velocity.x * 0.5, resting ? 0 : c.velocity.y * -0.4, c.velocity.z * 0.5);
        c.spin.multiplyScalar(resting ? 0 : 0.6);
        if (resting) c.turn.set(0, c.turn.y, Math.PI / 2);
      }
      c.turn.set(c.turn.x + c.spin.x * dt, c.turn.y + c.spin.y * dt, c.turn.z + c.spin.z * dt);
      this.casingMesh.setMatrixAt(i, this.matrix.compose(c.position, this.quaternion.setFromEuler(c.turn), UNIT_SCALE));
    });
    this.casingMesh.instanceMatrix.needsUpdate = true;
  }

  muzzleFlash(at: THREE.Vector3): void {
    this.flash.position.copy(at);
    this.flash.scale.setScalar(0.22 + Math.random() * 0.12);
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.material.opacity = 1;
    this.light?.position.copy(at);
    if (this.light) this.light.intensity = 14;
  }

  update(dt: number): void {
    this.updateCasings(dt);
    const fade = Math.exp(-dt * 40);
    this.flash.material.opacity *= fade;
    this.flash.visible = this.flash.material.opacity > 0.02;
    if (this.light) this.light.intensity *= fade;
    if (!this.active) return;
    this.active = false;
    for (let i = 0; i < TRACERS; i++) {
      if (this.tracerLife[i]! > 0) this.active = true;
      const life = (this.tracerLife[i] = Math.max(0, this.tracerLife[i]! - dt * 12));
      // Additive blending: black is invisible.
      this.tracerColor.set([0, 0, 0, life, life * 0.8, life * 0.45], i * 6);
    }
    for (let i = 0; i < SPARKS; i++) {
      if (this.sparkLife[i]! <= 0) continue;
      this.active = true;
      this.sparkLife[i]! -= dt;
      this.sparkVel[i * 3 + 1]! -= 12 * dt;
      for (let k = 0; k < 3; k++) this.sparkPos[i * 3 + k]! += this.sparkVel[i * 3 + k]! * dt;
      if (this.sparkLife[i]! <= 0) this.sparkPos[i * 3 + 1] = -1000;
    }
    this.tracers.geometry.getAttribute("position").needsUpdate = true;
    this.tracers.geometry.getAttribute("color").needsUpdate = true;
    this.sparks.geometry.getAttribute("position").needsUpdate = true;
  }
}
