import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Triple = readonly [number, number, number];

/** Collects tinted primitives and merges them into a single draw call. */
export class PartBuilder {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, color: number, at: Triple, rotation: Triple = [0, 0, 0]): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...at),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    const c = new THREE.Color(color);
    const count = g.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
    return this;
  }

  box(size: Triple, color: number, at: Triple, rotation?: Triple): this {
    return this.add(new THREE.BoxGeometry(...size), color, at, rotation);
  }

  /** Square-section limb between two points. */
  bone(from: THREE.Vector3, to: THREE.Vector3, thickness: number, color: number): this {
    const g = new THREE.BoxGeometry(thickness, from.distanceTo(to) + 0.03, thickness);
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()),
    );
    return this.add(g, color, from.clone().lerp(to, 0.5).toArray());
  }

  /** The merged, tinted geometry; safe to share between meshes. */
  geometry(): THREE.BufferGeometry {
    return mergeGeometries(this.parts);
  }

  build(material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.castShadow = true;
    return mesh;
  }
}

/** Canvas noise texture shared by the map surfaces. */
export function noiseTexture(base: string, strength: number, draw?: (ctx: CanvasRenderingContext2D, size: number) => void) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = `rgba(${Math.random() < 0.5 ? "0,0,0" : "255,255,255"},${Math.random() * strength})`;
    const s = 1 + Math.random() * 3;
    ctx.fillRect(Math.random() * size, Math.random() * size, s, s);
  }
  draw?.(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}
