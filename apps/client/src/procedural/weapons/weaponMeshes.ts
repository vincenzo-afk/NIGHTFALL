import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { clusterSimplify, PartBuilder } from "../geometry";
import { detailedMaterials, surface } from "../materials";
import { create02AssaultRifleModel } from "./models/assaultRifleModel";
import { create04ShotgunModel } from "./models/shotgunModel";
import { create03SniperRifleModel } from "./models/sniperRifleModel";
import { SKIN_TILE, skinMaterial } from "./skins";

/** Real-world length each sculpted model is scaled to, in meters. */
const LENGTH = { "assault-rifle": 0.85, "sniper-rifle": 1.15, shotgun: 0.95 };

/** Share of the surface (largest materials first) that a skin repaints. */
const SKIN_COVERAGE = 0.6;
/** Detail size kept on the cheap copies other players hold, in meters. */
const LOD_CELL = 0.0075;

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Representative color for the single-mesh distant copy. */
  color: THREE.Color;
  skinned: boolean;
}

/** Uvs projected from the side, so skins tile evenly whatever the source model did. */
function projectUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const p = g.getAttribute("position");
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) uv.set([p.getZ(i) / SKIN_TILE, (p.getY(i) + p.getX(i)) / SKIN_TILE], i * 2);
  out.setAttribute("position", p).setAttribute("normal", g.getAttribute("normal"));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.setIndex(g.index);
  return out;
}

function area(g: THREE.BufferGeometry): number {
  const p = g.getAttribute("position");
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let sum = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1).sub(a);
    c.fromBufferAttribute(p, i + 2).sub(a);
    sum += b.cross(c).length() / 2;
  }
  return sum;
}

/**
 * The sculpted models have hundreds of separate parts pointing along +X.
 * Collapse one into a part per material, muzzle toward -Z, centered.
 */
function bake(root: THREE.Object3D, length: number): Part[] {
  root.updateMatrixWorld(true);
  const byMaterial = new Map<THREE.MeshPhysicalMaterial, THREE.BufferGeometry[]>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !node.visible) return;
    const material = node.material as THREE.MeshPhysicalMaterial;
    if (Array.isArray(material) || !material.visible) return;
    const source = node.geometry as THREE.BufferGeometry;
    const flat = source.index ? source.toNonIndexed() : source;
    if (!flat.getAttribute("normal")) flat.computeVertexNormals();
    const count = flat.getAttribute("position").count;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", flat.getAttribute("position").clone());
    g.setAttribute("normal", flat.getAttribute("normal").clone());
    g.setAttribute("uv", flat.getAttribute("uv")?.clone() ?? new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    g.applyMatrix4(node.matrixWorld);
    byMaterial.set(material, [...(byMaterial.get(material) ?? []), g]);
  });

  const merged = [...byMaterial].map(([m, list]) => ({ m, geometry: mergeGeometries(list) }));
  const box = new THREE.Box3();
  for (const { geometry } of merged) box.union(new THREE.Box3().setFromBufferAttribute(geometry.getAttribute("position") as THREE.BufferAttribute));
  const center = box.getCenter(new THREE.Vector3());
  const scale = length / (box.max.x - box.min.x);
  const transform = new THREE.Matrix4()
    .makeRotationY(Math.PI / 2)
    .scale(new THREE.Vector3(scale, scale, scale))
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
  const sized = merged.map((p) => ({ ...p, area: area(p.geometry.applyMatrix4(transform)) })).sort((a, b) => b.area - a.area);
  const total = sized.reduce((sum, p) => sum + p.area, 0);
  let covered = 0;
  return sized.map(({ m, geometry, area }) => {
    const skinned = covered < total * SKIN_COVERAGE;
    covered += area;
    // Standard instead of physical: far cheaper and indistinguishable at this size.
    const material = surface({
      color: m.color, map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap,
      roughness: Math.max(m.roughness, 0.3), metalness: Math.min(m.metalness, 0.6),
      emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, side: m.side,
    });
    return { geometry, material, skinned, color: m.map ? averageColor(m.map).multiply(m.color) : m.color.clone() };
  });
}

function averageColor(texture: THREE.Texture): THREE.Color {
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  ctx.canvas.width = ctx.canvas.height = 1;
  ctx.drawImage(texture.image as CanvasImageSource, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return new THREE.Color().setRGB(r! / 255, g! / 255, b! / 255, THREE.SRGBColorSpace);
}

/** P-18, from primitives per assets/concepts/weapons/12-p-18-pistol.png. */
function pistol(): Part[] {
  const geometry = new PartBuilder()
    .box([0.03, 0.036, 0.2], 0x25282d, [0, 0.03, 0])
    .box([0.026, 0.024, 0.17], 0x3a3f46, [0, 0.002, 0.008])
    .box([0.028, 0.11, 0.045], 0x1b1d20, [0, -0.055, 0.07], [0.22, 0, 0])
    .box([0.006, 0.026, 0.045], 0x1b1d20, [0, -0.022, 0.02])
    .box([0.005, 0.01, 0.008], 0xd8d8d8, [0, 0.053, -0.09])
    .box([0.02, 0.01, 0.008], 0x101113, [0, 0.053, 0.09])
    .add(new THREE.CylinderGeometry(0.007, 0.007, 0.02, 10), 0x0a0a0a, [0, 0.03, -0.105], [Math.PI / 2, 0, 0])
    .geometry();
  const material = surface({ vertexColors: true, roughness: 0.45, metalness: 0.5 });
  return [{ geometry, material, color: new THREE.Color(1, 1, 1), skinned: true }];
}

const builders: Record<string, () => Part[]> = {
  "assault-rifle": () => bake(create02AssaultRifleModel({ disableIdle: true, noTextures: !detailedMaterials() }), LENGTH["assault-rifle"]),
  "sniper-rifle": () => bake(create03SniperRifleModel({ disableIdle: true, textureSize: 256, noTextures: !detailedMaterials() }), LENGTH["sniper-rifle"]),
  shotgun: () => bake(create04ShotgunModel({ disableIdle: true, textureSize: 256, noTextures: !detailedMaterials() }), LENGTH.shotgun),
  "p-18-pistol": pistol,
};

interface Weapon {
  /** Full detail, one mesh per material. `projected` carries the skin uvs. */
  parts: (Part & { projected: THREE.BufferGeometry })[];
  /** One light mesh: skinned faces are white so a skin's own color shows. */
  far: { plain: THREE.BufferGeometry; skinned: THREE.BufferGeometry };
}
const cache = new Map<string, Weapon>();

function load(weaponId: string): Weapon {
  let weapon = cache.get(weaponId);
  if (weapon) return weapon;
  const build = builders[weaponId];
  if (!build) throw new Error(`No mesh for weapon "${weaponId}"`);
  const parts = build();
  const merged = (skinned: boolean) =>
    clusterSimplify(
      mergeGeometries(
        parts.map((part) => {
          const flat = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
          const g = projectUv(flat);
          const own = flat.getAttribute("color");
          const colors = new Float32Array(g.getAttribute("position").count * 3);
          const white = skinned && part.skinned;
          for (let i = 0; i < colors.length; i += 3) {
            if (white) colors.fill(1, i, i + 3);
            else if (own) colors.set([own.getX(i / 3), own.getY(i / 3), own.getZ(i / 3)], i);
            else part.color.toArray(colors, i);
          }
          return g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        }),
      ),
      parts.length > 1 ? LOD_CELL : 0.001,
    );
  const far = { plain: merged(false), skinned: merged(true) };
  weapon = {
    far,
    parts: parts.map((p) => {
      const geometry = p.geometry.index ? p.geometry : mergeVertices(p.geometry, 1e-5);
      return { ...p, geometry, projected: projectUv(geometry) };
    }),
  };
  cache.set(weaponId, weapon);
  return weapon;
}

/** Full-detail weapon for the first-person view and the menu. */
export function weaponMesh(weaponId: string, skinId: string): THREE.Group {
  const skin = skinMaterial(skinId);
  const group = new THREE.Group();
  for (const p of load(weaponId).parts) {
    const painted = skin && p.skinned;
    group.add(new THREE.Mesh(painted ? p.projected : p.geometry, painted ? skin : p.material));
  }
  return group;
}

const farMaterials = new Map<string, THREE.Material>();

/** Single-draw-call weapon for other players' hands. */
export function farWeaponMesh(weaponId: string, skinId: string): THREE.Mesh {
  const { far } = load(weaponId);
  const skin = skinMaterial(skinId);
  let material = farMaterials.get(skinId);
  if (!material) {
    material = skin ? skin.clone() : surface({ roughness: 0.55, metalness: 0.3 });
    (material as THREE.MeshLambertMaterial).vertexColors = true;
    farMaterials.set(skinId, material);
  }
  const mesh = new THREE.Mesh(skin ? far.skinned : far.plain, material);
  mesh.castShadow = true;
  return mesh;
}

/** Distance from the mesh center to the muzzle. */
export function muzzleOffset(weaponId: string): number {
  return (LENGTH[weaponId as keyof typeof LENGTH] ?? 0.22) / 2;
}
