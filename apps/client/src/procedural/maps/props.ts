import * as THREE from "three";
import { loft, PartBuilder } from "../geometry";

/**
 * Prop models in a unit box (x/z centered, y 0..1 shifted to -0.5..0.5), like the
 * plain blocks, so a map scales them to the exact size of their collider.
 */
function toUnit(geometry: THREE.BufferGeometry, w: number, h: number, d: number): THREE.BufferGeometry {
  return geometry.scale(1 / w, 1 / h, 1 / d).translate(0, -0.5, 0);
}

/** Classical column that fills its square collider: plinth, eight-sided shaft, capital. */
export function columnGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.BoxGeometry(1, 0.07, 1).translate(0, -0.465, 0),
    new THREE.CylinderGeometry(0.47, 0.52, 0.86, 8, 1, true).rotateY(Math.PI / 8).translate(0, 0, 0),
    new THREE.BoxGeometry(1, 0.07, 1).translate(0, 0.465, 0),
  ];
  const b = new PartBuilder();
  for (const p of parts) b.add(p, 0xffffff);
  return b.geometry();
}

/** The trunk is solid; the crown starts above head height and is only for looks. */
export function treeGeometry(): THREE.BufferGeometry {
  const [w, h] = [0.7, 3.6];
  const b = new PartBuilder().add(new THREE.CylinderGeometry(0.2, 0.34, h, 7).translate(0, h / 2, 0), 0x6b4a2c);
  const crown: [number, number, number, number, number][] = [
    [0, 4.4, 0, 1.55, 0x4c8433], [1.05, 3.8, 0.3, 1.05, 0x3f732b], [-0.85, 3.9, 0.65, 1.1, 0x5a9440], [-0.1, 3.75, -1.05, 1.05, 0x447a2f],
  ];
  for (const [x, y, z, r, color] of crown) {
    b.add(new THREE.IcosahedronGeometry(r, 1).scale(1, 0.82, 1).translate(x, y, z), (_x, vy) => (vy > y + r * 0.2 ? color : darker(color)));
  }
  return toUnit(b.geometry(), w, h, w);
}

const darker = (c: number) => new THREE.Color(c).multiplyScalar(0.72).getHex();

/** Facing +Z. */
function elephant(): THREE.BufferGeometry {
  const skin = 0x8b8d92;
  const b = new PartBuilder().add(
    loft([
      { y: -1.25, w: 0.3, d: 0.4, z: 0 }, { y: -1, w: 0.68, d: 0.7, z: 0 }, { y: -0.3, w: 0.8, d: 0.8, z: 0.03 },
      { y: 0.4, w: 0.74, d: 0.75, z: 0.02 }, { y: 0.8, w: 0.45, d: 0.5, z: 0 },
    ], { sides: 14 }).rotateX(Math.PI / 2).translate(0, 1.5, -0.3),
    skin,
  );
  for (const x of [-0.45, 0.45]) {
    for (const z of [-1.05, 0.35]) {
      b.add(new THREE.CylinderGeometry(0.22, 0.26, 1.1, 9).translate(x, 0.55, z), skin);
      b.add(new THREE.CylinderGeometry(0.27, 0.27, 0.08, 9).translate(x, 0.04, z), 0xb9b4a8);
    }
    b.add(new THREE.SphereGeometry(0.46, 9, 7).scale(0.16, 1, 0.85).rotateY(x > 0 ? -0.5 : 0.5).translate(x * 1.45, 1.85, 0.55), 0x7a7c82);
    b.add(new THREE.ConeGeometry(0.06, 0.6, 7).rotateX(1.9).translate(x * 0.5, 1.35, 1.3), 0xf1ead8);
    b.add(new THREE.SphereGeometry(0.045, 6, 5).translate(x * 0.86, 2, 1.03), 0x17140f);
  }
  b.add(new THREE.SphereGeometry(0.5, 12, 9).scale(0.9, 1.05, 0.95).translate(0, 1.88, 0.8), skin);
  const trunk = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.75, 1.15), new THREE.Vector3(0, 1.25, 1.42), new THREE.Vector3(0, 0.6, 1.4), new THREE.Vector3(0, 0.3, 1.55)]);
  b.add(new THREE.TubeGeometry(trunk, 10, 0.13, 8), skin);
  b.add(new THREE.CylinderGeometry(0.03, 0.02, 0.8, 5).rotateX(0.15).translate(0, 1.35, -1.55), 0x6f7177);
  return toUnit(b.geometry(), 1.7, 2.4, 3.2);
}

/** Facing +Z. */
function giraffe(): THREE.BufferGeometry {
  // Blotches from cheap overlapping waves.
  const coat = (x: number, y: number, z: number) =>
    Math.sin(x * 11 + y * 5) + Math.sin(y * 9 + z * 7) + Math.sin(z * 12 - x * 6) > 0.35 ? 0xa3652c : 0xe9c98d;
  const b = new PartBuilder().add(
    loft([
      { y: -0.85, w: 0.16, d: 0.24, z: 0 }, { y: -0.6, w: 0.33, d: 0.4, z: 0 }, { y: -0.2, w: 0.36, d: 0.43, z: 0.02 }, { y: 0, w: 0.37, d: 0.44, z: 0 },
      { y: 0.3, w: 0.36, d: 0.46, z: -0.04 }, { y: 0.6, w: 0.24, d: 0.34, z: -0.1 },
    ], { sides: 14 }).rotateX(Math.PI / 2).translate(0, 2.05, -0.2),
    coat,
  );
  for (const x of [-0.24, 0.24]) {
    for (const z of [-0.8, 0.2]) {
      b.add(new THREE.CylinderGeometry(0.09, 0.075, 1.9, 8, 6).translate(x, 0.95, z), coat);
      b.add(new THREE.CylinderGeometry(0.09, 0.1, 0.12, 8).translate(x, 0.06, z), 0x4a3524);
    }
    b.add(new THREE.CylinderGeometry(0.025, 0.02, 0.22, 5).translate(x * 0.4, 4.3, 0.72), 0x6d4522);
    b.add(new THREE.ConeGeometry(0.06, 0.24, 6).rotateZ(x > 0 ? -1.2 : 1.2).translate(x * 1.05, 4.12, 0.66), 0xd9b47a);
    b.add(new THREE.SphereGeometry(0.035, 6, 5).translate(x * 0.62, 4.06, 0.86), 0x17140f);
  }
  const neck = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 2.2, 0.25), new THREE.Vector3(0, 3.1, 0.55), new THREE.Vector3(0, 4, 0.72)]);
  b.add(new THREE.TubeGeometry(neck, 14, 0.16, 9), coat);
  b.add(new THREE.SphereGeometry(0.19, 10, 8).scale(0.85, 0.85, 1.15).translate(0, 4.02, 0.78), 0xdcb277);
  b.add(new THREE.SphereGeometry(0.12, 9, 7).scale(0.9, 0.8, 1.5).translate(0, 3.93, 0.98), 0x8a5a30);
  b.add(new THREE.CylinderGeometry(0.02, 0.035, 0.9, 5).rotateX(0.1).translate(0, 1.6, -1), 0x6d4522);
  return toUnit(b.geometry(), 0.8, 4.4, 2.2);
}

export const ANIMALS = [elephant, giraffe] as const;

/** Three crossed blades, or a small stone; both are tiny and instanced. */
export function scatterGeometry(kind: "grass" | "stones"): THREE.BufferGeometry {
  const b = new PartBuilder();
  if (kind === "stones") return b.add(new THREE.IcosahedronGeometry(0.09, 0).scale(1.2, 0.6, 1), 0x9c8364).geometry();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const blade = new THREE.ConeGeometry(0.018, 0.24 + (i % 3) * 0.06, 3).translate(0, 0.13, 0).rotateX(0.35).rotateY(a).translate(Math.sin(a) * 0.05, 0, Math.cos(a) * 0.05);
    b.add(blade, i % 2 ? 0x6fa045 : 0x55862f);
  }
  return b.geometry();
}
