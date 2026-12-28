import * as THREE from "three";

let detailed = true;

/** Set once from the graphics preset, before anything is built. */
export function setDetailedMaterials(value: boolean): void {
  detailed = value;
}

export function detailedMaterials(): boolean {
  return detailed;
}

/** PBR material, or a cheap diffuse one on presets with simple materials. */
export function surface(p: THREE.MeshStandardMaterialParameters): THREE.Material {
  if (detailed) return new THREE.MeshStandardMaterial(p);
  const { color = 0xffffff, map = null, vertexColors = false, emissive = 0, emissiveIntensity = 1, side = THREE.FrontSide, emissiveMap = null } = p;
  return new THREE.MeshLambertMaterial({ color, map, vertexColors, emissive, emissiveIntensity, emissiveMap, side });
}
