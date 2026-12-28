import { z } from "zod";

/** Schema for packages/config/data/bots.json. See docs/09-ai-bots/. */
export const BotDifficultyConfigSchema = z.object({
  /** Half-angle of the aim error cone, degrees */
  aimErrorDeg: z.number().nonnegative(),
  /** Delay before engaging a newly visible target, ms */
  reactionMs: z.number().nonnegative(),
  /** Average seconds between strafe direction changes */
  strafeChangeSec: z.number().positive(),
  /** Maximum turn rate, degrees per second */
  turnRateDeg: z.number().positive(),
});

export const BotsConfigSchema = z.object({
  /** Matches are topped up with bots to this many players */
  fillTarget: z.number().int().positive(),
  /** The same for team modes, split evenly between both teams */
  teamFillTarget: z.number().int().positive(),
  visionRange: z.number().positive(),
  /** Full vision cone angle, degrees */
  visionConeDeg: z.number().positive().max(360),
  /** Reload when out of combat below this magazine fraction */
  reloadBelowRatio: z.number().min(0).max(1),
  /** Break line of sight below this health fraction */
  retreatBelowHealthRatio: z.number().min(0).max(1),
  /** Chance that a bot without an objective heads for an enemy instead of a random spot */
  huntChance: z.number().min(0).max(1),
  names: z.array(z.string().min(1).max(24)).min(1),
  difficulties: z.object({
    easy: BotDifficultyConfigSchema,
    normal: BotDifficultyConfigSchema,
    hard: BotDifficultyConfigSchema,
  }),
});

export type BotsConfig = z.infer<typeof BotsConfigSchema>;
export type BotDifficultyConfig = z.infer<typeof BotDifficultyConfigSchema>;
