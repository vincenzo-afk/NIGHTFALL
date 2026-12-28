import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PartBuilder } from "../geometry";
import { detailedMaterials, surface } from "../materials";
import { create02AssaultRifleModel } from "./models/assaultRifleModel";
import { create04ShotgunModel } from "./models/shotgunModel";
import { create03SniperRifleModel } from "./models/sniperRifleModel";

/** Real-world length each sculpted model is scaled to, in meters. */
const LENGTH = { "assault-rifle": 0.85, "sniper-rifle": 1.15, shotgun: 0.95 };

/**
 * The sculpted models have hundreds of separate parts pointing along +X.
 * Collapse one into a mesh per material, muzzle toward -Z, centered.
 */
function bake(root: THREE.Object3D, length: number): THREE.Group {
  root.updateMatrixWorld(true);
  const byMaterial = new Map<THREE.MeshPhysicalMaterial, THREE.BufferGeometry[]>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !node.visible) return;
    const material = node.material as THREE.MeshPhysicalMaterial;
    if (Array.isArray(material) || !material.visible) return;
    const source = node.geometry as THREE.BufferGeometry;
    const g = source.index ? source.toNonIndexed() : source.clone();
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const count = g.getAttribute("position").count;
    if (!g.getAttribute("uv")) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    for (const name of Object.keys(g.attributes)) {
      if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
    }
    g.morphAttributes = {};
    g.applyMatrix4(node.matrixWorld);
    byMaterial.set(material, [...(byMaterial.get(material) ?? []), g]);
  });

  const group = new THREE.Group();
  for (const [m, geometries] of byMaterial) {
    // Standard instead of physical: far cheaper and indistinguishable at this size.
    const material = surface({
      color: m.color, map: m.map, normalMap: m.normalMap, roughnessMap: m.roughnessMap,
      roughness: Math.max(m.roughness, 0.3), metalness: Math.min(m.metalness, 0.6),
      emissive: m.emissive, emissiveIntensity: m.emissiveIntensity, side: m.side,
    });
    group.add(new THREE.Mesh(mergeGeometries(geometries), material));
  }
  const box = new THREE.Box3().setFromObject(group);
  const center = box.getCenter(new THREE.Vector3());
  const scale = length / (box.max.x - box.min.x);
  const transform = new THREE.Matrix4()
    .makeRotationY(Math.PI / 2)
    .scale(new THREE.Vector3(scale, scale, scale))
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
  for (const child of group.children) (child as THREE.Mesh).geometry.applyMatrix4(transform);
  return group;
}

/** P-18, from primitives per assets/concepts/weapons/12-p-18-pistol.png. */
function pistol(): THREE.Group {
  const mesh = new PartBuilder()
    .box([0.03, 0.036, 0.2], 0x25282d, [0, 0.03, 0])
    .box([0.026, 0.024, 0.17], 0x3a3f46, [0, 0.002, 0.008])
    .box([0.028, 0.11, 0.045], 0x1b1d20, [0, -0.055, 0.07], [0.22, 0, 0])
    .box([0.006, 0.026, 0.045], 0x1b1d20, [0, -0.022, 0.02])
    .box([0.005, 0.01, 0.008], 0xd8d8d8, [0, 0.053, -0.09])
    .box([0.02, 0.01, 0.008], 0x101113, [0, 0.053, 0.09])
    .add(new THREE.CylinderGeometry(0.007, 0.007, 0.02, 10), 0x0a0a0a, [0, 0.03, -0.105], [Math.PI / 2, 0, 0])
    .build(surface({ vertexColors: true, roughness: 0.45, metalness: 0.5 }));
  return new THREE.Group().add(mesh);
}

const builders: Record<string, () => THREE.Group> = {
  "assault-rifle": () => bake(create02AssaultRifleModel({ disableIdle: true, noTextures: !detailedMaterials() }), LENGTH["assault-rifle"]),
  "sniper-rifle": () => bake(create03SniperRifleModel({ disableIdle: true, textureSize: 256, noTextures: !detailedMaterials() }), LENGTH["sniper-rifle"]),
  shotgun: () => bake(create04ShotgunModel({ disableIdle: true, textureSize: 256, noTextures: !detailedMaterials() }), LENGTH.shotgun),
  "p-18-pistol": pistol,
};
const cache = new Map<string, THREE.Group>();

/** A clone sharing geometry and materials with every other copy of the weapon. */
export function weaponMesh(weaponId: string): THREE.Group {
  let original = cache.get(weaponId);
  if (!original) {
    const build = builders[weaponId];
    if (!build) throw new Error(`No mesh for weapon "${weaponId}"`);
    original = build();
    cache.set(weaponId, original);
  }
  return original.clone();
}

/** Distance from the mesh center to the muzzle. */
export function muzzleOffset(weaponId: string): number {
  return (LENGTH[weaponId as keyof typeof LENGTH] ?? 0.22) / 2;
}
