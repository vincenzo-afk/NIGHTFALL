import * as THREE from "three";
import type { MapBlockKind, MapConfig } from "@nightfall/protocol";
import { noiseTexture } from "../geometry";
import { surface } from "../materials";

const CONTAINER_COLORS = [0xa8482f, 0x2f6b78, 0xb98a34];

const shade = (ctx: CanvasRenderingContext2D, alpha: number, x: number, y: number, w: number, h: number) => {
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.fillRect(x, y, w, h);
};

function materials(): Record<MapBlockKind, THREE.Material> {
  const make = (map: THREE.Texture, metalness: number, roughness: number) =>
    surface({ map, metalness, roughness });
  return {
    // White base so the per-instance paint color shows through.
    container: make(
      noiseTexture("#e8e4de", 0.12, (ctx, s) => {
        for (let x = 0; x < s; x += 16) shade(ctx, 0.32, x, 0, 6, s);
        shade(ctx, 0.45, 0, 0, s, 9);
        shade(ctx, 0.45, 0, s - 9, s, 9);
      }),
      0.25,
      0.65,
    ),
    wall: make(
      noiseTexture("#a39a8c", 0.14, (ctx, s) => {
        for (let y = 0; y < s; y += 64) shade(ctx, 0.25, 0, y, s, 2);
        shade(ctx, 0.25, 0, 0, 2, s);
      }),
      0,
      0.95,
    ),
    crate: make(
      noiseTexture("#9a7142", 0.16, (ctx, s) => {
        for (let y = 0; y < s; y += 42) shade(ctx, 0.4, 0, y, s, 3);
        ctx.strokeStyle = "#5d4224";
        ctx.lineWidth = 26;
        ctx.strokeRect(0, 0, s, s);
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(0, s);
        ctx.lineTo(s, 0);
        ctx.stroke();
      }),
      0,
      0.85,
    ),
    pillar: make(noiseTexture("#8b8378", 0.15), 0, 0.9),
    catwalk: make(
      noiseTexture("#5c6066", 0.12, (ctx, s) => {
        for (let i = 0; i < s; i += 16) {
          shade(ctx, 0.35, i, 0, 3, s);
          shade(ctx, 0.35, 0, i, s, 3);
        }
      }),
      0.6,
      0.5,
    ),
  };
}

/** Assembles a map from config data; one instanced draw call per block kind. */
export function buildMap(map: MapConfig): THREE.Group {
  const group = new THREE.Group();
  const byKind = materials();
  const unit = new THREE.BoxGeometry(1, 1, 1);

  for (const kind of Object.keys(byKind) as MapBlockKind[]) {
    const blocks = map.blocks.filter((b) => b.kind === kind);
    if (blocks.length === 0) continue;
    const mesh = new THREE.InstancedMesh(unit, byKind[kind], blocks.length);
    const matrix = new THREE.Matrix4();
    blocks.forEach(({ position: p, size: s, variant }, i) => {
      matrix.makeScale(s.x, s.y, s.z).setPosition(p.x, p.y + s.y / 2, p.z);
      mesh.setMatrixAt(i, matrix);
      const color = kind === "container" ? CONTAINER_COLORS[variant % CONTAINER_COLORS.length]! : 0xffffff;
      mesh.setColorAt(i, new THREE.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }

  const { min, max } = map.bounds;
  const sand = noiseTexture("#c49a68", 0.1);
  sand.repeat.set((max.x - min.x) / 6, (max.z - min.z) / 6);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(max.x - min.x, max.z - min.z).rotateX(-Math.PI / 2),
    surface({ map: sand, roughness: 1 }),
  );
  ground.position.set((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
  ground.receiveShadow = true;
  group.add(ground);
  return group;
}
