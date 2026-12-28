import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { detailedMaterials } from "./materials";

type Triple = readonly [number, number, number];
/** A flat color, or one chosen per vertex from its position in the part. */
export type Paint = number | ((x: number, y: number, z: number) => number);

/** One cross-section of a lofted shape. */
export interface Ring {
  y: number;
  /** Half width and half depth. */
  w: number;
  d: number;
  /** Center offset. */
  x?: number;
  z?: number;
}

/** Fewer segments on presets with simple materials. */
const segments = (full: number) => (detailedMaterials() ? full : Math.max(6, Math.round(full * 0.6)));

/** Segments around and down a round part: small details need far fewer. */
const roundness = (radius: number): [number, number] =>
  radius < 0.007 ? [5, 3] : radius < 0.016 ? [6, 4] : radius < 0.03 ? [8, 6] : [segments(12), segments(8)];

/**
 * Smooth closed skin through a stack of rounded cross-sections. `square` above 2
 * flattens the sides; `folds` adds cloth-like wrinkles of that depth in meters.
 */
export function loft(rings: Ring[], { sides = 18, square = 2.4, folds = 0 } = {}): THREE.BufferGeometry {
  const n = segments(sides);
  const positions: number[] = [];
  const index: number[] = [];
  rings.forEach((r, row) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const k = (Math.abs(c) ** square + Math.abs(s) ** square) ** (-1 / square);
      // Wrinkles fade out at both ends so joints stay clean.
      const wrinkle = folds * Math.sin((row / (rings.length - 1)) * Math.PI) * Math.sin(row * 2.3 + Math.sin(a * 2 + row) * 1.7);
      positions.push((r.x ?? 0) + c * k * (r.w + wrinkle), r.y, (r.z ?? 0) + s * k * (r.d + wrinkle));
    }
  });
  const flip = rings.at(-1)!.y < rings[0]!.y;
  const tri = (a: number, b: number, c: number) => (flip ? index.push(a, c, b) : index.push(a, b, c));
  for (let row = 0; row < rings.length - 1; row++) {
    for (let i = 0; i < n; i++) {
      const a = row * n + i;
      const b = row * n + ((i + 1) % n);
      tri(a, a + n, b);
      tri(b, a + n, b + n);
    }
  }
  for (const [row, up] of [[0, false], [rings.length - 1, true]] as const) {
    const r = rings[row]!;
    const center = positions.length / 3;
    positions.push(r.x ?? 0, r.y, r.z ?? 0);
    for (let i = 0; i < n; i++) {
      const a = row * n + i;
      const b = row * n + ((i + 1) % n);
      if (up) tri(center, b, a);
      else tri(center, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Box with chamfered edges: 44 triangles, against 108 for three's rounded box. */
function bevelBox(size: Triple, bevel: number): THREE.BufferGeometry {
  const half = size.map((s) => s / 2);
  // Each corner has three points, one per face it belongs to.
  const point = (sign: number[], face: number) => new THREE.Vector3(...sign.map((s, i) => s * (half[i]! - (i === face ? 0 : bevel))));
  const positions: number[] = [];
  const poly = (...points: THREE.Vector3[]) => {
    const [a, b, c] = points as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    // The box is convex around the origin, so outward means away from it.
    if (normal.dot(a) < 0) points.reverse();
    for (let i = 1; i < points.length - 1; i++) for (const p of [points[0]!, points[i]!, points[i + 1]!]) positions.push(p.x, p.y, p.z);
  };
  const signs = [-1, 1];
  const corner = (axis: number, s: number, u: number, v: number) => {
    const sign = [0, 0, 0];
    sign[axis] = s;
    sign[(axis + 1) % 3] = u;
    sign[(axis + 2) % 3] = v;
    return sign;
  };
  for (let axis = 0; axis < 3; axis++) {
    for (const s of signs) poly(...([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) => point(corner(axis, s, u, v), axis)));
    const [f, g] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const u of signs) for (const v of signs) {
      const [p, q] = [corner(axis, -1, u, v), corner(axis, 1, u, v)];
      poly(point(p, f), point(q, f), point(q, g), point(p, g));
    }
  }
  for (const x of signs) for (const y of signs) for (const z of signs) poly(...[0, 1, 2].map((f) => point([x, y, z], f)));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

/** Collects tinted primitives and merges them into a single draw call. */
export class PartBuilder {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(source: THREE.BufferGeometry, paint: Paint, at: Triple = [0, 0, 0], rotation: Triple = [0, 0, 0]): this {
    const g = source.index ? source.toNonIndexed() : source;
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    const position = g.getAttribute("position");
    const colors = new Float32Array(position.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      c.set(typeof paint === "number" ? paint : paint(position.getX(i), position.getY(i), position.getZ(i)));
      c.toArray(colors, i * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...at),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    this.parts.push(g);
    return this;
  }

  box(size: Triple, paint: Paint, at: Triple, rotation?: Triple): this {
    return this.add(new THREE.BoxGeometry(...size), paint, at, rotation);
  }

  /** Box with softened edges, for anything large enough to read up close. */
  pad(size: Triple, paint: Paint, at: Triple, rotation?: Triple, radius = 0.012): this {
    if (!detailedMaterials()) return this.box(size, paint, at, rotation);
    return this.add(bevelBox(size, Math.min(radius, Math.min(...size) / 2.1)), paint, at, rotation);
  }

  ball(radius: number, paint: Paint, at: Triple, scale: Triple = [1, 1, 1]): this {
    return this.add(new THREE.SphereGeometry(radius, ...roundness(radius)).scale(...scale), paint, at);
  }

  tube(top: number, bottom: number, length: number, paint: Paint, at: Triple, rotation?: Triple): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, length, roundness(Math.max(top, bottom))[0]), paint, at, rotation);
  }

  /** Thin straight cord without rounded ends. */
  rod(from: THREE.Vector3, to: THREE.Vector3, radius: number, paint: Paint): this {
    const g = new THREE.CylinderGeometry(radius, radius, from.distanceTo(to) + radius, 5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    return this.add(g, paint, from.clone().lerp(to, 0.5).toArray());
  }

  /** Tapered limb between two points, with rounded joints and optional cloth folds. */
  limb(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, paint: Paint, folds = 0): this {
    const length = from.distanceTo(to);
    const rows = folds > 0 ? 6 : 1;
    const rings = Array.from({ length: rows + 1 }, (_, i) => {
      const t = i / rows;
      const r = r0 + (r1 - r0) * t;
      return { y: length * t, w: r, d: r };
    });
    const g = loft(rings, { sides: roundness(r0)[0], square: 2, folds });
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
    return this.add(g, paint, from.toArray()).ball(r0, paint, from.toArray()).ball(r1, paint, to.toArray());
  }

  /** The merged, tinted, indexed geometry; safe to share between meshes. */
  geometry(): THREE.BufferGeometry {
    return mergeVertices(mergeGeometries(this.parts), 1e-4);
  }

  build(material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.castShadow = true;
    return mesh;
  }
}

/**
 * Cheap distance version of a model: vertices are snapped to a grid and
 * triangles that collapse are dropped. Expects non-indexed input and returns
 * indexed output with averaged normals, keeping colors and uvs.
 */
export function clusterSimplify(source: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const from = Object.entries(source.attributes) as [string, THREE.BufferAttribute][];
  const p = source.getAttribute("position");
  const n = source.getAttribute("normal");
  const ids = new Map<string, number>();
  const sums: number[][] = [];
  const counts: number[] = [];
  const index: number[] = [];
  const width = from.reduce((sum, [, a]) => sum + a.itemSize, 0);
  const vertex = (i: number): number => {
    // The dominant normal axis is part of the key so opposite faces stay separate.
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    const side = ax >= ay && ax >= az ? (nx > 0 ? 0 : 1) : ay >= az ? (ny > 0 ? 2 : 3) : nz > 0 ? 4 : 5;
    const key = `${Math.round(p.getX(i) / cell)},${Math.round(p.getY(i) / cell)},${Math.round(p.getZ(i) / cell)},${side}`;
    let id = ids.get(key);
    if (id === undefined) {
      ids.set(key, (id = sums.length));
      sums.push(new Array<number>(width).fill(0));
      counts.push(0);
    }
    const sum = sums[id]!;
    let k = 0;
    for (const [, a] of from) for (let c = 0; c < a.itemSize; c++) sum[k++]! += a.array[i * a.itemSize + c]!;
    counts[id]!++;
    return id;
  };
  const seen = new Set<string>();
  const place = (id: number) => sums[id]!.slice(0, 3).map((v) => Math.round(v / counts[id]! / 1e-5)).join();
  const triangles: number[][] = [];
  for (let i = 0; i < p.count; i += 3) triangles.push([vertex(i), vertex(i + 1), vertex(i + 2)]);
  for (const t of triangles) {
    const [a, b, c] = t as [number, number, number];
    if (a === b || b === c || a === c || new Set([place(a), place(b), place(c)]).size < 3) continue;
    const key = [...t].sort((x, y) => x - y).join();
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  let offset = 0;
  for (const [name, a] of from) {
    const data = new Float32Array(sums.length * a.itemSize);
    sums.forEach((sum, i) => {
      for (let c = 0; c < a.itemSize; c++) data[i * a.itemSize + c] = sum[offset + c]! / counts[i]!;
    });
    offset += a.itemSize;
    out.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize));
  }
  out.setIndex(index);
  out.normalizeNormals();
  return out;
}

const distant = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Simplified copy of a shared model for players far away, built once per model. */
export function distantVersion(geometry: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  let far = distant.get(geometry);
  if (!far) distant.set(geometry, (far = clusterSimplify(geometry.index ? geometry.toNonIndexed() : geometry, cell)));
  return far;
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
