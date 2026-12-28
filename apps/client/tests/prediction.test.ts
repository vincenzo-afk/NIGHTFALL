import { describe, expect, it } from "vitest";
import type { InputMessage, SnapshotMessage } from "@nightfall/protocol";
import { buildWorld } from "@nightfall/shared";
import { MatchRoom } from "../../server/src/rooms/MatchRoom";
import { config } from "../src/config";
import { Prediction } from "../src/net/Prediction";

const map = config.maps.rustpoint!;

describe("Prediction against the real server room", () => {
  it.each([0, 3, 8])("never needs a correction with %i ticks of latency each way", (lag) => {
    let seed = 11 + lag;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const toClient: SnapshotMessage[] = [];
    const room = new MatchRoom({
      id: "r", name: "r", code: null, map, botDifficulty: "easy", random,
      config: { ...config, bots: { ...config.bots, fillTarget: 0 } },
      send: (_to, m) => { if (m.type === "snapshot") toClient.push(structuredClone(m.payload) as SnapshotMessage); },
    });
    room.addHuman("me", "me", "sentinel");
    while (room.status !== "live") room.tick();
    room.tick();
    const prediction = new Prediction(config.classes.sentinel!, buildWorld(map), toClient.at(-1)!.players[0]!);
    toClient.length = 0;

    const toServer: InputMessage[] = [];
    let keys = { w: false, a: false, d: false, sprint: false, crouch: false, ads: false };
    let travelled = 0;
    for (let tick = 1; tick <= 1200; tick++) {
      if (tick % 12 === 0) {
        const coin = (p: number) => random() < p;
        keys = { w: coin(0.8), a: coin(0.3), d: coin(0.3), sprint: coin(0.4), crouch: coin(0.2), ads: coin(0.2) };
      }
      const input: InputMessage = {
        seq: tick, timestampMs: 0, look: { yaw: (random() - 0.5) * 0.3, pitch: (random() - 0.5) * 0.1 },
        keys: {
          forward: keys.w, backward: false, left: keys.a, right: keys.d, sprint: keys.sprint, crouch: keys.crouch,
          ads: keys.ads && !keys.sprint, jump: random() < 0.08, firing: false, reload: false,
          weaponSwitch: random() < 0.02 ? (random() < 0.5 ? 0 : 1) : null, melee: false, ability: false,
        },
      };
      const before = { ...prediction.physics.position };
      prediction.apply(input);
      travelled += Math.hypot(prediction.physics.position.x - before.x, prediction.physics.position.z - before.z);
      toServer.push(input);
      if (toServer.length > lag) room.handleInput("me", toServer.shift()!);
      room.tick();
      if (toClient.length > lag) prediction.reconcile(toClient.shift()!.players[0]!);
      expect(Math.hypot(prediction.error.x, prediction.error.y, prediction.error.z)).toBeLessThan(1e-6);
    }
    expect(travelled).toBeGreaterThan(100);
  });
});
