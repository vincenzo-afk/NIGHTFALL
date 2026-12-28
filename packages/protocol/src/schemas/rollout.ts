import { z } from "zod";
import { GameModeSchema } from "./match";

/**
 * Schema for packages/config/data/rollout.json: which configured content is
 * live in the current phase (docs/15-roadmap/). Config may define more.
 */
export const RolloutConfigSchema = z.object({
  classIds: z.array(z.string().min(1)).min(1),
  mapIds: z.array(z.string().min(1)).min(1),
  modes: z.array(GameModeSchema).min(1),
});

export type RolloutConfig = z.infer<typeof RolloutConfigSchema>;
