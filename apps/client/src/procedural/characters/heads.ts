import * as THREE from "three";
import { loft, PartBuilder, type Paint } from "../geometry";

const SKIN = 0xa9765a;
const STUBBLE = 0x7d5745;
const HAIR = 0x241a14;
const BLACK = 0x1f2022;
const GOLD = 0xd9a62e;
const IRIS = 0x3b2a1c;

/** Skull with stubble and short hair painted by position. The face looks toward -Z. */
function face(b: PartBuilder): void {
  const skin: Paint = (x, y, z) => {
    if (y > 0.205 || (y > 0.12 && z > 0.035)) return HAIR;
    if (y < 0.098 && z < 0.02 && !(Math.abs(x) < 0.022 && y > 0.07)) return STUBBLE;
    return SKIN;
  };
  b.add(
    loft([
      { y: 0.018, w: 0.022, d: 0.022, z: -0.058 }, { y: 0.03, w: 0.042, d: 0.045, z: -0.042 },
      { y: 0.05, w: 0.055, d: 0.066, z: -0.026 }, { y: 0.075, w: 0.063, d: 0.08, z: -0.014 },
      { y: 0.1, w: 0.069, d: 0.09, z: -0.005 }, { y: 0.125, w: 0.073, d: 0.095, z: 0 },
      { y: 0.15, w: 0.075, d: 0.097, z: 0.002 }, { y: 0.18, w: 0.076, d: 0.099, z: 0.003 },
      { y: 0.21, w: 0.072, d: 0.093, z: 0.006 }, { y: 0.235, w: 0.058, d: 0.075, z: 0.009 },
      { y: 0.252, w: 0.036, d: 0.046, z: 0.01 }, { y: 0.258, w: 0.012, d: 0.016, z: 0.01 },
    ], { sides: 22, square: 2.15 }),
    skin,
  )
    .tube(0.052, 0.062, 0.14, SKIN, [0, 0.005, 0.01])
    // Nose: a wedge from brow to tip, with soft nostrils.
    .add(
      loft([{ y: 0.1, w: 0.0155, d: 0.012, z: -0.096 }, { y: 0.107, w: 0.0135, d: 0.0165, z: -0.098 }, { y: 0.122, w: 0.0095, d: 0.013, z: -0.097 }, { y: 0.15, w: 0.0075, d: 0.008, z: -0.093 }, { y: 0.165, w: 0.009, d: 0.006, z: -0.091 }], { sides: 12, square: 2 }),
      SKIN,
    )
    // Lips.
    .ball(0.021, 0x74433a, [0, 0.0815, -0.0905], [1, 0.17, 0.35])
    .ball(0.018, 0x8d5649, [0, 0.0755, -0.0895], [1, 0.2, 0.35]);
  for (const s of [-1, 1]) {
    // Shadowed socket, eye, iris, upper lid, brow, ear.
    b.ball(0.0165, 0x7e5542, [s * 0.031, 0.1425, -0.0815], [1.15, 0.72, 0.62])
      .ball(0.0095, 0xd9cfc4, [s * 0.031, 0.1405, -0.0852], [1.15, 0.6, 0.75])
      .ball(0.0048, IRIS, [s * 0.031, 0.1405, -0.0915], [1, 1, 0.45])
      .box([0.026, 0.0045, 0.008], 0x6b4636, [s * 0.031, 0.1475, -0.0905], [0.2, s * -0.25, 0])
      .box([0.036, 0.007, 0.01], HAIR, [s * 0.031, 0.158, -0.0915], [0.1, s * -0.28, s * 0.12])
      .ball(0.02, SKIN, [s * 0.077, 0.135, 0.008], [0.4, 1.15, 0.75]);
  }
}

function helmet(b: PartBuilder, shell: number): void {
  b.add(
    loft([
      { y: 0.166, w: 0.1, d: 0.122, z: 0.012 }, { y: 0.18, w: 0.103, d: 0.126, z: 0.01 },
      { y: 0.215, w: 0.1, d: 0.122, z: 0.01 }, { y: 0.25, w: 0.086, d: 0.105, z: 0.012 },
      { y: 0.276, w: 0.06, d: 0.074, z: 0.014 }, { y: 0.29, w: 0.026, d: 0.034, z: 0.014 },
    ], { sides: 24, square: 2.2 }),
    shell,
  )
    .add(loft([{ y: 0.12, w: 0.094, d: 0.05, z: 0.082 }, { y: 0.175, w: 0.101, d: 0.056, z: 0.08 }], { sides: 18 }), shell)
    // Night-vision mount.
    .pad([0.052, 0.046, 0.014], BLACK, [0, 0.222, -0.113], [0.2, 0, 0], 0.005)
    .pad([0.026, 0.03, 0.018], 0x34363a, [0, 0.219, -0.123], [0.2, 0, 0], 0.004)
    .box([0.012, 0.004, 0.1], BLACK, [0, 0.287, -0.02], [0.05, 0, 0])
    .box([0.05, 0.018, 0.012], BLACK, [0, 0.222, 0.134]);
  for (const s of [-1, 1]) {
    b.box([0.01, 0.018, 0.13], BLACK, [s * 0.105, 0.19, 0.012])
      .box([0.014, 0.024, 0.022], 0x34363a, [s * 0.109, 0.19, -0.045])
      // Headset cup.
      .tube(0.034, 0.038, 0.026, shell, [s * 0.09, 0.122, 0.008], [0, 0, Math.PI / 2])
      .tube(0.024, 0.024, 0.034, BLACK, [s * 0.093, 0.122, 0.008], [0, 0, Math.PI / 2])
      // Chin strap.
      .rod(new THREE.Vector3(s * 0.082, 0.15, -0.03), new THREE.Vector3(s * 0.054, 0.05, -0.05), 0.0045, BLACK)
      .rod(new THREE.Vector3(s * 0.054, 0.05, -0.05), new THREE.Vector3(0, 0.026, -0.088), 0.0045, BLACK);
  }
  b.rod(new THREE.Vector3(-0.085, 0.1, -0.02), new THREE.Vector3(-0.036, 0.068, -0.1), 0.003, BLACK)
    .ball(0.008, BLACK, [-0.034, 0.068, -0.102]);
}

/** Hood shell: an egg open at the front, with a rolled edge and a drape onto the shoulders. */
function hood(b: PartBuilder, cloth: number): void {
  const columns = 18;
  const rows = 11;
  const point = (row: number, column: number, scale: number) => {
    const theta = (row / rows) * Math.PI * 0.86;
    // Half-angle of the face opening: closed at the crown, wide beside the face.
    const open = 0.92 * Math.min(1, Math.max(0, theta / Math.PI - 0.12) / 0.2) ** 0.6;
    const phi = Math.PI * 1.5 + open + (column / columns) * (Math.PI * 2 - open * 2);
    const r = 0.14 * scale;
    const y = Math.cos(theta) * r;
    // The crown narrows and leans forward over the brow.
    return new THREE.Vector3(Math.cos(phi) * Math.sin(theta) * r * (y > 0 ? 1 - y * 1.6 : 1), y * 1.26, Math.sin(phi) * Math.sin(theta) * r * 1.02 - Math.max(0, y) * 0.24);
  };
  const shell = (scale: number) => {
    const g = new THREE.SphereGeometry(1, columns, rows);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) p.setXYZ(i, ...point(Math.floor(i / (columns + 1)), i % (columns + 1), scale).toArray());
    // Columns run the opposite way to the source sphere, so turn the faces outward.
    g.setIndex([...g.index!.array].reverse());
    g.computeVertexNormals();
    return g;
  };
  const inner = shell(0.95);
  inner.setIndex([...inner.index!.array].reverse());
  inner.computeVertexNormals();
  const dark = new THREE.Color(cloth).multiplyScalar(0.35).getHex();
  b.add(shell(1), cloth, [0, 0.145, 0.012]).add(inner, dark, [0, 0.145, 0.012]);
  // Rolled hem along the opening.
  const lift = new THREE.Vector3(0, 0.145, 0.012);
  for (const column of [0, columns]) {
    for (let row = 2; row < rows; row++) b.rod(point(row, column, 1).add(lift), point(row + 1, column, 1).add(lift), 0.0055, cloth);
  }
  b.add(
    loft([{ y: -0.075, w: 0.155, d: 0.115, z: 0.02 }, { y: -0.035, w: 0.125, d: 0.105, z: 0.02 }, { y: 0.01, w: 0.088, d: 0.09, z: 0.022 }, { y: 0.04, w: 0.075, d: 0.05, z: 0.05 }], { sides: 22, folds: 0.003 }),
    cloth,
  );
}

function bandana(b: PartBuilder, cloth: number): void {
  const band = new THREE.Color(cloth).multiplyScalar(0.72).getHex();
  b.add(
    loft([
      { y: 0.176, w: 0.081, d: 0.104, z: 0.004 }, { y: 0.2, w: 0.082, d: 0.105, z: 0.004 },
      { y: 0.225, w: 0.072, d: 0.092, z: 0.007 }, { y: 0.25, w: 0.052, d: 0.067, z: 0.01 }, { y: 0.266, w: 0.02, d: 0.026, z: 0.012 },
    ], { sides: 24, square: 2.15, folds: 0.0015 }),
    (_x, y) => (y < 0.202 ? band : cloth),
  )
    .ball(0.018, band, [0, 0.182, 0.115], [1.2, 0.9, 0.8])
    .pad([0.026, 0.1, 0.006], cloth, [-0.018, 0.13, 0.126], [0.25, 0.1, -0.22], 0.003)
    .pad([0.026, 0.12, 0.006], cloth, [0.02, 0.12, 0.13], [0.32, -0.1, 0.18], 0.003);
}

function beanie(b: PartBuilder, cloth: number): void {
  // Knit ribs: alternate the shade around the hat.
  const dark = new THREE.Color(cloth).multiplyScalar(0.78).getHex();
  const ribs: Paint = (x, _y, z) => (Math.round((Math.atan2(z, x) / Math.PI) * 20) % 2 === 0 ? cloth : dark);
  b.add(
    loft([
      { y: 0.2, w: 0.08, d: 0.102, z: 0.006 }, { y: 0.225, w: 0.079, d: 0.1, z: 0.007 },
      { y: 0.255, w: 0.066, d: 0.084, z: 0.01 }, { y: 0.278, w: 0.043, d: 0.055, z: 0.012 }, { y: 0.29, w: 0.014, d: 0.018, z: 0.012 },
    ], { sides: 40, square: 2.1 }),
    ribs,
  ).add(
    loft([
      { y: 0.162, w: 0.082, d: 0.105, z: 0.005 }, { y: 0.168, w: 0.087, d: 0.11, z: 0.005 },
      { y: 0.208, w: 0.087, d: 0.11, z: 0.006 }, { y: 0.215, w: 0.081, d: 0.104, z: 0.006 },
    ], { sides: 40, square: 2.1 }),
    ribs,
  );
}

function crown(b: PartBuilder): void {
  const w = 0.086;
  const d = 0.108;
  const band = (y0: number, y1: number, grow: number) =>
    loft([{ y: y0, w: w + grow, d: d + grow, z: 0.004 }, { y: y1, w: w + grow + 0.002, d: d + grow + 0.002, z: 0.004 }], { sides: 30, square: 2.05 });
  b.add(band(0.196, 0.232, 0), GOLD).add(band(0.193, 0.2, 0.004), 0xb98a1f).add(band(0.228, 0.235, 0.004), 0xb98a1f);
  const points = 8;
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2 - Math.PI / 2;
    const at = (r: number, y: number): [number, number, number] => [Math.cos(a) * (w + r), y, Math.sin(a) * (d + r) + 0.004];
    const tall = i % 2 === 0;
    b.add(new THREE.ConeGeometry(0.014, tall ? 0.055 : 0.036, 5).scale(1, 1, 0.5), GOLD, at(0.002, tall ? 0.26 : 0.25), [0, Math.PI / 2 - a, 0])
      .ball(tall ? 0.008 : 0.006, GOLD, at(0.002, tall ? 0.29 : 0.27))
      .ball(0.0075, tall ? 0x9b1c2c : 0x1d4e89, at(0.004, 0.214));
  }
}

/** Head geometry with its origin at the base of the neck. */
export function headGeometry(headId: string, cloth: number, vest: number): THREE.BufferGeometry {
  const b = new PartBuilder();
  face(b);
  if (headId === "tactical-helmet") helmet(b, vest);
  else if (headId === "hood") hood(b, cloth);
  else if (headId === "bandana") bandana(b, cloth);
  else if (headId === "beanie") beanie(b, cloth);
  else if (headId === "crown") crown(b);
  else throw new Error(`No head model for "${headId}"`);
  return b.geometry();
}
