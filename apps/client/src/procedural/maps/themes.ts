import type * as THREE from "three";
import type { MapBlockKind, MapTheme } from "@nightfall/protocol";
import { noiseTexture } from "../geometry";
import { surface } from "../materials";

/** Everything that gives a map its look; collision and layout live in the map's JSON. */
export interface Theme {
  sky: { top: number; horizon: number };
  ambient: { sky: number; ground: number; intensity: number };
  sun: { color: number; intensity: number; position: [number, number, number] };
  ground: string;
  path: string;
  scatter: "stones" | "grass";
  materials(): Partial<Record<MapBlockKind, BlockMaterial>>;
}

export interface BlockMaterial {
  material: THREE.Material;
  /** Meters one texture repeat covers; without it the texture stretches over each face. */
  tile?: number;
}

type Draw = (ctx: CanvasRenderingContext2D, size: number) => void;

const shade = (ctx: CanvasRenderingContext2D, alpha: number, x: number, y: number, w: number, h: number) => {
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.fillRect(x, y, w, h);
};
const make = (base: string, noise: number, draw?: Draw, roughness = 0.9, metalness = 0) =>
  surface({ map: noiseTexture(base, noise, draw), roughness, metalness });

/** Staggered courses with dark joints and slightly uneven stones. */
const masonry = (rows: number, columns: number, joint = 0.32): Draw => (ctx, s) => {
  const h = s / rows;
  const w = s / columns;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const x = (c + (r % 2) / 2) * w;
      shade(ctx, ((r * 7 + c * 13) % 5) * 0.03, x, r * h, w, h);
      if (x + w > s) shade(ctx, ((r * 7 + c * 13) % 5) * 0.03, x - s, r * h, w, h);
      shade(ctx, joint, x, r * h, 3, h);
    }
    shade(ctx, joint, 0, r * h, s, 3);
  }
};
const planks = (count: number, across = false): Draw => (ctx, s) => {
  for (let i = 0; i < count; i++) {
    const at = (i * s) / count;
    if (across) shade(ctx, 0.35, 0, at, s, 4);
    else shade(ctx, 0.35, at, 0, 4, s);
    shade(ctx, ((i * 7) % 4) * 0.04, across ? 0 : at, across ? at : 0, across ? s : s / count, across ? s / count : s);
  }
};
const leaves: Draw = (ctx, s) => {
  const greens = ["#2f5a26", "#3f7331", "#55893c", "#264a20"];
  for (let i = 0; i < 1500; i++) {
    ctx.fillStyle = greens[i % 4]!;
    ctx.beginPath();
    ctx.ellipse(Math.random() * s, Math.random() * s, 7, 3.5, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
};
const crate: Draw = (ctx, s) => {
  for (let y = 0; y < s; y += 42) shade(ctx, 0.4, 0, y, s, 3);
  ctx.strokeStyle = "#5d4224";
  ctx.lineWidth = 26;
  ctx.strokeRect(0, 0, s, s);
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(0, s);
  ctx.lineTo(s, 0);
  ctx.stroke();
};
const moss: Draw = (ctx, s) => {
  masonry(4, 2)(ctx, s);
  // Specks gathered in patches, thicker toward the bottom of each repeat.
  for (let patch = 0; patch < 26; patch++) {
    const x = Math.random() * s;
    const y = s - Math.random() ** 2 * s;
    const spread = 8 + Math.random() * 22;
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * Math.random() * spread * 1.6;
      ctx.fillStyle = `rgba(${78 + Math.random() * 30},${100 + Math.random() * 25},45,.32)`;
      ctx.fillRect(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
  }
};

/** Props look the same wherever they are used; their colors are part of the model. */
const painted = () => surface({ vertexColors: true, roughness: 0.9 });

export const THEMES: Record<MapTheme, Theme> = {
  desert: {
    sky: { top: 0x6f9cc9, horizon: 0xe3c49b },
    ambient: { sky: 0xcfe0f5, ground: 0x8a6a48, intensity: 1.5 },
    sun: { color: 0xffe2b8, intensity: 3.2, position: [28, 42, 18] },
    ground: "#c49a68",
    path: "#8f8778",
    scatter: "stones",
    materials: () => ({
      // White base so the per-instance paint color shows through.
      container: {
        material: make("#e8e4de", 0.12, (ctx, s) => {
          for (let x = 0; x < s; x += 16) shade(ctx, 0.32, x, 0, 6, s);
          shade(ctx, 0.45, 0, 0, s, 9);
          shade(ctx, 0.45, 0, s - 9, s, 9);
        }, 0.65, 0.25),
      },
      wall: { material: make("#a39a8c", 0.14, (ctx, s) => { shade(ctx, 0.25, 0, 0, s, 3); shade(ctx, 0.25, 0, 0, 3, s); }), tile: 2 },
      crate: { material: make("#9a7142", 0.16, crate) },
      pillar: { material: make("#8b8378", 0.15), tile: 2 },
      catwalk: {
        material: make("#5c6066", 0.12, (ctx, s) => {
          for (let i = 0; i < s; i += 16) {
            shade(ctx, 0.35, i, 0, 3, s);
            shade(ctx, 0.35, 0, i, s, 3);
          }
        }, 0.5, 0.6),
        tile: 1.5,
      },
    }),
  },
  temple: {
    sky: { top: 0x3f6f86, horizon: 0xf2d3a0 },
    ambient: { sky: 0xdfe6d8, ground: 0x6d6a4c, intensity: 1.45 },
    sun: { color: 0xffd9a0, intensity: 3, position: [-30, 34, 20] },
    ground: "#8d8a63",
    path: "#a99f86",
    scatter: "grass",
    materials: () => ({
      wall: { material: make("#b9ab8b", 0.12, moss), tile: 2.6 },
      crate: { material: make("#a89b7d", 0.14, (ctx, s) => { ctx.strokeStyle = "rgba(0,0,0,.3)"; ctx.lineWidth = 10; ctx.strokeRect(18, 18, s - 36, s - 36); }) },
      pillar: { material: make("#cabd9d", 0.1, (ctx, s) => { for (let x = 0; x < s; x += 32) shade(ctx, 0.18, x, 0, 8, s); }), tile: 1.6 },
      catwalk: { material: make("#a4987c", 0.12, masonry(2, 2)), tile: 2 },
      stairs: { material: make("#b3a687", 0.12, (ctx, s) => shade(ctx, 0.2, 0, s - 14, s, 14)), tile: 1.4 },
      roof: { material: make("#978c72", 0.14, masonry(2, 2)), tile: 3 },
    }),
  },
  park: {
    sky: { top: 0x3d8fd6, horizon: 0xcfe9f5 },
    ambient: { sky: 0xdcefff, ground: 0x5d7a45, intensity: 1.6 },
    sun: { color: 0xfff3d6, intensity: 3, position: [22, 44, -24] },
    ground: "#5f8f40",
    path: "#cdb892",
    scatter: "grass",
    materials: () => ({
      wall: { material: make("#e6dcc6", 0.07, masonry(8, 4, 0.14)), tile: 2 },
      crate: { material: make("#a87d4c", 0.14, crate) },
      pillar: { material: make("#8c6a45", 0.14, planks(3)), tile: 1 },
      catwalk: { material: make("#a27c52", 0.12, planks(5)), tile: 1.4 },
      stairs: { material: make("#a27c52", 0.12, planks(2, true)), tile: 0.8 },
      fence: { material: make("#93693f", 0.14, planks(6)), tile: 1.4 },
      // White base: awnings and tower roofs are painted per instance.
      roof: { material: make("#ffffff", 0.05, (ctx, s) => shade(ctx, 0.22, 0, 0, s / 2, s)), tile: 1.4 },
      hedge: { material: make("#3c6b2e", 0.1, leaves), tile: 1.6 },
      tree: { material: painted() },
      animal: { material: painted() },
    }),
  },
};
