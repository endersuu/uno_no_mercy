import { RECONNECT_GRACE_MS, type Reply, type View } from "../shared/types";
import type { SessionCommand } from "./commands";

interface RecoveryOptions {
  commands: {
    readonly busy: boolean;
    send(data: SessionCommand, recovering?: boolean): Promise<Reply>;
  };
  now(): number;
  schedule(run: () => void, delayMs: number): () => void;
  roomFromUrl(): string | null;
  replaceRoom(room: string | null): void;
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  render(): void;
  clearView(): void;
  disconnected(): void;
  recoveryFailed(): void;
}

interface Attempt {
  room: string;
  token: string;
  name: string;
  until: number;
  cancelTimer?: () => void;
}

const tokenKey = (room: string) => `uno-token-${room}`;
const roleKey = (room: string) => `uno-role-${room}`;

export function createRecovery(env: RecoveryOptions) {
  const { commands } = env;
  let online = false;
  let joining = false;
  let resync = true;
  let restoringSeat = false;
  let recovery: Attempt | null = null;
  let stoppedRoom: string | null = null;
  let observerDisconnect = 0;
  let spectatorRoom: string | null = null;

  function cancel() {
    recovery?.cancelTimer?.();
    recovery = null;
  }

  function retry(attempt: Attempt) {
    if (recovery !== attempt) return;
    attempt.cancelTimer?.();
    if (env.now() >= attempt.until) {
      stoppedRoom = attempt.room;
      cancel();
      env.clearView();
      env.recoveryFailed();
      return;
    }
    attempt.cancelTimer = env.schedule(() => {
      if (recovery !== attempt) return;
      if (
        env.roomFromUrl() !== attempt.room ||
        env.get(tokenKey(attempt.room)) !== attempt.token
      ) {
        cancel();
        env.render();
        return;
      }
      if (online && !joining) void joinOrCreate(attempt.name, attempt.room);
      else retry(attempt);
    }, 1500);
  }

  async function joinOrCreate(name: string, room: string | null) {
    if (joining) return;
    stoppedRoom = null;
    const token = room ? env.get(tokenKey(room)) : null;
    if (room && token) {
      if (recovery?.room !== room || recovery.token !== token) {
        cancel();
        recovery = {
          room,
          token,
          name,
          until: env.now() + RECONNECT_GRACE_MS - 5_000,
        };
      }
      if (env.now() >= recovery.until) {
        retry(recovery);
        return;
      }
    } else cancel();
    const attempt = recovery;
    const generation = observerDisconnect;
    joining = true;
    // The server can deliver the restored state before the join ACK.
    restoringSeat = !!token;
    try {
      const reply = await commands.send(
        room
          ? { type: "join", name, room, ...(token ? { token } : {}) }
          : { type: "create", name },
        !!attempt,
      );
      if (generation !== observerDisconnect) return;
      if (attempt && recovery !== attempt) return;
      if (reply.ok) {
        if (reply.room && reply.token) {
          cancel();
          env.set(tokenKey(reply.room), reply.token);
          env.replaceRoom(reply.room);
        }
        return;
      }
      const transient =
        reply.message?.key === "server.error.seatInUse" ||
        reply.error === "offline" ||
        reply.error === "timeout";
      if (attempt && !transient) {
        stoppedRoom = attempt.room;
        cancel();
      }
      env.clearView();
      if (attempt && transient) retry(attempt);
    } finally {
      joining = false;
      env.render();
    }
  }

  function connect() {
    resync = true;
    online = true;
    env.render();
    const room = env.roomFromUrl();
    if (
      room &&
      (spectatorRoom === room || env.get(roleKey(room)) === "spectator")
    ) {
      stopSpectating(room);
      return;
    }
    if (room && room !== stoppedRoom && env.get(tokenKey(room)))
      void joinOrCreate(env.get("uno-name") ?? "", room);
  }

  function disconnect() {
    online = false;
    resync = true;
    const room = env.roomFromUrl();
    if (
      room &&
      (spectatorRoom === room || env.get(roleKey(room)) === "spectator")
    ) {
      stopSpectating(room);
      return;
    }
    env.disconnected();
  }

  function stopSpectating(room: string) {
    observerDisconnect++;
    stoppedRoom = room;
    spectatorRoom = null;
    cancel();
    env.remove(tokenKey(room));
    env.remove(roleKey(room));
    env.clearView();
  }

  function consumeSync() {
    const flags = { resync, restoringSeat };
    resync = false;
    restoringSeat = false;
    return flags;
  }

  function newRoom() {
    if (commands.busy || joining) return;
    cancel();
    env.replaceRoom(null);
    env.render();
  }

  async function leave(room: string | null) {
    if (commands.busy) return false;
    cancel();
    const reply = await commands.send({ type: "leave" });
    if (!reply.ok) return false;
    if (room) {
      env.remove(tokenKey(room));
      env.remove(roleKey(room));
    }
    env.replaceRoom(null);
    env.clearView();
    return true;
  }

  return {
    connect,
    disconnect,
    consumeSync,
    observe(view: Pick<View, "room" | "spectator">) {
      spectatorRoom = view.spectator ? view.room : null;
      env.set(roleKey(view.room), view.spectator ? "spectator" : "player");
    },
    enter(name: string, room = env.roomFromUrl()) {
      if (commands.busy || joining) return;
      env.set("uno-name", name);
      return joinOrCreate(name, room);
    },
    get room() {
      return env.roomFromUrl();
    },
    get name() {
      return env.get("uno-name") ?? "";
    },
    newRoom,
    leave,
    get online() {
      return online;
    },
    get recovering() {
      return recovery !== null;
    },
    get joining() {
      return joining;
    },
  };
}
