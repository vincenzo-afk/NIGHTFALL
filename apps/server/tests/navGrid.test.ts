import { describe, expect, it } from "vitest";
import { loadConfig } from "@nightfall/config";
import { buildWorld } from "@nightfall/shared";
import { NavGrid } from "../src/bots/NavGrid";

const config = loadConfig();
const map = config.maps.rustpoint!;
const { playerRadius, standHeight } = config.movement;
const nav = new NavGrid(buildWorld(map), map.navCellSize, playerRadius, standHeight);

describe("NavGrid on Rustpoint", () => {
  it("connects every spawn point to every other", () => {
    const [first, ...rest] = map.spawnPoints.ffa;
    for (const spawn of rest) {
      const path = nav.findPath(first!, spawn);
      expect(path.length).toBeGreaterThan(0);
      const end = path.at(-1)!;
      expect(Math.hypot(end.x - spawn.x, end.z - spawn.z)).toBeLessThan(1.5);
    }
  });
  it("lets bots through the warehouse", () => {
    expect(nav.findPath({ x: 0, y: 0, z: -9 }, { x: 0, y: 0, z: 9 }).length).toBeLessThan(26);
  });
});
