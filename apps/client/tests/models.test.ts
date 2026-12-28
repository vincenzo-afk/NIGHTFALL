import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { config } from "../src/config";
import { buildCharacter } from "../src/procedural/characters";
import { setDetailedMaterials } from "../src/procedural/materials";
import { ANIMALS, columnGeometry, scatterGeometry, treeGeometry } from "../src/procedural/maps/props";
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

  it("draws distant players with a much lighter body of the same size", () => {
    const rig = buildCharacter("sentinel", { headId: "tactical-helmet", dyeId: "olive-drab" }, "red");
    const near = cost(rig.root).triangles;
    const box = () => new THREE.Box3().setFromObject(rig.root).getSize(new THREE.Vector3());
    const size = box();
    rig.setFar(true);
    expect(cost(rig.root).triangles).toBeLessThan(near * 0.5);
    expect(box().distanceTo(size)).toBeLessThan(0.08);
    rig.setFar(false);
    expect(cost(rig.root).triangles).toBe(near);
  });

  it("keeps map props light and inside a sensible box", () => {
    const models = { elephant: ANIMALS[0](), giraffe: ANIMALS[1](), column: columnGeometry(), tree: treeGeometry(), grass: scatterGeometry("grass"), stones: scatterGeometry("stones") };
    for (const [name, geometry] of Object.entries(models)) {
      const { triangles } = cost(new THREE.Mesh(geometry));
      expect(triangles, name).toBeLessThan(name === "grass" || name === "stones" ? 60 : 2500);
    }
    // Solid props must fill the collider they stand for, give or take a tail or a tusk.
    for (const name of ["elephant", "giraffe", "column"] as const) {
      const size = new THREE.Box3().setFromBufferAttribute(models[name].getAttribute("position") as THREE.BufferAttribute).getSize(new THREE.Vector3());
      for (const axis of ["x", "y", "z"] as const) {
        expect(size[axis], `${name} ${axis}`).toBeGreaterThan(0.75);
        expect(size[axis], `${name} ${axis}`).toBeLessThan(1.25);
      }
    }
  });
});
