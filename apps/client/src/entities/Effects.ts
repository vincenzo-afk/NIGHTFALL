import * as THREE from "three";

const TRACERS = 48;
const SPARKS = 256;

/** Pooled tracers, impact sparks and muzzle flashes: three draw calls in total. */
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

  private readonly flash = new THREE.PointLight(0xffc36b, 0, 9);

  constructor() {
    const attr = (a: Float32Array) => new THREE.BufferAttribute(a, 3).setUsage(THREE.DynamicDrawUsage);
    const lines = new THREE.BufferGeometry().setAttribute("position", attr(this.tracerPos)).setAttribute("color", attr(this.tracerColor));
    this.tracers = new THREE.LineSegments(
      lines,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.sparks = new THREE.Points(
      new THREE.BufferGeometry().setAttribute("position", attr(this.sparkPos)),
      new THREE.PointsMaterial({ color: 0xffcf8a, size: 0.045, transparent: true, depthWrite: false }),
    );
    this.tracers.frustumCulled = this.sparks.frustumCulled = false;
    this.root.add(this.tracers, this.sparks, this.flash);
  }

  shot(from: THREE.Vector3, impacts: { x: number; y: number; z: number }[]): void {
    this.muzzleFlash(from);
    for (const to of impacts) {
      const i = this.nextTracer++ % TRACERS;
      this.tracerPos.set([from.x, from.y, from.z, to.x, to.y, to.z], i * 6);
      this.tracerLife[i] = 1;
      for (let n = 0; n < (impacts.length > 1 ? 2 : 6); n++) {
        const s = this.nextSpark++ % SPARKS;
        this.sparkPos.set([to.x, to.y, to.z], s * 3);
        this.sparkVel.set([(Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4], s * 3);
        this.sparkLife[s] = 0.35;
      }
    }
  }

  muzzleFlash(at: THREE.Vector3): void {
    this.flash.position.copy(at);
    this.flash.intensity = 14;
  }

  update(dt: number): void {
    this.flash.intensity *= Math.exp(-dt * 40);
    for (let i = 0; i < TRACERS; i++) {
      const life = (this.tracerLife[i] = Math.max(0, this.tracerLife[i]! - dt * 12));
      // Additive blending: black is invisible.
      this.tracerColor.set([0, 0, 0, life, life * 0.8, life * 0.45], i * 6);
    }
    for (let i = 0; i < SPARKS; i++) {
      if (this.sparkLife[i]! <= 0) continue;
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
