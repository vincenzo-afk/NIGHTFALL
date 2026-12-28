import {
  createDispatcher,
  type Envelope,
  type EventMessage,
  type InputMessage,
  type LobbyMessage,
  type SnapshotMessage,
} from "@nightfall/protocol";
import { io, type Socket } from "socket.io-client";

const SERVER_URL: string = import.meta.env.VITE_SERVER_URL ?? `${location.protocol}//${location.hostname}:3001`;

export interface NetHandlers {
  open(selfId: string): void;
  close(reason: string): void;
  snapshot(message: SnapshotMessage): void;
  event(message: EventMessage): void;
  lobby(message: LobbyMessage): void;
}

/** Typed wrapper over the socket; every message is a validated envelope. */
export class NetClient {
  private readonly socket: Socket;
  private readonly pingTimer: number;

  constructor(handlers: NetHandlers) {
    // A reconnect gets a new player id, so the player rejoins from the menu instead.
    this.socket = io(SERVER_URL, { transports: ["websocket"], reconnection: false, timeout: 8000 });
    this.socket.on("connect", () => handlers.open(this.socket.id!));
    this.socket.on("connect_error", () => handlers.close("Could not reach the game server."));
    this.socket.on("disconnect", () => handlers.close("Connection to the server was lost."));
    this.socket.on(
      "message",
      createDispatcher({
        input: () => {},
        snapshot: handlers.snapshot,
        event: handlers.event,
        lobby: handlers.lobby,
      }),
    );
    this.pingTimer = window.setInterval(() => {
      if (this.socket.connected) this.lobby({ kind: "ping", payload: { sentAtMs: performance.now() } });
    }, 1000);
  }

  lobby(payload: LobbyMessage): void {
    this.send({ type: "lobby", payload });
  }

  input(payload: InputMessage): void {
    this.send({ type: "input", payload });
  }

  dispose(): void {
    clearInterval(this.pingTimer);
    this.socket.removeAllListeners();
    this.socket.disconnect();
  }

  private send(message: Envelope): void {
    this.socket.emit("message", message);
  }
}
