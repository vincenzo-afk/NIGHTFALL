import { z } from "zod";
import { EquippedCosmeticsSchema } from "../schemas/cosmetics";
import { BotDifficultySchema, GameModeSchema } from "../schemas/match";

/**
 * Lobby messages (bidirectional) — room lifecycle, match start countdown,
 * map voting. See docs/04-networking/02-message-protocol.md.
 */

export const CreateRoomRequestSchema = z.object({
  name: z.string().min(1).max(32),
  mode: GameModeSchema,
  mapId: z.string().min(1),
  /** Private rooms support up to 12 players; public up to 8. */
  isPrivate: z.boolean(),
  botDifficulty: BotDifficultySchema.optional(),
});

export const CreateRoomResponseSchema = z.object({
  roomId: z.string().min(1),
  /** Join code for private rooms (4-6 chars). */
  code: z.string().min(4).max(6).nullable(),
  maxPlayers: z.number().int().positive(),
});

export const JoinRoomRequestSchema = z.object({
  roomId: z.string().min(1).nullable(),
  /** For private rooms: the join code instead of roomId. */
  code: z.string().min(4).max(6).nullable(),
  /** Quick play only: the mode to look for; the first enabled mode when omitted. */
  mode: GameModeSchema.optional(),
  /** Display name; the server assigns a guest name when omitted. */
  username: z.string().trim().min(1).max(24).optional(),
  /** Requested class; the server falls back to the first enabled class. */
  classId: z.string().min(1).optional(),
  /** Requested outfit; the server swaps unknown or locked items for defaults. */
  cosmetics: EquippedCosmeticsSchema.optional(),
});

/** Lightweight latency probe; the server echoes the payload back. */
export const PingSchema = z.object({ sentAtMs: z.number().nonnegative() });

export const LobbyErrorSchema = z.object({
  code: z.enum(["room-not-found", "room-full", "unsupported"]),
  message: z.string(),
});

export const PlayerInfoSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1).max(24),
  isHost: z.boolean(),
  isBot: z.boolean(),
  classId: z.string().min(1),
  cosmetics: EquippedCosmeticsSchema,
  team: z.enum(["red", "blue"]).nullable(),
  ready: z.boolean(),
});

export const RoomStateSchema = z.object({
  roomId: z.string().min(1),
  name: z.string(),
  mode: GameModeSchema,
  mapId: z.string().min(1),
  isPrivate: z.boolean(),
  maxPlayers: z.number().int().positive(),
  players: z.array(PlayerInfoSchema),
  /** Seconds until match start, or null when waiting for players. */
  countdownSec: z.number().int().nonnegative().nullable(),
});

export const LeaveRoomSchema = z.object({
  playerId: z.string().min(1),
  reason: z.enum(["host-left", "kicked", "disconnected", "match-ended"]),
});

export const MatchStartCountdownSchema = z.object({
  roomId: z.string().min(1),
  seconds: z.number().int().nonnegative(),
});

export const VoteMapIdSchema = z.enum(["rustpoint", "fallen-sanctuary", "emerald-park"]);
const VoteCountsSchema = z.record(VoteMapIdSchema, z.number().int().nonnegative());

export const MapVoteSchema = z.object({
  roomId: z.string().min(1),
  mapId: VoteMapIdSchema,
});

/** Live tallies, broadcast when voting opens and after every vote. */
export const MapVoteTallySchema = z.object({ roomId: z.string().min(1), counts: VoteCountsSchema });

export const MapVoteResultSchema = z.object({
  roomId: z.string().min(1),
  counts: VoteCountsSchema,
  winner: VoteMapIdSchema,
});

export const LobbyMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create-room"), payload: CreateRoomRequestSchema }),
  z.object({ kind: z.literal("room-created"), payload: CreateRoomResponseSchema }),
  z.object({ kind: z.literal("join-room"), payload: JoinRoomRequestSchema }),
  z.object({ kind: z.literal("room-state"), payload: RoomStateSchema }),
  z.object({ kind: z.literal("leave-room"), payload: LeaveRoomSchema }),
  z.object({ kind: z.literal("match-countdown"), payload: MatchStartCountdownSchema }),
  z.object({ kind: z.literal("ping"), payload: PingSchema }),
  z.object({ kind: z.literal("pong"), payload: PingSchema }),
  z.object({ kind: z.literal("error"), payload: LobbyErrorSchema }),
  z.object({ kind: z.literal("map-vote"), payload: MapVoteSchema }),
  z.object({ kind: z.literal("map-vote-tally"), payload: MapVoteTallySchema }),
  z.object({ kind: z.literal("map-vote-result"), payload: MapVoteResultSchema }),
]);

export type LobbyMessage = z.infer<typeof LobbyMessageSchema>;
export type RoomState = z.infer<typeof RoomStateSchema>;
export type PlayerInfo = z.infer<typeof PlayerInfoSchema>;
export type VoteMapId = z.infer<typeof VoteMapIdSchema>;
export type MapVote = z.infer<typeof MapVoteSchema>;
export type LobbyKind = LobbyMessage["kind"];
