import * as THREE from "three";
import { distantVersion, loft, PartBuilder, type Paint } from "../geometry";
import { surface } from "../materials";
import { headGeometry } from "./heads";

export interface CharacterLook {
  headId: string;
  /** Uniform color (body dye). */
  cloth: number;
  /** Plate carrier, pouches and helmet. */
  vest: number;
  /** Shoulder/torso bulk, 1 = average. */
  build: number;
}

interface Leg {
  thigh: THREE.Object3D;
  shin: THREE.Object3D;
  foot: THREE.Object3D;
}

/** Posable character: feet at the origin, facing -Z, 1.8 m tall. */
export interface CharacterRig {
  root: THREE.Group;
  /** Everything above the hips; pitches with aim. */
  torso: THREE.Object3D;
  head: THREE.Object3D;
  legs: [left: Leg, right: Leg];
  /** Weapon attaches here. */
  hands: THREE.Group;
  /** Swaps between the full model and a light one for distant players. */
  setFar(far: boolean): void;
}

export const HIP_HEIGHT = 0.9;
export const THIGH = 0.42;
export const SHIN = 0.4;
/** Ankle joint above the sole. */
export const ANKLE = HIP_HEIGHT - THIGH - SHIN;

const BLACK = 0x1f2022;
const GLOVE = 0x2a2b2d;
const GLOVE_PAD = 0x3b3d40;
const BOOT = 0x2b2521;
const SOLE = 0x141210;
const PLASTIC = 0x34373a;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const tint = (color: number, k: number) => new THREE.Color(color).multiplyScalar(k).getHex();

/** Fabric with subtle position-based shading so large areas do not look flat. */
const fabric = (color: number): Paint => {
  const c = new THREE.Color();
  return (x, y, z) =>
    c.set(color).multiplyScalar(0.93 + 0.12 * Math.sin(y * 61 + Math.sin(x * 47) * 2) * Math.cos(z * 53 + x * 31)).getHex();
};

/** Gloved hand closed around a grip. `dir` is where the knuckles point, `side` +1 for a right hand. */
export function gloveHand(b: PartBuilder, at: THREE.Vector3, side: number): void {
  const { x, y, z } = at;
  b.pad([0.05, 0.075, 0.085], GLOVE, [x, y, z], [0.2, 0, 0], 0.018).pad([0.012, 0.05, 0.05], GLOVE_PAD, [x + side * 0.024, y + 0.008, z - 0.012], [0.2, 0, 0], 0.005);
  for (let i = 0; i < 4; i++) {
    const fy = y + 0.03 - i * 0.02;
    b.limb(v(x + side * 0.02, fy, z - 0.04), v(x - side * 0.006, fy - 0.003, z - 0.062), 0.0105, 0.0095, GLOVE)
      .limb(v(x - side * 0.006, fy - 0.003, z - 0.062), v(x - side * 0.03, fy - 0.004, z - 0.044), 0.0095, 0.0085, GLOVE);
  }
  b.limb(v(x - side * 0.018, y + 0.034, z + 0.012), v(x - side * 0.034, y + 0.04, z - 0.03), 0.0115, 0.0095, GLOVE);
}

function sleeve(b: PartBuilder, look: CharacterLook, shoulder: THREE.Vector3, hand: THREE.Vector3): void {
  const side = Math.sign(shoulder.x);
  const cloth = fabric(look.cloth);
  const elbow = shoulder.clone().lerp(hand, 0.48).add(v(side * 0.07, -0.12, 0.03));
  const wrist = elbow.clone().lerp(hand, 0.84);
  b.limb(shoulder, elbow, 0.064, 0.05, cloth, 0.004)
    .limb(elbow, wrist, 0.05, 0.039, cloth, 0.0035)
    .limb(elbow.clone().lerp(wrist, 0.86), wrist, 0.045, 0.044, tint(look.cloth, 0.8))
    .ball(0.046, PLASTIC, elbow.clone().add(v(side * 0.018, -0.022, 0.018)).toArray(), [0.9, 1, 0.9])
    .limb(wrist, hand, 0.036, 0.034, GLOVE);
  // Shoulder patch.
  b.pad([0.012, 0.07, 0.06], tint(look.vest, 1.25), shoulder.clone().add(v(side * 0.075, -0.06, -0.012)).toArray(), [0.25, 0, side * 0.42], 0.004);
  gloveHand(b, hand, side);
}

/** Upper body with both arms in a two-handed weapon hold; origin at the hips. */
function torsoGeometry(look: CharacterLook): THREE.BufferGeometry {
  const w = look.build;
  const b = new PartBuilder();
  const cloth = fabric(look.cloth);
  const { vest } = look;
  const strap = tint(vest, 0.82);
  const webbing = tint(vest, 1.22);

  b.add(
    loft([
      { y: -0.12, w: 0.07 * w, d: 0.07 }, { y: -0.07, w: 0.14 * w, d: 0.1 }, { y: 0, w: 0.158 * w, d: 0.11 }, { y: 0.05, w: 0.152 * w, d: 0.106 },
      { y: 0.1, w: 0.148 * w, d: 0.102 }, { y: 0.15, w: 0.15 * w, d: 0.104 }, { y: 0.2, w: 0.157 * w, d: 0.108 },
      { y: 0.28, w: 0.17 * w, d: 0.115 }, { y: 0.36, w: 0.182 * w, d: 0.12 }, { y: 0.44, w: 0.19 * w, d: 0.115 },
      { y: 0.495, w: 0.178 * w, d: 0.102 }, { y: 0.53, w: 0.135 * w, d: 0.088 }, { y: 0.57, w: 0.075, d: 0.07 },
    ], { sides: 20, square: 2.7, folds: 0.0035 }),
    cloth,
  )
    // Collar and zip.
    .add(loft([{ y: 0.545, w: 0.082, d: 0.078, z: 0.004 }, { y: 0.61, w: 0.068, d: 0.068, z: 0.008 }], { sides: 18 }), tint(look.cloth, 0.88))
    .box([0.006, 0.05, 0.004], 0x6f6f6b, [0, 0.578, -0.069], [0.17, 0, 0]);

  // Plate carrier: plates, cummerbund, shoulder straps.
  b.pad([0.27 * w, 0.32, 0.05], vest, [0, 0.33, -0.12], [0, 0, 0], 0.02)
    .pad([0.27 * w, 0.34, 0.05], vest, [0, 0.33, 0.122], [0, 0, 0], 0.02);
  for (const s of [-1, 1]) {
    for (const y of [0.2, 0.245, 0.29]) {
      b.pad([0.03, 0.034, 0.2], strap, [s * 0.172 * w, y, 0], [0, 0, 0], 0.008).box([0.012, 0.028, 0.022], BLACK, [s * 0.186 * w, y, -0.05]);
    }
    b.pad([0.056, 0.03, 0.16], vest, [s * 0.098 * w, 0.532, 0], [0, 0, s * -0.32], 0.01)
      .pad([0.05, 0.1, 0.022], vest, [s * 0.098 * w, 0.485, -0.105], [-0.35, 0, 0], 0.008)
      .pad([0.05, 0.1, 0.022], vest, [s * 0.098 * w, 0.485, 0.105], [0.35, 0, 0], 0.008)
      .box([0.034, 0.02, 0.01], BLACK, [s * 0.098 * w, 0.478, -0.122], [-0.35, 0, 0]);
  }
  // Webbing rows, then three rifle magazines in open pouches.
  for (const y of [0.4, 0.43, 0.46]) b.box([0.2 * w, 0.014, 0.008], webbing, [0, y, -0.147]);
  for (const x of [-0.08, 0, 0.08]) {
    b.pad([0.07, 0.13, 0.042], vest, [x * w, 0.25, -0.162], [0, 0, 0], 0.01)
      .box([0.072, 0.012, 0.045], strap, [x * w, 0.275, -0.162])
      .box([0.072, 0.012, 0.045], strap, [x * w, 0.225, -0.162])
      .pad([0.05, 0.08, 0.024], BLACK, [x * w, 0.335, -0.16], [0.05, 0, 0], 0.005)
      .box([0.052, 0.008, 0.027], PLASTIC, [x * w, 0.374, -0.158], [0.05, 0, 0]);
  }
  // Radio on the left strap, medical pouch on the back.
  b.pad([0.045, 0.09, 0.034], BLACK, [-0.142 * w, 0.4, -0.13], [0, 0.2, 0], 0.006)
    .tube(0.0035, 0.005, 0.17, BLACK, [-0.152 * w, 0.52, -0.12])
    .pad([0.17 * w, 0.17, 0.06], tint(vest, 0.9), [0, 0.27, 0.165], [0, 0, 0], 0.02)
    .box([0.17 * w, 0.012, 0.064], strap, [0, 0.3, 0.166])
    .box([0.13 * w, 0.03, 0.01], webbing, [0, 0.43, 0.15]);

  // Belt, buckle and side pouches.
  b.add(loft([{ y: -0.005, w: 0.166 * w, d: 0.118 }, { y: 0.045, w: 0.164 * w, d: 0.116 }], { sides: 20, square: 2.7 }), tint(vest, 0.75))
    .pad([0.055, 0.04, 0.016], BLACK, [0, 0.02, -0.12], [0, 0, 0], 0.005)
    .box([0.02, 0.026, 0.02], PLASTIC, [0, 0.02, -0.122]);
  for (const s of [-1, 1]) {
    b.pad([0.05, 0.085, 0.09], vest, [s * 0.18 * w, 0, 0.012], [0, 0, 0], 0.012)
      .box([0.054, 0.02, 0.094], strap, [s * 0.18 * w, 0.034, 0.012])
      .box([0.016, 0.06, 0.012], tint(look.cloth, 0.85), [s * 0.085 * w, 0.02, -0.117]);
  }
  const shoulderX = 0.212 * w;
  sleeve(b, look, v(shoulderX, 0.455, 0), v(0.1, 0.29, -0.24));
  sleeve(b, look, v(-shoulderX, 0.455, 0), v(0.07, 0.31, -0.52));
  return b.geometry();
}

/** Upper leg; origin at the hip joint. */
function thighGeometry(look: CharacterLook, side: number): THREE.BufferGeometry {
  const cloth = fabric(look.cloth);
  const flap = tint(look.cloth, 0.84);
  return new PartBuilder()
    .add(
      loft([
        { y: 0.03, w: 0.05, d: 0.07 }, { y: -0.01, w: 0.082, d: 0.1 }, { y: -0.08, w: 0.09, d: 0.105 }, { y: -0.16, w: 0.085, d: 0.098 },
        { y: -0.24, w: 0.078, d: 0.09 }, { y: -0.32, w: 0.071, d: 0.082 }, { y: -0.38, w: 0.066, d: 0.076 }, { y: -0.44, w: 0.058, d: 0.066 },
      ], { sides: 18, square: 2.4, folds: 0.004 }),
      cloth,
    )
    .ball(0.064, cloth, [0, -THIGH, 0])
    .pad([0.03, 0.14, 0.12], cloth, [side * 0.085, -0.2, 0], [0, 0, side * 0.05], 0.01)
    .pad([0.036, 0.035, 0.126], flap, [side * 0.087, -0.142, 0], [0, 0, side * 0.05], 0.008)
    .pad([0.08, 0.1, 0.02], cloth, [side * 0.01, -0.2, -0.093], [0.08, 0, 0], 0.008)
    .pad([0.084, 0.028, 0.024], flap, [side * 0.01, -0.157, -0.097], [0.08, 0, 0], 0.006)
    .geometry();
}

/** Lower leg with the knee pad; origin at the knee joint. */
function shinGeometry(look: CharacterLook): THREE.BufferGeometry {
  const cloth = fabric(look.cloth);
  return new PartBuilder()
    .add(
      loft([
        { y: 0.02, w: 0.06, d: 0.068 }, { y: -0.05, w: 0.064, d: 0.074, z: 0.006 }, { y: -0.12, w: 0.066, d: 0.078, z: 0.01 },
        { y: -0.18, w: 0.063, d: 0.073, z: 0.008 }, { y: -0.23, w: 0.058, d: 0.066, z: 0.004 }, { y: -0.27, w: 0.062, d: 0.068 }, { y: -0.285, w: 0.05, d: 0.055 },
      ], { sides: 16, square: 2.3, folds: 0.004 }),
      cloth,
    )
    // Knee pad: shell, raised plate, straps.
    .add(
      loft([
        { y: -0.105, w: 0.045, d: 0.03, z: -0.06 }, { y: -0.075, w: 0.062, d: 0.042, z: -0.058 }, { y: 0, w: 0.068, d: 0.052, z: -0.052 },
        { y: 0.05, w: 0.06, d: 0.042, z: -0.052 }, { y: 0.075, w: 0.042, d: 0.026, z: -0.056 },
      ], { sides: 16, square: 2.8 }),
      BLACK,
    )
    .add(loft([{ y: -0.065, w: 0.034, d: 0.02, z: -0.09 }, { y: -0.01, w: 0.045, d: 0.026, z: -0.088 }, { y: 0.045, w: 0.034, d: 0.02, z: -0.084 }], { sides: 12, square: 3 }), PLASTIC)
    .add(loft([{ y: -0.085, w: 0.07, d: 0.08, z: 0.006 }, { y: -0.063, w: 0.07, d: 0.08, z: 0.006 }], { sides: 16 }), BLACK)
    // Boot shaft.
    .add(
      loft([{ y: -0.255, w: 0.054, d: 0.06, z: 0.004 }, { y: -0.3, w: 0.052, d: 0.06, z: 0.004 }, { y: -0.37, w: 0.047, d: 0.06, z: 0 }, { y: -SHIN - 0.02, w: 0.045, d: 0.06 }], { sides: 16 }),
      BOOT,
    )
    .add(loft([{ y: -0.268, w: 0.058, d: 0.064, z: 0.004 }, { y: -0.25, w: 0.058, d: 0.064, z: 0.004 }], { sides: 16 }), tint(BOOT, 0.7))
    .geometry();
}

/** Boot; origin at the ankle joint, sole at -ANKLE. */
function footGeometry(): THREE.BufferGeometry {
  const b = new PartBuilder()
    .add(
      loft([
        { y: -0.06, w: 0.05, d: 0.128, z: -0.042 }, { y: -0.035, w: 0.049, d: 0.122, z: -0.04 }, { y: -0.012, w: 0.046, d: 0.095, z: -0.02 },
        { y: 0.012, w: 0.045, d: 0.066, z: 0 }, { y: 0.04, w: 0.045, d: 0.058, z: 0 },
      ], { sides: 18, square: 2.5 }),
      BOOT,
    )
    .add(loft([{ y: -ANKLE, w: 0.054, d: 0.135, z: -0.043 }, { y: -0.056, w: 0.055, d: 0.136, z: -0.043 }], { sides: 18, square: 2.7 }), SOLE);
  for (let i = 0; i < 4; i++) b.box([0.05, 0.005, 0.008], 0x55504a, [0, -0.006 + i * 0.015, -0.098 + i * 0.013], [0.7, 0, i % 2 ? 0.25 : -0.25]);
  return b.geometry();
}

type BodyPart = "torso" | "head" | "leftThigh" | "rightThigh" | "shin" | "foot";
/** Grid the distant version of a body snaps to, in meters. */
const FAR_CELL = 0.05;

/** Built once per outfit and shared by every player wearing it. */
const cache = new Map<string, Record<BodyPart, THREE.BufferGeometry>>();
let material: THREE.Material | undefined;

function bodyGeometry(look: CharacterLook): Record<BodyPart, THREE.BufferGeometry> {
  const key = Object.values(look).join("|");
  let parts = cache.get(key);
  if (!parts) {
    parts = {
      torso: torsoGeometry(look),
      head: headGeometry(look.headId, look.cloth, look.vest),
      leftThigh: thighGeometry(look, -1),
      rightThigh: thighGeometry(look, 1),
      shin: shinGeometry(look),
      foot: footGeometry(),
    };
    cache.set(key, parts);
  }
  return parts;
}

/** Fresh meshes for posing, sharing the cached geometry and one material. */
export function buildHumanoid(look: CharacterLook): CharacterRig {
  const mat = (material ??= surface({ vertexColors: true, roughness: 0.82 }));
  const g = bodyGeometry(look);
  const parts: { mesh: THREE.Mesh; near: THREE.BufferGeometry }[] = [];
  const mesh = (geometry: THREE.BufferGeometry, y: number) => {
    const m = new THREE.Mesh(geometry, mat);
    m.castShadow = true;
    m.position.y = y;
    parts.push({ mesh: m, near: geometry });
    return m;
  };
  const root = new THREE.Group();
  const torso = mesh(g.torso, HIP_HEIGHT);
  const head = mesh(g.head, 0.58);
  const hands = new THREE.Group();
  hands.position.set(0.1, 0.36, -0.36);
  torso.add(head, hands);
  const leg = (thighGeo: THREE.BufferGeometry, x: number): Leg => {
    const thigh = mesh(thighGeo, HIP_HEIGHT);
    thigh.position.x = x;
    const shin = mesh(g.shin, -THIGH);
    const foot = mesh(g.foot, -SHIN);
    shin.add(foot);
    thigh.add(shin);
    return { thigh, shin, foot };
  };
  const legs: [Leg, Leg] = [leg(g.leftThigh, -0.095), leg(g.rightThigh, 0.095)];
  root.add(torso, legs[0].thigh, legs[1].thigh);
  let isFar = false;
  const setFar = (far: boolean) => {
    if (far === isFar) return;
    isFar = far;
    for (const p of parts) p.mesh.geometry = far ? distantVersion(p.near, FAR_CELL) : p.near;
  };
  return { root, torso, head, legs, hands, setFar };
}
