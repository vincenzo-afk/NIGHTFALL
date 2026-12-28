import { describe, expect, it } from "vitest";
import { loadConfig } from "@nightfall/config";
import { EventMessageSchema, LobbyMessageSchema, SnapshotMessageSchema, type GameMode } from "@nightfall/protocol";
import { MatchRoom } from "../src/rooms/MatchRoom";

const config = loadConfig();

/** Plays one whole match of a mode on every map. One file per mode, so they run side by side. */
export function describeBotMatches(mode: GameMode): void {
  describe(`${mode} bot matches`, () => {
    it.each(config.rollout.mapIds)("on %s produce valid messages and real scoring", (mapId) => {
      let seed = 3;
      let snapshots = 0;
      const room = new MatchRoom({
        id: "r", name: "t", code: null, map: config.maps[mapId]!, mode, botDifficulty: "normal", config,
        random: () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32,
        send: (_to, m) => {
          if (m.type === "event") EventMessageSchema.parse(m.payload);
          else if (m.type === "lobby") LobbyMessageSchema.parse(m.payload);
          else if (snapshots++ % 50 === 0) SnapshotMessageSchema.parse(m.payload); // a sample is plenty
        },
      });
      room.addHuman("watcher", "watcher", "sentinel");
      while (room.status !== "postgame") room.tick();
      const { scoreboard, players } = room.snapshot();
      expect(scoreboard.red + scoreboard.blue).toBeGreaterThan(0);
      expect(players.reduce((sum, p) => sum + p.kills, 0)).toBeGreaterThan(5);
    }, 30_000);
  });
}
