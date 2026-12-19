import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { createUno } from "../src/client/uno.js";
import type { Command } from "../src/client/transport.js";
import { act } from "../src/server/game.js";
import type { Reply, View } from "../src/shared/types.js";
import { match } from "./browser/room-fixture.js";

const declaration = (revision: number) => ({
  type: "action",
  action: { type: "uno" },
  revision,
});

function setup(initial: View) {
  let current = initial;
  const sent: Command[] = [];
  const toasts: string[] = [];
  const presses: number[] = [];
  let ack!: (reply: Reply) => void;
  const first = new Promise<Reply>((resolve) => (ack = resolve));
  const uno = createUno({
    transport: {
      connected: true,
      request(command) {
        sent.push(command);
        return sent.length === 1 ? first : Promise.resolve<Reply>({ ok: true });
      },
    },
    session: { online: true, recovering: false },
    current: () => current,
    hidden: () => false,
    onPress: () => presses.push(sent.length),
    toast: (message) => toasts.push(message),
  });
  function push(view: View) {
    const next = { ...view, revision: current.revision + 1 };
    uno.observe(next);
    current = next;
    if (next.pausedBy !== null) uno.align(next);
    return next;
  }
  return { uno, push, sent, presses, toasts, ack };
}

function pressBeforePlayState() {
  const room = match();
  const before = room.view();
  const client = setup(before);
  const cardId = before.hand[0].id;
  const finish = client.uno.beginPlay(before, cardId);
  client.uno.press();
  act(room.game, before.me, { type: "play", cardId });
  const played = client.push(room.view());
  assert.equal(client.uno.needed, true);
  assert.equal(client.sent.length, 0);
  return { ...client, finish, played };
}

test("a direct UNO press before the play ACK supersedes an earlier queued press", async () => {
  const { uno, sent, presses, finish, played, ack } = pressBeforePlayState();
  uno.press();
  assert.deepEqual(presses, [0, 0]);
  assert.deepEqual(sent, [declaration(played.revision)]);
  finish(true);
  await flush();
  ack({ ok: true });
  await flush();
  assert.deepEqual(sent, [declaration(played.revision)]);
});

test("a late play ACK cannot retry a rejected direct declaration", async () => {
  const { uno, sent, finish, played, ack } = pressBeforePlayState();
  uno.press();
  ack({
    ok: false,
    error: "busy",
    message: { key: "server.error.rateLimited" },
  });
  await flush();
  finish(true);
  await flush();
  assert.deepEqual(sent, [declaration(played.revision)]);
  uno.press();
  assert.deepEqual(sent, [
    declaration(played.revision),
    declaration(played.revision),
  ]);
});

test("a pause cancels the queued press even if the same card is eligible again before the ACK", async () => {
  const { uno, push, sent, finish, played, ack } = pressBeforePlayState();
  push({ ...played, pausedBy: 1, unoNeeded: false });
  const resumed = push(played);
  assert.equal(uno.needed, true);
  finish(true);
  await flush();
  assert.deepEqual(sent, []);
  uno.press();
  assert.deepEqual(sent, [declaration(resumed.revision)]);
  ack({ ok: true });
});

test("an in-flight UNO blocks newer revisions until a silent stale rejection and a fresh press", async () => {
  const room = match(2, 1);
  room.game.hands[1].length = 1;
  room.game.vulnerable.fill(true);
  const before = room.view();
  const { uno, push, sent, presses, toasts, ack } = setup(before);
  uno.press();
  act(room.game, 1, { type: "uno" });
  const next = push(room.view());
  assert.equal(uno.needed, true);
  uno.press();
  assert.deepEqual(presses, [0, 1]);
  assert.deepEqual(sent, [declaration(before.revision)]);
  ack({
    ok: false,
    error: "stale",
    message: { key: "server.error.staleState" },
  });
  await flush();
  assert.deepEqual(toasts, []);
  assert.deepEqual(sent, [declaration(before.revision)]);
  uno.press();
  assert.deepEqual(sent, [
    declaration(before.revision),
    declaration(next.revision),
  ]);
});

test("spectators cannot declare UNO or play its local sound from a watched eligible hand", async () => {
  const room = match(2, 1);
  room.game.vulnerable[0] = true;
  const { uno, sent, presses } = setup({
    ...room.view(),
    spectator: true,
    spectating: 0,
  });
  assert.equal(uno.needed, false);
  uno.press();
  await flush();
  assert.deepEqual(sent, []);
  assert.deepEqual(presses, []);
});

for (const change of ["perspective", "role"] as const)
  test(`a ${change} change cancels a queued UNO press before a late play ACK`, async () => {
    const { uno, push, sent, finish, played } = pressBeforePlayState();
    push({
      ...played,
      spectator: change === "role",
      me: change === "perspective" ? 1 : played.me,
    });
    push(played);
    assert.equal(uno.needed, true);
    finish(true);
    await flush();
    assert.deepEqual(
      sent,
      [],
      "returning to the original view cannot revive its old press",
    );
  });
