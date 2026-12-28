import { beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "@nightfall/config";
import {
  LobbyMessageSchema,
  type Envelope, type GameMode, type InputMessage, type ObjectiveEvent,
} from "@nightfall/protocol";
import { LobbyManager } from "../src/rooms/LobbyManager";
import { MatchRoom } from "../src/rooms/MatchRoom";
import { MapVote } from "../src/rooms/MapVote";
import { botsNeeded } from "../src/rooms/teams";

const config = loadConfig();
const RATE = config.movement.tickRate;
const { match } = config;
let sent: Envelope[] = [];
beforeEach(() => { sent = []; });

function seeded(seed: number): () => number {
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
function makeRoom(mode: GameMode, bots = 0, mapId = "rustpoint", humans = ["a", "b"]): MatchRoom {
  const room = new MatchRoom({
    id: "r", name: "t", code: null, map: config.maps[mapId]!, mode, botDifficulty: "normal", random: seeded(3),
    config: { ...config, bots: { ...config.bots, fillTarget: bots, teamFillTarget: bots } },
    send: (_to, m) => sent.push(m),
  });
  for (const id of humans) room.addHuman(id, id, "sentinel");
  while (room.status !== "live") room.tick();
  sent = [];
  return room;
}
const seconds = (room: MatchRoom, s: number) => { for (let i = 0; i < Math.round(s * RATE); i++) room.tick(); };
const put = (room: MatchRoom, id: string, p: { x: number; z: number }) => {
  room.players.get(id)!.physics = { position: { x: p.x, y: 0, z: p.z }, velocity: { x: 0, y: 0, z: 0 }, grounded: true, crouching: false };
};
const objectives = () =>
  sent.flatMap((m) => (m.type === "event" && (m.payload as { kind: string }).kind === "objective" ? [(m.payload as { payload: ObjectiveEvent }).payload] : []));
const fire = (seq: number): InputMessage => ({
  seq, timestampMs: 1e9, look: { yaw: 0, pitch: 0 },
  keys: {
    forward: false, backward: false, left: false, right: false, jump: false, sprint: false, crouch: false,
    firing: true, ads: false, reload: false, weaponSwitch: null, melee: false, ability: false,
  },
});
/** Puts b six meters in front of a and lets a shoot until something happens. */
function shoot(room: MatchRoom, ticks = 40) {
  const { deaths } = room.players.get("b")!;
  put(room, "a", { x: -27, z: -21 });
  put(room, "b", { x: -27, z: -27 });
  room.players.get("a")!.look = { yaw: 0, pitch: 0 };
  seconds(room, 0.3);
  for (let i = 1; i <= ticks && room.players.get("b")!.deaths === deaths; i++) {
    room.handleInput("a", fire(1000 + i));
    room.tick();
  }
}

describe("teams", () => {
  it("puts humans on opposite teams and fills both evenly with bots", () => {
    const room = makeRoom("tdm", 6, "rustpoint", ["a", "b", "c"]);
    const size = (t: string) => [...room.players.values()].filter((p) => p.team === t).length;
    expect(room.players.get("a")!.team).not.toBe(room.players.get("b")!.team);
    expect([size("red"), size("blue")]).toEqual([3, 3]);
    room.removePlayer("a");
    expect([size("red"), size("blue")]).toEqual([3, 3]);
  });

  it("evens out lopsided human teams but never overfills the room", () => {
    expect(botsNeeded({ red: 1, blue: 0 }, 6, 8)).toEqual({ red: 2, blue: 3 });
    expect(botsNeeded({ red: 4, blue: 1 }, 6, 8)).toEqual({ red: 0, blue: 3 });
    expect(botsNeeded({ red: 4, blue: 4 }, 6, 8)).toEqual({ red: 0, blue: 0 });
    expect(botsNeeded({ red: 0, blue: 0 }, 6, 8)).toEqual({ red: 0, blue: 0 });
  });

  it("spawns each team in its own area", () => {
    const room = makeRoom("tdm", 6);
    for (const p of room.players.values()) expect(Math.sign(p.physics.position.z)).toBe(p.team === "red" ? -1 : 1);
  });
});

describe("Team Deathmatch", () => {
  it("scores kills for the team", () => {
    const room = makeRoom("tdm");
    shoot(room);
    const team = room.players.get("a")!.team!;
    expect(room.snapshot().scoreboard[team]).toBe(1);
  });

  it("has no friendly fire", () => {
    const room = makeRoom("tdm");
    room.players.get("b")!.team = room.players.get("a")!.team;
    shoot(room, 20);
    expect(sent.some((m) => m.type === "event" && (m.payload as { kind: string }).kind === "shot")).toBe(true);
    expect(room.players.get("b")!.health).toBe(room.players.get("b")!.cls.hp);
  });
});

describe("Capture the Flag", () => {
  const { red, blue } = config.maps.rustpoint!.objectives.flags;

  it("takes the enemy flag, carries it home and scores", () => {
    const room = makeRoom("ctf"); // a is red, b is blue
    put(room, "a", blue);
    room.tick();
    expect(room.snapshot().flags).toMatchObject({ blueCarrierId: "a", blueAtHome: false, redAtHome: true });
    put(room, "a", red);
    room.tick();
    expect(room.snapshot().scoreboard).toEqual({ red: 1, blue: 0 });
    expect(room.snapshot().flags).toMatchObject({ blueCarrierId: null, blueAtHome: true, bluePosition: blue });
    expect(objectives().map((o) => o.type)).toEqual(["flag-touch", "flag-capture"]);
    expect(room.players.get("a")!.score).toBe(match.objectiveScores.flagCapture);
  });

  it("does not score while the own flag is away", () => {
    const room = makeRoom("ctf");
    put(room, "a", blue);
    put(room, "b", red);
    room.tick();
    put(room, "a", red);
    room.tick();
    expect(room.snapshot().scoreboard).toEqual({ red: 0, blue: 0 });
  });

  it("drops the flag on death; a teammate returns it by touch, or the timer does", () => {
    for (const touch of [true, false]) {
      const room = makeRoom("ctf");
      put(room, "b", red);
      room.tick();
      sent = [];
      shoot(room);
      expect(sent.some((m) => (m.payload as { payload: { flagCarrierKill?: boolean } }).payload?.flagCarrierKill)).toBe(true);
      expect(room.snapshot().flags).toMatchObject({ redCarrierId: null, redAtHome: false });
      put(room, "b", { x: 27, z: 20 });
      if (touch) put(room, "a", room.snapshot().flags!.redPosition);
      else put(room, "a", { x: 27, z: -20 });
      seconds(room, touch ? 0.05 : match.flagReturnSec - 1);
      expect(room.snapshot().flags!.redAtHome).toBe(touch);
      seconds(room, 1);
      expect(room.snapshot().flags!.redAtHome).toBe(true);
    }
  });

  it("drops the flag when the carrier leaves", () => {
    const room = makeRoom("ctf");
    put(room, "a", blue);
    room.tick();
    room.removePlayer("a");
    room.tick();
    expect(room.snapshot().flags).toMatchObject({ blueCarrierId: null, blueAtHome: false });
  });

  it("ends at the score limit", () => {
    const room = makeRoom("ctf");
    for (let i = 0; i < match.scoreLimits.ctf; i++) {
      expect(room.status).toBe("live");
      put(room, "a", blue);
      room.tick();
      put(room, "a", red);
      room.tick();
    }
    expect(room.status).toBe("postgame");
  });
});

describe("Hardpoint", () => {
  const zones = config.maps.rustpoint!.objectives.hardpoints;
  const away = { x: 27, z: 27 };

  it("pays the team that holds the zone alone, after a short capture", () => {
    const room = makeRoom("hardpoint");
    put(room, "a", { x: 2.5, z: 0 });
    put(room, "b", away);
    seconds(room, match.hardpointCaptureSec);
    expect(room.snapshot().hardpointZones[0]).toMatchObject({ controllingTeam: "red", contested: false });
    seconds(room, 5);
    expect(room.snapshot().scoreboard).toEqual({ red: 5 * match.hardpointPointsPerSec, blue: 0 });
  });

  it("pays nobody while contested", () => {
    const room = makeRoom("hardpoint");
    put(room, "a", { x: 2.5, z: 0 });
    put(room, "b", { x: -2.5, z: 0 });
    seconds(room, 5);
    expect(room.snapshot().hardpointZones[0]!.contested).toBe(true);
    expect(room.snapshot().scoreboard).toEqual({ red: 0, blue: 0 });
  });

  it("moves the zone on schedule and opens it for capture again", () => {
    const room = makeRoom("hardpoint");
    put(room, "a", { x: 2.5, z: 0 });
    put(room, "b", away);
    seconds(room, match.hardpointRotationSec + 0.1);
    expect(room.snapshot().hardpointZones[0]).toMatchObject({ index: 1, controllingTeam: null, position: { x: zones[1]!.x } });
    expect(objectives().at(-1)!.type).toBe("hardpoint-move");
  });
});

describe("map vote", () => {
  it("counts one changeable vote per player and breaks ties at random", () => {
    const vote = new MapVote(["rustpoint", "emerald-park"]);
    vote.cast("a", "rustpoint");
    vote.cast("a", "emerald-park");
    expect(vote.cast("b", "fallen-sanctuary")).toBe(false);
    expect(vote.counts()).toEqual({ rustpoint: 0, "emerald-park": 1 });
    expect(vote.winner(() => 0)).toBe("emerald-park");
    vote.cast("b", "rustpoint");
    expect([vote.winner(() => 0), vote.winner(() => 0.99)]).toEqual(["rustpoint", "emerald-park"]);
  });

  it("moves the whole room to the winning map, early once everyone voted", () => {
    const room = makeRoom("tdm", 6);
    room.castVote("a", "emerald-park"); // too early: ignored
    while (room.status === "live") room.tick();
    room.castVote("a", "emerald-park");
    room.castVote("b", "emerald-park");
    seconds(room, match.mapVoteSettledSec + 0.1);
    expect(room.status).toBe("pregame");
    expect(room.mapId).toBe("emerald-park");
    const lobby = sent.filter((m) => m.type === "lobby").map((m) => LobbyMessageSchema.parse(m.payload));
    expect(lobby.find((m) => m.kind === "map-vote-result")!.payload).toMatchObject({ winner: "emerald-park" });
    expect([...lobby].reverse().find((m) => m.kind === "room-state")!.payload).toMatchObject({ mapId: "emerald-park", mode: "tdm" });
    seconds(room, match.preMatchCountdownSec + 0.1);
    expect(room.snapshot()).toMatchObject({ status: "live", scoreboard: { red: 0, blue: 0 } });
  });
});

describe("LobbyManager modes", () => {
  it("matches quick play by mode and opens private rooms on the chosen map", () => {
    const replies: Envelope[] = [];
    const lobby = new LobbyManager(config, (_id, m) => replies.push(m));
    const join = (mode?: GameMode) => ({ kind: "join-room", payload: { roomId: null, code: null, mode } }) as const;
    lobby.handle("a", join("ctf"));
    lobby.handle("b", join("ctf"));
    lobby.handle("c", join("hardpoint"));
    lobby.handle("d", join());
    expect(lobby.room("a")).toBe(lobby.room("b"));
    expect(lobby.room("c")!.modeId).toBe("hardpoint");
    expect(lobby.room("d")!.modeId).toBe("ffa");
    lobby.handle("e", { kind: "create-room", payload: { name: "x", mode: "tdm", mapId: "emerald-park", isPrivate: true } });
    const code = (replies.at(-1)!.payload as { payload: { code: string } }).payload.code;
    lobby.handle("e", { kind: "join-room", payload: { roomId: null, code } });
    expect(lobby.room("e")).toMatchObject({ modeId: "tdm", mapId: "emerald-park" });
  });
});
