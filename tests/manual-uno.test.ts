import { test } from "node:test";
import assert from "node:assert/strict";
import { act, newGame } from "../src/server/game.js";
import { Rooms } from "../src/server/rooms.js";
import type { Card, Color, RoomAction, View } from "../src/shared/types.js";

const card = (id: string, color: Color, value: number): Card => ({
  id,
  color,
  kind: "number",
  value,
});
function fixture() {
  const game = newGame(0, undefined, 3);
  game.color = "red";
  game.discard = [card("top", "red", 5)];
  game.hands = [
    [card("play", "red", 3), card("keep", "blue", 9)],
    [card("next", "red", 4), card("next-keep", "green", 9)],
    [card("third", "red", 6), card("third-keep", "yellow", 8)],
  ];
  return game;
}

for (const legacyUno of [true, false, undefined])
  test(`play.uno=${legacyUno} cannot declare UNO or protect the remaining card from a catch`, () => {
    const game = fixture();
    act(game, 0, { type: "play", cardId: "play", uno: legacyUno });
    assert.equal(game.hands[0].length, 1);
    assert.equal(game.vulnerable[0], true);
    assert.equal(game.event!.declaredUno, false);
    assert.equal(game.activity.at(-1)!.event!.declaredUno, false);
    assert.ok(
      game.activity
        .at(-1)!
        .logMessages!.every((message) => message.key !== "server.log.uno"),
    );
    act(game, 2, { type: "catch", target: 0 });
    assert.equal(game.hands[0].length, 3);
    assert.equal(game.turn, 1);
  });

test("a separate UNO declaration works outside the player's turn, clears only their risk and preserves penalties", () => {
  const game = fixture();
  act(game, 0, { type: "play", cardId: "play" });
  game.penalty = 6;
  game.lastPenalty = 4;
  const hand = structuredClone(game.hands);
  const turn = game.turn;
  act(game, 0, { type: "uno" });
  assert.equal(game.vulnerable[0], false);
  assert.equal(game.turn, turn);
  assert.equal(game.penalty, 6);
  assert.equal(game.lastPenalty, 4);
  assert.deepEqual(game.hands, hand);
  assert.equal(game.event!.action, "uno");
  assert.equal(game.event!.declaredUno, true);
  assert.throws(() => act(game, 2, { type: "catch", target: 0 }), /没有漏喊/);
  const before = structuredClone(game);
  assert.throws(() => act(game, 2, { type: "uno" }), /只剩一张/);
  assert.deepEqual(game, before);
});

for (const value of [7, 0])
  test(`a ${value} leaves each one-card recipient vulnerable until they manually declare, even with legacy uno=true`, () => {
    const game = fixture();
    game.hands[0][0].value = value;
    game.hands[1] = [card("only-one", "green", 2)];
    game.hands[2] = [card("only-two", "yellow", 3)];
    act(game, 0, { type: "play", cardId: "play", target: 2, uno: true });
    assert.equal(game.event!.declaredUno, false);
    assert.equal(game.hands[0].length, 1);
    assert.equal(game.hands[2].length, 1);
    assert.equal(game.vulnerable[0], true);
    assert.equal(game.vulnerable[2], true);
    assert.equal(game.turn, 1);
    act(game, 2, { type: "uno" });
    assert.equal(game.vulnerable[2], false);
    assert.equal(game.vulnerable[0], true);
    assert.equal(game.turn, 1);
    act(game, 1, { type: "catch", target: 0 });
    assert.equal(game.hands[0].length, 3);
    assert.throws(() => act(game, 1, { type: "catch", target: 2 }), /没有漏喊/);
  });

function roomFixture() {
  const views = new Map<string, View>();
  const rooms = new Rooms((socket, view) => views.set(socket, view));
  const host = rooms.create("a", "Alice");
  rooms.join(host.room, "b", "Bob");
  rooms.join(host.room, "c", "Carol");
  const room = rooms.rooms.get(host.room)!;
  const move = (socket: string, action: RoomAction) =>
    rooms.update(socket, room.revision, action);
  for (const socket of ["a", "b", "c"])
    move(socket, { type: "ready", ready: true });
  move("a", { type: "start" });
  Object.assign(room.game!, {
    hands: fixture().hands,
    color: "red",
    discard: [card("top", "red", 5)],
  });
  move("a", { type: "play", cardId: "play", uno: true });
  return { rooms, room, views, move };
}

test("server order resolves manual UNO before a concurrent catch without changing the turn", () => {
  const { rooms, room, views, move } = roomFixture();
  assert.equal(views.get("a")!.unoNeeded, true);
  const sharedRevision = room.revision;
  rooms.update("a", sharedRevision, { type: "uno" });
  assert.equal(views.get("a")!.unoNeeded, false);
  assert.equal(views.get("b")!.canCatch, false);
  assert.equal(room.game!.turn, 1);
  assert.throws(
    () => rooms.update("b", sharedRevision, { type: "catch", target: 0 }),
    /状态已更新/,
  );
  assert.throws(() => move("b", { type: "catch", target: 0 }), /没有漏喊/);
  assert.equal(room.game!.hands[0].length, 1);
  const record = rooms.debugSnapshot("a");
  const play = record.entries.find((entry) => entry.action?.type === "play")!;
  assert.equal(play.action!.uno, true);
  assert.equal(play.after.game.event!.declaredUno, false);
  const declaration = record.entries.find(
    (entry) => entry.action?.type === "uno",
  )!;
  assert.equal(declaration.after.game.event!.declaredUno, true);
  assert.equal(
    record.server.rulesVersion,
    "no-mercy-multiplayer-manual-uno-v4",
  );
});

test("a catch received first cannot be undone by a stale or retried UNO declaration", () => {
  const { rooms, room, views, move } = roomFixture();
  const sharedRevision = room.revision;
  rooms.update("c", sharedRevision, { type: "catch", target: 0 });
  assert.equal(views.get("a")!.hand.length, 3);
  assert.throws(
    () => rooms.update("a", sharedRevision, { type: "uno" }),
    /状态已更新/,
  );
  assert.throws(() => move("a", { type: "uno" }), /只剩一张/);
  assert.equal(room.game!.hands[0].length, 3);
  assert.equal(room.game!.turn, 1);
});

test("the next valid turn operation still closes the previous catch window and stale UNO never reopens it", () => {
  const { rooms, room, move } = roomFixture();
  const oldRevision = room.revision;
  move("b", { type: "play", cardId: "next" });
  assert.equal(room.game!.vulnerable[0], false);
  assert.throws(
    () => rooms.update("a", oldRevision, { type: "uno" }),
    /状态已更新/,
  );
  assert.throws(() => move("c", { type: "catch", target: 0 }), /没有漏喊/);
  move("a", { type: "uno" });
  assert.equal(room.game!.turn, 2);
  assert.equal(room.game!.vulnerable[0], false);
});
