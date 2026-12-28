import { randomInt, randomUUID } from "node:crypto";
import type { NightfallConfig } from "@nightfall/config";
import type { Envelope, GameMode, LobbyMessage } from "@nightfall/protocol";
import { MatchRoom } from "./MatchRoom";

// No look-alike characters.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

type Deliver = (playerId: string, message: Envelope) => void;
type JoinRequest = Extract<LobbyMessage, { kind: "join-room" }>["payload"];
type CreateRequest = Extract<LobbyMessage, { kind: "create-room" }>["payload"];

/** Owns every room: quick play, private codes, and disposal of empty matches. */
export class LobbyManager {
  readonly rooms = new Map<string, MatchRoom>();
  private readonly roomOf = new Map<string, MatchRoom>();
  /** Rooms nobody has joined yet, with the ticks they may stay empty. */
  private readonly emptyTicksLeft = new Map<string, number>();

  constructor(
    private readonly config: NightfallConfig,
    private readonly deliver: Deliver,
  ) {}

  tick(): void {
    for (const room of this.rooms.values()) {
      if (room.humanCount > 0) {
        this.emptyTicksLeft.delete(room.id);
        room.tick();
        continue;
      }
      const left = (this.emptyTicksLeft.get(room.id) ?? 0) - 1;
      if (left <= 0) {
        this.rooms.delete(room.id);
        this.emptyTicksLeft.delete(room.id);
      } else {
        this.emptyTicksLeft.set(room.id, left);
      }
    }
  }

  room(playerId: string): MatchRoom | undefined {
    return this.roomOf.get(playerId);
  }

  handle(playerId: string, message: LobbyMessage): void {
    switch (message.kind) {
      case "join-room":
        return this.join(playerId, message.payload);
      case "create-room":
        return this.create(playerId, message.payload);
      case "leave-room":
        return this.leave(playerId);
      case "ping":
        return this.reply(playerId, { kind: "pong", payload: message.payload });
      case "map-vote":
        return this.room(playerId)?.castVote(playerId, message.payload.mapId);
      default:
        return; // Server-to-client kinds.
    }
  }

  leave(playerId: string): void {
    this.roomOf.get(playerId)?.removePlayer(playerId);
    this.roomOf.delete(playerId);
  }

  private join(playerId: string, request: JoinRequest): void {
    const code = request.code?.toUpperCase() ?? null;
    const { modes, mapIds } = this.config.rollout;
    let room: MatchRoom | undefined;
    if (code || request.roomId) {
      room = [...this.rooms.values()].find((r) => (code ? r.code === code : r.id === request.roomId && !r.code));
      if (!room) return this.fail(playerId, "room-not-found", "No room matches that code.");
    } else {
      const mode = request.mode && modes.includes(request.mode) ? request.mode : modes[0]!;
      room =
        [...this.rooms.values()].find((r) => !r.code && !r.isFull && r.modeId === mode) ??
        this.open("Quick play", null, mode, mapIds[randomInt(mapIds.length)]!, undefined);
    }
    if (room.isFull) return this.fail(playerId, "room-full", "That room is full.");

    this.leave(playerId);
    const enabled = this.config.rollout.classIds;
    const classId = request.classId && enabled.includes(request.classId) ? request.classId : enabled[0]!;
    this.roomOf.set(playerId, room);
    room.addHuman(playerId, request.username ?? `Guest-${randomInt(1000, 10000)}`, classId, request.cosmetics);
  }

  private create(playerId: string, request: CreateRequest): void {
    const { modes, mapIds } = this.config.rollout;
    if (!modes.includes(request.mode) || !mapIds.includes(request.mapId)) {
      return this.fail(playerId, "unsupported", "That mode or map is not available yet.");
    }
    const room = this.open(request.name, request.isPrivate ? this.newCode() : null, request.mode, request.mapId, request.botDifficulty);
    this.reply(playerId, {
      kind: "room-created",
      payload: { roomId: room.id, code: room.code, maxPlayers: room.maxPlayers },
    });
  }

  private open(
    name: string,
    code: string | null,
    mode: GameMode,
    mapId: string,
    difficulty: CreateRequest["botDifficulty"],
  ): MatchRoom {
    const room: MatchRoom = new MatchRoom({
      id: randomUUID(),
      name,
      code,
      mode,
      map: this.config.maps[mapId]!,
      config: this.config,
      botDifficulty: difficulty ?? this.config.match.botDifficulty,
      send: (to, message) => {
        if (to !== null) return this.deliver(to, message);
        for (const p of room.players.values()) if (!p.isBot) this.deliver(p.id, message);
      },
    });
    this.rooms.set(room.id, room);
    this.emptyTicksLeft.set(room.id, this.config.movement.tickRate * 30);
    return room;
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
      if (![...this.rooms.values()].some((r) => r.code === code)) return code;
    }
  }

  private reply(playerId: string, payload: LobbyMessage): void {
    this.deliver(playerId, { type: "lobby", payload });
  }

  private fail(playerId: string, code: "room-not-found" | "room-full" | "unsupported", message: string): void {
    this.reply(playerId, { kind: "error", payload: { code, message } });
  }
}
