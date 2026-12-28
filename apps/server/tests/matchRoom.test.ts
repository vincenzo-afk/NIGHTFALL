import { beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "@nightfall/config";
import {
  EventMessageSchema, LobbyMessageSchema, SnapshotMessageSchema, type Envelope, type EventMessage, type InputMessage,
} from "@nightfall/protocol";
import { LobbyManager } from "../src/rooms/LobbyManager";
import { MatchRoom } from "../src/rooms/MatchRoom";

const config = loadConfig();
const RATE = config.movement.tickRate;
type Sent = { to: string | null; message: Envelope };

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const idle: InputMessage["keys"] = {
  forward: false, backward: false, left: false, right: false, jump: false, sprint: false, crouch: false,
  firing: false, ads: false, reload: false, weaponSwitch: null, melee: false, ability: false,
};
const input = (seq: number, keys: Partial<InputMessage["keys"]> = {}, timestampMs = 1e9): InputMessage => ({
  seq, timestampMs, keys: { ...idle, ...keys }, look: { yaw: 0, pitch: 0 },
});

let sent: Sent[];
function makeRoom(fillTarget: number): MatchRoom {
  return new MatchRoom({
    id: "r", name: "test", code: null, map: config.maps.rustpoint!,
    config: { ...config, bots: { ...config.bots, fillTarget } },
    botDifficulty: "normal", send: (to, message) => sent.push({ to, message }), random: seeded(7),
  });
}
const run = (room: MatchRoom, ticks: number) => { for (let i = 0; i < ticks; i++) room.tick(); };
const goLive = (room: MatchRoom) => { while (room.status !== "live") room.tick(); };
const events = <K extends EventMessage["kind"]>(kind: K) =>
  sent.flatMap(({ message }) =>
    message.type === "event" && (message.payload as EventMessage).kind === kind
      ? [message.payload as Extract<EventMessage, { kind: K }>] : []);

/** Two humans facing each other 6m apart in the open north-west yard. */
function duel() {
  const room = makeRoom(0);
  room.addHuman("a", "A", "sentinel");
  room.addHuman("b", "B", "phantom");
  goLive(room);
  const a = room.players.get("a")!;
  const b = room.players.get("b")!;
  a.physics.position = { x: -27, y: 0, z: -21 };
  b.physics.position = { x: -27, y: 0, z: -27 };
  a.look = { yaw: 0, pitch: 0 };
  run(room, 6); // flush lag-compensation history past the teleport
  sent = [];
  return { room, a, b };
}

beforeEach(() => { sent = []; });

describe("MatchRoom", () => {
  it("runs a whole bot match that produces valid messages, kills and a restart", () => {
    const room = makeRoom(4);
    room.addHuman("me", "Me", "sentinel");
    expect(room.players.size).toBe(4);
    goLive(room);
    while (room.status === "live") room.tick();
    const top = Math.max(...[...room.players.values()].map((p) => p.score));
    expect(top).toBeGreaterThan(3);
    for (const { message } of sent) {
      const schema = { snapshot: SnapshotMessageSchema, event: EventMessageSchema, lobby: LobbyMessageSchema }[message.type as "event"];
      const parsed = schema.safeParse(message.payload);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues[0]));
    }
    goLive(room);
    expect([...room.players.values()].every((p) => p.kills === 0)).toBe(true);
  }, 30_000);

  it("kills with server-side hitscan, then respawns the victim at full health", () => {
    const { room, a, b } = duel();
    for (let i = 1; i <= 40 && b.deaths === 0; i++) {
      room.handleInput("a", input(1000 + i, { firing: true }));
      room.tick();
    }
    expect(b.deaths).toBe(1);
    expect(a.kills).toBe(1);
    expect(a.score).toBe(1);
    expect(b.health).toBe(b.cls.hp);
    expect(events("kill")[0]!.payload).toMatchObject({ killerId: "a", victimId: "b", isFirstBlood: true });
    expect(events("death")).toHaveLength(1);
  });

  it("does not shoot through walls", () => {
    const { room, a, b } = duel();
    a.physics.position = { x: -27, y: 0, z: -15 };
    b.physics.position = { x: -14, y: 0, z: -15 };
    a.look = { yaw: -Math.PI / 2, pitch: 0 };
    run(room, 6);
    for (let i = 1; i <= 30; i++) { room.handleInput("a", input(1000 + i, { firing: true })); room.tick(); }
    expect(events("shot").length).toBeGreaterThan(5);
    expect(b.health).toBe(b.cls.hp);
  });

  it("ignores firing while sprinting", () => {
    const { room } = duel();
    for (let i = 1; i <= 10; i++) { room.handleInput("a", input(1000 + i, { firing: true, sprint: true })); room.tick(); }
    expect(events("shot")).toHaveLength(0);
  });

  it("rewinds targets to what the shooter saw, but only within the cap", () => {
    for (const [lagTicks, hits] of [[3, true], [15, false]] as const) {
      sent = [];
      const { room, b } = duel();
      b.physics.position = { x: -21, y: 0, z: -27 };
      run(room, lagTicks);
      const seen = (room.snapshot().tick - lagTicks) * (1000 / RATE);
      room.handleInput("a", input(1000, { firing: true }, seen));
      room.tick();
      expect(b.health < b.cls.hp).toBe(hits);
    }
  });

  it("does not let flooding inputs move a player faster than real time", () => {
    const { room, a } = duel();
    a.physics.position = { x: -28, y: 0, z: 25 };
    const start = a.physics.position.z;
    let seq = 1000;
    for (let t = 0; t < RATE; t++) {
      for (let i = 0; i < 6; i++) room.handleInput("a", input(++seq, { forward: true }));
      room.tick();
    }
    const speed = config.movement.baseSpeed * a.cls.speedMultiplier * a.weapon.config.movementPenalty;
    expect(start - a.physics.position.z).toBeLessThanOrEqual(speed * (1 + 4 / RATE) + 1e-6);
  });

  it("credits an assist for enough recent damage", () => {
    const { room, a, b } = duel();
    room.addHuman("c", "C", "vanguard");
    const c = room.players.get("c")!;
    b.recentDamage.push({ attackerId: "c", amount: 45, atTick: room.snapshot().tick });
    b.health = 5;
    a.look = { yaw: 0, pitch: 0 };
    room.handleInput("a", input(1000, { firing: true }));
    room.tick();
    expect(b.deaths).toBe(1);
    expect(c.assists).toBe(1);
  });
});

describe("LobbyManager", () => {
  const joinRequest = (code: string | null) =>
    ({ kind: "join-room", payload: { roomId: null, code, classId: "titan" } }) as const;

  it("puts quick-play players together and disposes the room when they leave", () => {
    const lobby = new LobbyManager(config, () => {});
    lobby.handle("a", joinRequest(null));
    lobby.handle("b", joinRequest(null));
    expect(lobby.room("a")).toBe(lobby.room("b"));
    expect(lobby.room("a")!.players.size).toBe(config.bots.fillTarget);
    // Titan is Phase 2, so the server falls back to an enabled class.
    expect(lobby.room("a")!.players.get("a")!.cls.id).toBe("sentinel");
    lobby.leave("a");
    lobby.leave("b");
    for (let i = 0; i < RATE * 30; i++) lobby.tick();
    expect(lobby.rooms.size).toBe(0);
  });

  it("keeps private rooms out of quick play and joinable by code", () => {
    const replies: Envelope[] = [];
    const lobby = new LobbyManager(config, (_id, m) => replies.push(m));
    lobby.handle("a", { kind: "create-room", payload: { name: "x", mode: "ffa", mapId: "rustpoint", isPrivate: true } });
    const created = replies[0]!.payload as { kind: "room-created"; payload: { code: string } };
    lobby.handle("a", joinRequest(created.payload.code.toLowerCase()));
    lobby.handle("b", joinRequest(null));
    lobby.handle("c", joinRequest("ZZZZZ"));
    expect(lobby.room("a")!.code).toBe(created.payload.code);
    expect(lobby.room("b")).not.toBe(lobby.room("a"));
    expect(lobby.room("c")).toBeUndefined();
    expect(replies.at(-1)!.payload).toMatchObject({ kind: "error", payload: { code: "room-not-found" } });
  });
});
