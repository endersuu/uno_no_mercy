import { io, type Socket } from "socket.io-client";
import type { Reply, RoomAction, View } from "../shared/types";
import type { ClientAnalytics } from "./analytics";

export type Command =
  | { type: "create"; name: string }
  | { type: "join"; room: string; name: string; token?: string }
  | { type: "leave" }
  | { type: "action"; revision: number; action: RoomAction }
  | { type: "debug-export"; roundId: string };

interface Handlers {
  connect(): void;
  disconnect(): void;
  state(view: View): void;
}

export type Transport = ReturnType<typeof createTransport>;

export function createTransport(
  analytics: ClientAnalytics,
  handlers: Handlers,
) {
  const socket: Socket<
    Pick<Handlers, "state">,
    { command(data: Command, ack: (reply: Reply) => void): void }
  > = io({ autoConnect: false, auth: { analytics } });

  // Register once for the lifetime of the socket, including reconnects.
  socket.on("connect", handlers.connect);
  socket.on("disconnect", handlers.disconnect);
  socket.on("state", handlers.state);

  return {
    get connected() {
      return socket.connected;
    },
    connect() {
      socket.connect();
    },
    disconnect() {
      socket.disconnect();
    },
    // Keep state delivery independent of the ACK. Callers decide how to
    // handle a rejected request versus a server reply with ok: false.
    request(data: Command, timeoutMs: number): Promise<Reply> {
      return socket.timeout(timeoutMs).emitWithAck("command", data);
    },
  };
}
