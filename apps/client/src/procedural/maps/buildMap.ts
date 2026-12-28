import * as THREE from "three";
import type { MapBlock, MapBlockKind, MapConfig } from "@nightfall/protocol";
import { noiseTexture } from "../geometry";
import { surface } from "../materials";
import { ANIMALS, columnGeometry, scatterGeometry, treeGeometry } from "./props";
import { THEMES, type Theme } from "./themes";

const CONTAINER_COLORS = [0xa8482f, 0x2f6b78, 0xb98a34];
const ROOF_COLORS = [0x4c7a52, 0xd8574a];
const WALL_COLORS = [0xffffff, 0xf0c9a0];

/** Repeats the texture every `meters` in world space, however large each block is. */
function tileByWorldSize(material: THREE.Material, meters: number): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `#include <uv_vertex>
      #if defined( USE_MAP ) && defined( USE_INSTANCING )
        vec3 blockAt = ( instanceMatrix * vec4( position, 1.0 ) ).xyz / ${meters.toFixed(2)};
        vMapUv = abs( normal.y ) > 0.5 ? blockAt.xz : abs( normal.x ) > abs( normal.z ) ? blockAt.zy : blockAt.xy;
      #endif`,
    );
  };
  material.customProgramCacheKey = () => `tile-${meters}`;
}

function tint(theme: MapConfig["theme"], { kind, variant }: MapBlock): number {
  const pick = (colors: number[]) => colors[variant % colors.length]!;
  if (kind === "container") return pick(CONTAINER_COLORS);
  if (theme !== "park") return 0xffffff;
  return kind === "roof" ? pick(ROOF_COLORS) : kind === "wall" ? pick(WALL_COLORS) : 0xffffff;
}

function instanced(
  geometry: THREE.BufferGeometry, material: THREE.Material, blocks: MapBlock[], theme: MapConfig["theme"],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, blocks.length);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  blocks.forEach((block, i) => {
    const { position: p, size: s } = block;
    matrix.makeScale(s.x, s.y, s.z).setPosition(p.x, p.y + s.y / 2, p.z);
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color.setHex(tint(theme, block)));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Tufts or stones on open ground: decoration only, never inside a block or on a path. */
function scatter(map: MapConfig, theme: Theme, perHundredSqm: number): THREE.InstancedMesh | null {
  const { min, max } = map.bounds;
  const count = Math.round((((max.x - min.x) * (max.z - min.z)) / 100) * perHundredSqm);
  if (count === 0) return null;
  const mesh = new THREE.InstancedMesh(scatterGeometry(theme.scatter), surface({ vertexColors: true, roughness: 1 }), count);
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const covered = (x: number, z: number) =>
    map.blocks.some((b) => b.position.y < 0.5 && Math.abs(x - b.position.x) < b.size.x / 2 + 0.2 && Math.abs(z - b.position.z) < b.size.z / 2 + 0.2) ||
    map.paths.some((p) => Math.abs(x - p.x) < p.width / 2 && Math.abs(z - p.z) < p.depth / 2);
  for (let i = 0, tries = 0; i < count && tries < count * 8; tries++) {
    const x = min.x + Math.random() * (max.x - min.x);
    const z = min.z + Math.random() * (max.z - min.z);
    if (covered(x, z)) continue;
    const scale = 0.7 + Math.random() * 0.8;
    matrix.compose(new THREE.Vector3(x, min.y, z), turn.setFromAxisAngle(up, Math.random() * 6.28), new THREE.Vector3(scale, scale, scale));
    mesh.setMatrixAt(i++, matrix);
  }
  mesh.receiveShadow = true;
  return mesh;
}

/** Assembles a map from config data; one instanced draw call per kind of block. */
export function buildMap(map: MapConfig, scatterDensity = 0): THREE.Group {
  const group = new THREE.Group();
  const theme = THEMES[map.theme];
  const looks = theme.materials();
  const unit = new THREE.BoxGeometry(1, 1, 1);

  for (const kind of new Set(map.blocks.map((b) => b.kind))) {
    const look = looks[kind];
    if (!look) throw new Error(`Theme "${map.theme}" has no look for "${kind}" blocks`);
    if (look.tile) tileByWorldSize(look.material, look.tile);
    const blocks = map.blocks.filter((b) => b.kind === kind);
    if (kind === "animal") {
      ANIMALS.forEach((model, variant) => {
        const herd = blocks.filter((b) => b.variant % ANIMALS.length === variant);
        if (herd.length > 0) group.add(instanced(model(), look.material, herd, map.theme));
      });
      continue;
    }
    group.add(instanced(geometryFor(kind, map.theme, unit), look.material, blocks, map.theme));
  }

  const { min, max } = map.bounds;
  const plane = (texture: THREE.Texture, w: number, d: number) => {
    texture.repeat.set(w / 6, d / 6);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), surface({ map: texture, roughness: 1 }));
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  plane(noiseTexture(theme.ground, 0.1), max.x - min.x, max.z - min.z).position.set((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);

  if (map.paths.length > 0) {
    // All paths share one draw call; the offset keeps them from flickering against the ground.
    const material = surface({ map: noiseTexture(theme.path, 0.12), roughness: 1 });
    Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    tileByWorldSize(material, 5);
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material, map.paths.length);
    const matrix = new THREE.Matrix4();
    map.paths.forEach((p, i) => mesh.setMatrixAt(i, matrix.makeScale(p.width, 1, p.depth).setPosition(p.x, min.y + 0.005, p.z)));
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const loose = scatter(map, theme, scatterDensity);
  if (loose) group.add(loose);
  return group;
}

function geometryFor(kind: MapBlockKind, theme: MapConfig["theme"], unit: THREE.BufferGeometry): THREE.BufferGeometry {
  if (kind === "tree") return treeGeometry();
  if (kind === "pillar" && theme === "temple") return columnGeometry();
  return unit;
}

/** Frees everything a built map holds on the GPU. */
export function disposeMap(group: THREE.Group): void {
  group.removeFromParent();
  group.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    const material = node.material as THREE.MeshLambertMaterial;
    material.map?.dispose();
    material.dispose();
    if (node instanceof THREE.InstancedMesh) node.dispose();
  });
}

/** Gradient sky dome; the scene manager keeps it centered on the camera. */
export function buildSky(radius: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const geometry = new THREE.SphereGeometry(radius, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6);
  geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(geometry.getAttribute("position").count * 3), 3));
  const sky = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

export function paintSky(sky: THREE.Mesh, { top, horizon }: Theme["sky"]): void {
  const position = sky.geometry.getAttribute("position");
  const color = sky.geometry.getAttribute("color");
  const a = new THREE.Color(horizon);
  const b = new THREE.Color(top);
  const c = new THREE.Color();
  const radius = Math.hypot(position.getX(0), position.getY(0), position.getZ(0));
  for (let i = 0; i < position.count; i++) {
    c.lerpColors(a, b, Math.min(1, Math.max(0, position.getY(i) / radius) ** 0.6 * 1.15));
    color.setXYZ(i, c.r, c.g, c.b);
  }
  color.needsUpdate = true;
}
