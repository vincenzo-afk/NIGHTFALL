import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { buildCharacter } from "../src/procedural/characters";
import { setDetailedMaterials } from "../src/procedural/materials";
import { farWeaponMesh, weaponMesh } from "../src/procedural/weapons/weaponMeshes";

setDetailedMaterials(false); // no canvas textures outside a browser

function cost(root: THREE.Object3D) {
  let triangles = 0;
  let meshes = 0;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const g = node.geometry as THREE.BufferGeometry;
    triangles += (g.index?.count ?? g.getAttribute("position").count) / 3;
    meshes++;
    for (const v of g.getAttribute("position").array) if (!Number.isFinite(v)) throw new Error("bad vertex");
  });
  return { triangles, meshes };
}

describe("model budgets", () => {
  it.each(config.cosmetics.heads.map((h) => h.id))("keeps a character wearing the %s light", (headId) => {
    const { root } = buildCharacter("vanguard", { headId, dyeId: "jet-black" });
    const { triangles, meshes } = cost(root);
    expect(triangles).toBeLessThan(9000);
    expect(meshes).toBeLessThanOrEqual(8);
    const box = new THREE.Box3().setFromObject(root);
    expect(box.min.y).toBeCloseTo(0, 1);
    expect(box.max.y).toBeGreaterThan(1.7);
    expect(box.max.y).toBeLessThan(1.95);
  });

  it.each(["assault-rifle", "sniper-rifle", "shotgun", "p-18-pistol"])("gives other players a one-mesh %s", (id) => {
    const far = cost(farWeaponMesh(id, "default"));
    const near = cost(weaponMesh(id, "default"));
    expect(far.meshes).toBe(1);
    expect(far.triangles).toBeLessThan(7000);
    expect(far.triangles).toBeLessThanOrEqual(near.triangles);
  });

  it("shares geometry between players in the same outfit", () => {
    const outfit = { headId: "hood", dyeId: "olive-drab" };
    const [a, b] = [buildCharacter("phantom", outfit), buildCharacter("phantom", outfit)];
    expect((a.head as THREE.Mesh).geometry).toBe((b.head as THREE.Mesh).geometry);
  });
});
