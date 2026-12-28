import * as THREE from "three";
import { PartBuilder } from "../geometry";
import { surface } from "../materials";

export type HeadStyle = "tactical-helmet" | "hood" | "bandana";

export interface CharacterLook {
  /** Uniform color (body dye). */
  cloth: number;
  /** Plate carrier, pouches and belt. */
  vest: number;
  head: HeadStyle;
  /** Shoulder/torso bulk, 1 = average. */
  build: number;
}

/** Posable character: feet at the origin, facing -Z, 1.8 m tall. */
export interface CharacterRig {
  root: THREE.Group;
  /** Everything above the hips; pitches with aim. */
  torso: THREE.Group;
  head: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  /** Weapon attaches here. */
  hands: THREE.Group;
}

const SKIN = 0x9a6a4c;
const BLACK = 0x1f2022;
const GLOVE = 0x2a2b2d;
const BOOT = 0x231f1c;
const HIP = 0.9;

let shared: THREE.Material | undefined;

/** Merged geometry for each body part of one look, built once and shared by every copy. */
interface BodyGeometry {
  head: THREE.BufferGeometry;
  torso: THREE.BufferGeometry;
  leftLeg: THREE.BufferGeometry;
  rightLeg: THREE.BufferGeometry;
  leftArm: THREE.BufferGeometry;
  rightArm: THREE.BufferGeometry;
}

const geometryCache = new WeakMap<CharacterLook, BodyGeometry>();

function headGeometry(look: CharacterLook): THREE.BufferGeometry {
  const b = new PartBuilder()
    .add(new THREE.SphereGeometry(0.115, 16, 12).scale(0.9, 1.12, 1), SKIN, [0, 0.13, 0])
    .box([0.13, 0.05, 0.1], 0x6d4936, [0, 0.055, -0.045])
    .box([0.03, 0.045, 0.03], SKIN, [0, 0.125, -0.118])
    .box([0.15, 0.022, 0.02], 0x2b1d15, [0, 0.168, -0.102])
    .add(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 10), SKIN, [0, 0, 0]);
  const dome = (r: number) => new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  if (look.head === "tactical-helmet") {
    b.add(dome(0.148), look.vest, [0, 0.165, 0.008])
      .add(new THREE.CylinderGeometry(0.148, 0.143, 0.035, 16), look.vest, [0, 0.15, 0.008])
      .box([0.06, 0.05, 0.03], BLACK, [0, 0.225, -0.13])
      .box([0.035, 0.09, 0.08], BLACK, [-0.135, 0.11, 0.01])
      .box([0.035, 0.09, 0.08], BLACK, [0.135, 0.11, 0.01])
      .box([0.012, 0.11, 0.012], BLACK, [-0.09, 0.06, -0.07], [0, 0, 0.35])
      .box([0.012, 0.11, 0.012], BLACK, [0.09, 0.06, -0.07], [0, 0, -0.35]);
  } else if (look.head === "hood") {
    // Shell open at the front, with a peaked crown and drape onto the shoulders.
    const shell = new THREE.SphereGeometry(0.17, 18, 12, Math.PI * 1.82, Math.PI * 1.36).scale(0.95, 1.2, 1.05);
    const inner = shell.clone().scale(0.97, 0.97, 0.97);
    inner.setIndex([...inner.index!.array].reverse());
    inner.computeVertexNormals();
    b.add(shell, look.cloth, [0, 0.14, 0.01])
      .add(inner, 0x2a1012, [0, 0.14, 0.01])
      .add(new THREE.ConeGeometry(0.09, 0.12, 10), look.cloth, [0, 0.315, 0.05], [0.5, 0, 0])
      .add(new THREE.CylinderGeometry(0.12, 0.19, 0.1, 14, 1, true), look.cloth, [0, -0.01, 0.02]);
  } else {
    b.add(dome(0.13).scale(0.95, 0.95, 1.02), look.cloth, [0, 0.165, 0.004])
      .add(new THREE.CylinderGeometry(0.126, 0.124, 0.03, 16), look.cloth, [0, 0.165, 0.004])
      .box([0.05, 0.05, 0.05], look.cloth, [0, 0.16, 0.14])
      .box([0.03, 0.13, 0.012], look.cloth, [0.02, 0.09, 0.15], [0.2, 0, 0.2]);
  }
  return b.geometry();
}

function legGeometry(look: CharacterLook, side: number): THREE.BufferGeometry {
  return new PartBuilder()
    .box([0.165, 0.44, 0.19], look.cloth, [0, -0.2, 0])
    .box([0.05, 0.16, 0.14], look.vest, [side * 0.095, -0.24, 0])
    .box([0.145, 0.36, 0.165], look.cloth, [0, -0.56, 0.005])
    .box([0.13, 0.17, 0.06], BLACK, [0, -0.44, -0.095])
    .box([0.15, 0.2, 0.18], BOOT, [0, -0.72, 0])
    .box([0.15, 0.09, 0.29], BOOT, [0, -0.855, -0.045])
    .geometry();
}

function torsoGeometry(look: CharacterLook): THREE.BufferGeometry {
  const w = look.build;
  const b = new PartBuilder()
    .box([0.36 * w, 0.5, 0.22], look.cloth, [0, 0.27, 0])
    .box([0.38 * w, 0.08, 0.25], BLACK, [0, 0.03, 0])
    .box([0.33 * w, 0.33, 0.31], look.vest, [0, 0.33, 0])
    .box([0.4 * w, 0.14, 0.24], look.vest, [0, 0.24, 0])
    .box([0.07, 0.06, 0.26], look.vest, [-0.11 * w, 0.52, 0])
    .box([0.07, 0.06, 0.26], look.vest, [0.11 * w, 0.52, 0])
    .box([0.07, 0.05, 0.04], 0x3a3b3d, [0, 0.03, -0.13]);
  for (const x of [-0.1, 0, 0.1]) {
    b.box([0.082, 0.14, 0.05], look.vest, [x * w, 0.24, -0.175]).box([0.06, 0.07, 0.03], BLACK, [x * w, 0.335, -0.172]);
  }
  for (const side of [-1, 1]) {
    b.add(new THREE.CapsuleGeometry(0.075, 0.05, 4, 10), look.cloth, [side * 0.225 * w, 0.47, 0]);
  }
  return b.geometry();
}

/** One arm segment pair from shoulder to hand, as boxes along each bone. */
function armGeometry(look: CharacterLook, shoulder: THREE.Vector3, hand: THREE.Vector3): THREE.BufferGeometry {
  const elbow = shoulder.clone().lerp(hand, 0.48).add(new THREE.Vector3(Math.sign(shoulder.x) * 0.07, -0.12, 0.03));
  return new PartBuilder()
    .bone(shoulder, elbow, 0.12, look.cloth)
    .bone(elbow, hand, 0.1, look.cloth)
    .box([0.085, 0.085, 0.11], GLOVE, hand.toArray())
    .geometry();
}

/** Builds (once per look) the merged geometry of every body part. */
function bodyGeometry(look: CharacterLook): BodyGeometry {
  let parts = geometryCache.get(look);
  if (!parts) {
    const shoulderX = 0.23 * look.build;
    parts = {
      head: headGeometry(look),
      torso: torsoGeometry(look),
      leftArm: armGeometry(look, new THREE.Vector3(shoulderX, 0.47, 0), new THREE.Vector3(0.1, 0.29, -0.24)),
      rightArm: armGeometry(look, new THREE.Vector3(-shoulderX, 0.47, 0), new THREE.Vector3(0.07, 0.31, -0.52)),
      leftLeg: legGeometry(look, -1),
      rightLeg: legGeometry(look, 1),
    };
    geometryCache.set(look, parts);
  }
  return parts;
}

/**
 * Each call makes fresh meshes (own transforms for animation) that share the
 * cached geometry and the single material, so spawning a player costs no rebuild.
 */
export function buildHumanoid(look: CharacterLook): CharacterRig {
  const material = (shared ??= surface({ vertexColors: true, roughness: 0.85 }));
  const g = bodyGeometry(look);
  const root = new THREE.Group();
  const torso = new THREE.Group();
  torso.position.y = HIP;
  const head = new THREE.Mesh(g.head, material);
  head.castShadow = true;
  head.position.y = 0.6;
  const hands = new THREE.Group();
  hands.position.set(0.1, 0.36, -0.36);
  const mesh = (geometry: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = true;
    return m;
  };
  torso.add(mesh(g.torso), head, hands, mesh(g.leftArm), mesh(g.rightArm));
  const leftLeg = mesh(g.leftLeg);
  const rightLeg = mesh(g.rightLeg);
  leftLeg.position.set(-0.1, HIP, 0);
  rightLeg.position.set(0.1, HIP, 0);
  root.add(torso, leftLeg, rightLeg);
  return { root, torso, head, leftLeg, rightLeg, hands };
}
