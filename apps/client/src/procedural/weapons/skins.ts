import * as THREE from "three";
import { surface } from "../materials";

/** Texture repeats every this many meters along the gun. */
export const SKIN_TILE = 0.16;

function pattern(draw: (ctx: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function carbon(ctx: CanvasRenderingContext2D, size: number): void {
  const cell = size / 16;
  for (let x = 0; x < 16; x++) {
    for (let y = 0; y < 16; y++) {
      const over = (x + y) % 4 < 2;
      const g = ctx.createLinearGradient(x * cell, y * cell, x * cell + (over ? cell : 0), y * cell + (over ? 0 : cell));
      g.addColorStop(0, over ? "#4a4d53" : "#25272b");
      g.addColorStop(1, over ? "#2c2e33" : "#17181b");
      ctx.fillStyle = g;
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
}

function camo(ctx: CanvasRenderingContext2D, size: number): void {
  const colors = ["#6f7a5a", "#3f4a35", "#a39f80", "#23281f"];
  const cells = 32;
  const cell = size / cells;
  const wave = (a: number) => Math.sin((a / cells) * Math.PI * 2);
  for (let x = 0; x < cells; x++) {
    for (let y = 0; y < cells; y++) {
      // Periodic blobs, broken up by a fixed per-pixel dither so the edges look digital.
      const dither = (((x * 73) ^ (y * 151)) % 17) / 17 - 0.5;
      const n = wave(x * 2 + 5 * wave(y)) + wave(y * 3 + 4 * wave(x * 2)) + dither * 0.9;
      ctx.fillStyle = colors[n > 0.75 ? 2 : n > 0 ? 0 : n > -0.9 ? 1 : 3]!;
      ctx.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5);
    }
  }
}

function neonLines(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#fff";
  for (const y of [0.25, 0.75]) {
    ctx.beginPath();
    ctx.moveTo(0, size * y);
    ctx.lineTo(size * 0.3, size * y);
    ctx.lineTo(size * 0.5, size * (y + 0.16));
    ctx.lineTo(size * 0.8, size * (y + 0.16));
    ctx.lineTo(size, size * y);
    ctx.stroke();
  }
}

const cache = new Map<string, THREE.Material>();

/** Shared material for a skin, or null for the weapon's own finish. */
export function skinMaterial(skinId: string): THREE.Material | null {
  if (skinId === "default") return null;
  let material = cache.get(skinId);
  if (!material) {
    const make: Record<string, () => THREE.Material> = {
      gold: () => surface({ color: 0xe0a92c, roughness: 0.28, metalness: 0.55 }),
      "carbon-fiber": () => surface({ map: pattern(carbon), roughness: 0.35, metalness: 0.3 }),
      "digital-camo": () => surface({ map: pattern(camo), roughness: 0.8 }),
      "neon-glow": () =>
        surface({ color: 0x1b1430, emissive: 0x22e6ff, emissiveIntensity: 1.6, emissiveMap: pattern(neonLines), roughness: 0.4, metalness: 0.4 }),
    };
    if (!make[skinId]) throw new Error(`No material for weapon skin "${skinId}"`);
    material = make[skinId]();
    cache.set(skinId, material);
  }
  return material;
}
