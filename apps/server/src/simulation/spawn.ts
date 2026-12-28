import type { NightfallConfig } from "@nightfall/config";
import type { SpawnPoint } from "@nightfall/protocol";
import { eyePosition, hasLineOfSight, type Vec3, type WorldGeometry } from "@nightfall/shared";

/** Picks the spawn farthest from enemies, strongly preferring ones no enemy can see. */
export function chooseSpawn(
  points: SpawnPoint[],
  enemies: Vec3[],
  world: WorldGeometry,
  config: NightfallConfig,
  random: () => number,
): SpawnPoint {
  let best = points[0]!;
  let bestScore = -Infinity;
  for (const point of points) {
    const eye = eyePosition(point, false, config.movement, config.combat);
    let nearest = 60;
    let visible = false;
    for (const enemy of enemies) {
      nearest = Math.min(nearest, Math.hypot(enemy.x - point.x, enemy.z - point.z));
      visible ||= hasLineOfSight(world, eyePosition(enemy, false, config.movement, config.combat), eye);
    }
    const score = nearest - (visible ? 1000 : 0) + random() * 6;
    if (score > bestScore) {
      bestScore = score;
      best = point;
    }
  }
  return best;
}
