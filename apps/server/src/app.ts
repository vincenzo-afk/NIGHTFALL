import { createServer, type Server as HttpServer } from "node:http";
import express from "express";
import { Server } from "socket.io";
import { createDispatcher } from "@nightfall/protocol";
import { config, env } from "./config";
import { logger } from "./logger";
import { LobbyManager } from "./rooms/LobbyManager";

/** Generous cap: clients send 20 inputs/s plus pings. */
const MAX_MESSAGES_PER_SECOND = 120;
const MAX_ROOMS_PER_SOCKET = 5;

export interface GameServer {
  http: HttpServer;
  lobby: LobbyManager;
  close(): Promise<void>;
}

export function createGameServer(): GameServer {
  const app = express();
  app.disable("x-powered-by");
  const http = createServer(app);
  const io = new Server(http, { cors: { origin: env.corsOrigins }, maxHttpBufferSize: 16 * 1024 });
  const lobby = new LobbyManager(config, (playerId, message) => io.to(playerId).emit("message", message));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", rooms: lobby.rooms.size, players: io.engine.clientsCount });
  });

  io.on("connection", (socket) => {
    logger.info({ id: socket.id }, "player connected");
    let windowStart = 0;
    let received = 0;
    let roomsCreated = 0;
    const ignore = () => {};
    const dispatch = createDispatcher({
      input: (input) => lobby.room(socket.id)?.handleInput(socket.id, input),
      lobby: (message) => {
        if (message.kind === "create-room" && ++roomsCreated > MAX_ROOMS_PER_SOCKET) return;
        lobby.handle(socket.id, message);
      },
      // Server-to-client only.
      snapshot: ignore,
      event: ignore,
    });
    socket.on("message", (envelope: unknown) => {
      const now = Date.now();
      if (now - windowStart >= 1000) {
        windowStart = now;
        received = 0;
      }
      if (++received > MAX_MESSAGES_PER_SECOND) return;
      dispatch(envelope);
    });
    socket.on("disconnect", (reason) => {
      lobby.leave(socket.id);
      logger.info({ id: socket.id, reason }, "player disconnected");
    });
  });

  // Accumulate real time so timer jitter does not slow the simulation down.
  const tickMs = 1000 / config.movement.tickRate;
  let last = performance.now();
  let owed = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    owed = Math.min(owed + now - last, tickMs * 5);
    last = now;
    for (; owed >= tickMs; owed -= tickMs) {
      try {
        lobby.tick();
      } catch (err) {
        logger.error({ err }, "tick failed");
      }
    }
  }, tickMs / 4);

  return {
    http,
    lobby,
    close: async () => {
      clearInterval(timer);
      await io.close();
    },
  };
}
