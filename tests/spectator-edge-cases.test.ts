import { test } from "node:test";
import assert from "node:assert/strict";
import { Rooms } from "../src/server/rooms.js";
import type { RoomAction, View } from "../src/shared/types.js";

function setup() {
  const views = new Map<string, View>();
  const rooms = new Rooms((socket, view) => views.set(socket, view));
  const host = rooms.create("p0", "Host");
  rooms.join(host.room, "p1", "Second");
  rooms.join(host.room, "p2", "Third");
  const room = rooms.rooms.get(host.room)!;
  const move = (socket: string, action: RoomAction) =>
    rooms.update(socket, room.revision, action);
  for (const socket of ["p0", "p1", "p2"])
    move(socket, { type: "ready", ready: true });
  move("p0", { type: "start" });
  const watcher = rooms.join(host.room, "w", "Watcher");
  return { rooms, room, host, watcher, views, move };
}

test("a spectator host can refill an empty finished table and start the next round", () => {
  const { rooms, room, host, views, move } = setup();
  move("p0", {
    type: "transferHost",
    spectatorId: views.get("w")!.spectatorId,
  });
  for (const socket of ["p0", "p1", "p2"]) rooms.leave(socket);
  assert.equal(rooms.rooms.has(host.room), true);
  assert.equal(views.get("w")!.isHost, true);
  assert.equal(views.get("w")!.phase, "finished");
  assert.equal(views.get("w")!.me, -1);
  assert.equal(views.get("w")!.spectating, null);
  assert.deepEqual(views.get("w")!.hand, []);
  assert.equal(views.get("w")!.canStart, false);
  assert.throws(() => move("w", { type: "watch", target: 0 }));
  move("w", { type: "seat", role: "player" });
  assert.equal(views.get("w")!.phase, "waiting");
  assert.equal(views.get("w")!.isHost, true);
  rooms.join(host.room, "next", "Next");
  move("w", { type: "ready", ready: true });
  move("next", { type: "ready", ready: true });
  move("w", { type: "start" });
  assert.equal(room.game!.hands.length, 2);
  assert.equal(rooms.debugSnapshot("w").round.round, 2);
});

test("watching a departing player falls back to another occupied seat immediately", () => {
  const { rooms, room, views, move } = setup();
  move("w", { type: "watch", target: 2 });
  const departedCards = room.game!.hands[2].map((card) => card.id);
  rooms.leave("p2");
  const view = views.get("w")!;
  assert.equal(view.me, 0);
  assert.equal(view.spectating, 0);
  assert.deepEqual(view.hand, views.get("p0")!.hand);
  for (const card of departedCards)
    assert.equal(JSON.stringify(view).includes(card), false);
  assert.throws(() => move("w", { type: "watch", target: 2 }));
  assert.equal(views.get("w")!.me, 0);
});

test("finished-room arrivals can take a new seat without inheriting an old hand and keep their token", () => {
  const { rooms, room, host, views, move } = setup();
  room.game!.winner = 0;
  const round = room.game!.roundId;
  const newcomer = rooms.join(host.room, "late", "Late arrival");
  assert.equal(views.get("late")!.spectator, true);
  move("late", { type: "seat", role: "player" });
  assert.equal(room.game, null);
  assert.equal(views.get("late")!.phase, "waiting");
  assert.equal(views.get("late")!.me, 3);
  assert.deepEqual(views.get("late")!.hand, []);
  rooms.disconnect("late");
  const resumed = rooms.join(host.room, "late2", "Ignored", newcomer.token);
  assert.equal(resumed.token, newcomer.token);
  assert.equal(views.get("late2")!.players[3].name, "Late arrival");
  move("late2", { type: "seat", role: "spectator" });
  assert.throws(
    () => rooms.join(host.room, "duplicate", "Duplicate", newcomer.token),
    /另一个页面/,
  );
  move("late2", { type: "seat", role: "player" });
  rooms.disconnect("late2");
  const again = rooms.join(host.room, "late3", "Ignored", newcomer.token);
  assert.equal(again.token, newcomer.token);
  assert.equal(views.get("late3")!.spectator, false);
  assert.equal(views.get("late3")!.me, 3);
  assert.deepEqual(rooms.debugSnapshot("late3", round).players, [
    "Host",
    "Second",
    "Third",
  ]);
});

test("malformed new action fields never change host, membership, or the live round", () => {
  const { room, views, move } = setup();
  const before = structuredClone(room.game);
  const revision = room.revision;
  const roster = views.get("p0")!.spectators;
  for (const action of [
    { type: "seat", role: null },
    { type: "seat", role: {} },
    { type: "seat" },
    { type: "transferHost", spectatorId: {} },
    { type: "transferHost", spectatorId: null },
    { type: "transferHost", target: "1" },
    { type: "transferHost", target: null },
    { type: "watch", target: {} },
    { type: "watch" },
  ]) {
    assert.throws(() => move("p0", action as RoomAction));
    assert.equal(room.revision, revision);
    assert.equal(views.get("p0")!.isHost, true);
    assert.deepEqual(views.get("p0")!.spectators, roster);
    assert.deepEqual(room.game, before);
  }
});
