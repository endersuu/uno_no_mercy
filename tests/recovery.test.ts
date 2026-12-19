import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { createRecovery } from "../src/client/recovery.js";
import type { Command } from "../src/client/transport.js";
import type { Reply } from "../src/shared/types.js";

const occupied: Reply = {
  ok: false,
  error: "occupied",
  message: { key: "server.error.seatInUse" },
};
const restored: Reply = { ok: true, room: "a", token: "renewed" };

function setup(...replies: (Reply | Promise<Reply>)[]) {
  const storage = new Map([
    ["uno-token-a", "original"],
    ["uno-name", "Alice"],
  ]);
  const env = { room: "a" as string | null, now: 0, failures: 0, clears: 0 };
  const calls: { data: Command; recovering: boolean }[] = [];
  const timers = new Set<() => void>();
  const session = createRecovery({
    commands: {
      busy: false,
      async send(data, recovering = false) {
        calls.push({ data, recovering });
        const reply = replies.shift();
        assert.ok(reply, "unexpected command");
        return reply;
      },
    },
    now: () => env.now,
    schedule(fn, delay) {
      assert.equal(delay, 1500);
      timers.add(fn);
      return () => timers.delete(fn);
    },
    roomFromUrl: () => env.room,
    replaceRoom: (room) => (env.room = room),
    get: (key) => storage.get(key) ?? null,
    set: (key, value) => storage.set(key, value),
    remove: (key) => storage.delete(key),
    render() {},
    disconnected() {},
    clearView: () => env.clears++,
    recoveryFailed: () => env.failures++,
  });
  async function fire(at: number) {
    assert.equal(timers.size, 1);
    const [fn] = timers;
    timers.delete(fn);
    env.now = at;
    fn();
    await flush();
  }
  return { session, env, storage, calls, timers, fire };
}

test("seat recovery retries transient failures without extending the 295s deadline", async () => {
  const { session, env, calls, timers, fire } = setup(
    occupied,
    { ok: false, error: "timeout" },
    { ok: false, error: "offline" },
  );
  session.connect();
  await flush();
  await fire(1500);
  // Simulate a throttled browser delivering the second timer late.
  await fire(293_500);
  assert.equal(session.recovering, true);
  assert.equal(env.failures, 0);
  assert.equal(calls.length, 3);
  for (const call of calls)
    assert.deepEqual(call, {
      data: { type: "join", room: "a", name: "Alice", token: "original" },
      recovering: true,
    });
  await fire(295_000);
  assert.equal(env.failures, 1);
  assert.equal(session.recovering, false);
  assert.equal(timers.size, 0);
  session.disconnect();
  session.connect();
  assert.equal(calls.length, 3);
});

for (const change of ["room", "token"] as const)
  test(`a changed ${change} invalidates the scheduled seat retry`, async () => {
    const { session, storage, env, calls, fire, timers } = setup(occupied);
    session.connect();
    await flush();
    if (change === "room") env.room = "b";
    else storage.set("uno-token-a", "replacement");
    await fire(1500);
    assert.equal(calls.length, 1);
    assert.equal(session.recovering, false);
    assert.equal(timers.size, 0);
  });

test("new room cancels recovery even if a queued callback still runs", async () => {
  const { session, env, calls, timers } = setup(occupied);
  session.connect();
  await flush();
  const [queued] = timers;
  session.newRoom();
  assert.equal(env.room, null);
  assert.equal(timers.size, 0);
  env.room = "a";
  queued();
  assert.equal(calls.length, 1);
  assert.equal(session.recovering, false);
});

test("a missing room stops automatic joins but allows an explicit retry", async () => {
  const { session, calls, timers } = setup(
    { ok: false, error: "gone", message: { key: "server.error.roomMissing" } },
    restored,
  );
  session.connect();
  await flush();
  assert.equal(session.recovering, false);
  assert.equal(timers.size, 0);
  session.disconnect();
  session.connect();
  assert.equal(calls.length, 1);
  await session.enter("Alice", "a");
  assert.equal(calls.length, 2);
});

test("a first join without a saved seat never retries a lost ACK", async () => {
  const { session, storage, calls, timers } = setup({
    ok: false,
    error: "timeout",
  });
  storage.delete("uno-token-a");
  session.connect();
  assert.equal(calls.length, 0);
  await session.enter("Bob");
  session.disconnect();
  session.connect();
  assert.deepEqual(calls, [
    { data: { type: "join", room: "a", name: "Bob" }, recovering: false },
  ]);
  assert.equal(session.recovering, false);
  assert.equal(timers.size, 0);
});

test("only the first state before the join ACK restores a seat", async () => {
  let ack!: (reply: Reply) => void;
  const { session, storage, calls } = setup(
    new Promise<Reply>((r) => (ack = r)),
  );
  session.connect();
  assert.equal(session.joining, true);
  session.enter("Alice");
  assert.equal(calls.length, 1);
  assert.deepEqual(session.consumeSync(), {
    restoringSeat: true,
    resync: true,
  });
  const normal = { restoringSeat: false, resync: false };
  assert.deepEqual(session.consumeSync(), normal);
  assert.equal(storage.get("uno-token-a"), "original");
  ack(restored);
  await flush();
  assert.equal(session.joining, false);
  assert.equal(session.recovering, false);
  assert.equal(storage.get("uno-token-a"), "renewed");
  assert.deepEqual(session.consumeSync(), normal);
});

test("leave clears only the current seat and only on success", async () => {
  const { session, storage, env, calls } = setup(
    restored,
    { ok: false, error: "offline" },
    { ok: true },
  );
  storage.set("uno-token-b", "other");
  session.connect();
  await flush();
  assert.equal(await session.leave("a"), false);
  assert.equal(storage.get("uno-token-a"), "renewed");
  assert.equal(env.room, "a");
  assert.equal(env.clears, 0);
  assert.equal(await session.leave("a"), true);
  assert.deepEqual(calls.at(-1)?.data, { type: "leave" });
  assert.equal(storage.has("uno-token-a"), false);
  assert.equal(storage.get("uno-token-b"), "other");
  assert.equal(env.room, null);
  assert.equal(env.clears, 1);
});

test("spectator disconnect exits immediately without reserving or autojoining a seat", async () => {
  const { session, storage, calls, timers, env } = setup(restored, restored);
  session.connect();
  await flush();
  session.observe({ room: "a", spectator: true });
  session.disconnect();
  assert.equal(env.clears, 1);
  assert.equal(storage.has("uno-token-a"), false);
  assert.equal(session.recovering, false);
  assert.equal(timers.size, 0);
  session.connect();
  await flush();
  assert.equal(calls.length, 1);
  await session.enter("Alice");
  assert.deepEqual(calls[1].data, { type: "join", room: "a", name: "Alice" });
});

test("refreshing a spectator tab does not automatically occupy a lobby seat", async () => {
  const { session, storage, calls, env } = setup();
  storage.set("uno-role-a", "spectator");
  session.connect();
  await flush();
  assert.equal(calls.length, 0);
  assert.equal(storage.has("uno-token-a"), false);
  assert.equal(env.clears, 1);
});

test("a spectator who takes a seat retains player reconnect behavior", async () => {
  const { session, storage, calls } = setup(restored, restored);
  session.connect();
  await flush();
  session.observe({ room: "a", spectator: true });
  session.observe({ room: "a", spectator: false });
  session.disconnect();
  session.connect();
  await flush();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].recovering, true);
  assert.equal(storage.get("uno-token-a"), "renewed");
});

test("a delayed spectator join ACK cannot restore credentials after disconnect", async () => {
  let ack!: (reply: Reply) => void;
  const { session, storage, calls } = setup(
    new Promise<Reply>((done) => (ack = done)),
  );
  storage.delete("uno-token-a");
  session.connect();
  const entering = session.enter("Alice");
  session.observe({ room: "a", spectator: true });
  session.disconnect();
  ack(restored);
  await entering;
  session.connect();
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(storage.has("uno-token-a"), false);
});
