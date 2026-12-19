import { test } from "node:test";
import assert from "node:assert/strict";
import { Rooms } from "../src/server/rooms.js";
import type { Card, View } from "../src/shared/types.js";
function setup() {
  let now = 0;
  const views = new Map<string, View>();
  const rooms = new Rooms(
    (id, v) => views.set(id, v),
    undefined,
    () => now,
  );
  const host = rooms.create("a", "Alice");
  const guest = rooms.join(host.room, "b", "Bob");
  rooms.update("a", views.get("a")!.revision, { type: "ready", ready: true });
  rooms.update("b", views.get("b")!.revision, { type: "ready", ready: true });
  rooms.update("a", views.get("a")!.revision, { type: "start" });
  return {
    rooms,
    host,
    guest,
    views,
    time: (n: number) => {
      now = n;
    },
  };
}
test("room starts after both prepare and host starts; late joining spectates; player hands stay private", () => {
  const { rooms, host, views } = setup();
  rooms.join(host.room, "c", "Carol");
  assert.equal(views.get("c")!.spectator, true);
  const a = views.get("a")!,
    b = views.get("b")!;
  assert.equal(a.phase, "playing");
  assert.equal(a.hand.length, 7);
  const deck = rooms.rooms.get(host.room)!.game!.deck;
  assert.equal(a.drawPileCount, deck.length);
  assert.equal(b.drawPileCount, deck.length);
  assert.ok(a.hand.every((c) => !JSON.stringify(b).includes(c.id)));
  for (const view of [a, b])
    assert.ok(deck.every((card) => !JSON.stringify(view).includes(card.id)));
  assert.ok(!JSON.stringify(a).includes("token"));
});
test("draw pile count reaches zero and updates for every player after recycling on the next draw", () => {
  const { rooms, host, views } = setup();
  const room = rooms.rooms.get(host.room)!;
  const game = room.game!;
  const card = (
    id: string,
    value: number,
    color: Card["color"] = "red",
  ): Card => ({
    id,
    kind: "number",
    color,
    value,
  });
  game.hands = [[card("alice-kept", 1, "blue")], [card("bob-kept", 2, "blue")]];
  game.deck = [card("last-draw-card", 9)];
  game.discard = [
    card("old-2", 2),
    card("old-3", 3),
    card("old-4", 4),
    card("top-5", 5),
  ];
  game.color = "red";
  game.turn = 0;
  assert.equal(rooms.view(room, 0).drawPileCount, 1);

  rooms.update("a", views.get("a")!.revision, { type: "draw" });
  for (const socket of ["a", "b"])
    assert.equal(views.get(socket)!.drawPileCount, 0);
  assert.equal(game.deck.length, 0);
  assert.equal(game.discard.length, 4);

  rooms.update("a", views.get("a")!.revision, {
    type: "play",
    cardId: "last-draw-card",
  });
  rooms.update("b", views.get("b")!.revision, { type: "draw" });
  assert.equal(game.deck.length, 3);
  assert.equal(game.discard.length, 1);
  assert.equal(game.discard[0].id, "last-draw-card");
  assert.equal(game.color, "red");
  for (const socket of ["a", "b"]) {
    const view = views.get(socket)!;
    assert.equal(view.drawPileCount, game.deck.length);
    assert.ok(
      game.deck.every((card) => !JSON.stringify(view).includes(card.id)),
    );
  }
});
test("manual pause blocks play and only initiator can resume", () => {
  const { rooms, views } = setup();
  rooms.update("a", views.get("a")!.revision, { type: "pause" });
  assert.throws(() =>
    rooms.update("b", views.get("b")!.revision, { type: "resume" }),
  );
  assert.throws(() =>
    rooms.update("a", views.get("a")!.revision, { type: "draw" }),
  );
  rooms.update("a", views.get("a")!.revision, { type: "resume" });
  assert.equal(views.get("a")!.pausedBy, null);
});
test("disconnect retains the original hand and history until just before five minutes", () => {
  const { rooms, host, views, time } = setup();
  const g = rooms.rooms.get(host.room)!.game!;
  g.hands[0] = [
    { id: "public-skip", kind: "skip", color: g.color },
    { id: "private-kept", kind: "number", color: g.color, value: 3 },
  ];
  rooms.update("a", views.get("a")!.revision, {
    type: "play",
    cardId: "public-skip",
  });
  const activity = structuredClone(views.get("a")!.activity);
  const ids = views.get("a")!.hand.map((c) => c.id);
  rooms.disconnect("a");
  assert.equal(views.get("b")!.disconnected, true);
  assert.equal(views.get("b")!.players[0].deadline, 300_000);
  time(240_000);
  rooms.expire();
  assert.equal(views.get("b")!.phase, "playing");
  assert.equal(rooms.rooms.get(host.room)!.seats[0]!.token, host.token);
  time(299_999);
  rooms.join(host.room, "a2", "Alice", host.token);
  assert.equal(views.get("b")!.disconnected, false);
  assert.deepEqual(
    views.get("a2")!.hand.map((c) => c.id),
    ids,
  );
  assert.deepEqual(views.get("a2")!.activity, activity);
  assert.deepEqual(views.get("b")!.activity, activity);
  assert.equal(
    views.get("a2")!.activity!.at(-1)!.event!.card!.id,
    "public-skip",
  );
  assert.equal(JSON.stringify(views.get("b")).includes("private-kept"), false);
  assert.throws(() => rooms.join(host.room, "a3", "Alice", host.token));
});
test("reconnect does not clear manual pause", () => {
  const { rooms, host, views } = setup();
  rooms.update("a", views.get("a")!.revision, { type: "pause" });
  rooms.disconnect("a");
  rooms.join(host.room, "a2", "Alice", host.token);
  assert.equal(views.get("b")!.pausedBy, 0);
});
test("the exact five-minute deadline ends the game and rejects a late reconnect", () => {
  const { rooms, host, views, time } = setup();
  rooms.disconnect("a");
  time(300_000);
  assert.throws(
    () => rooms.join(host.room, "a2", "Alice", host.token),
    /重连已超过 5 分钟/,
  );
  assert.equal(views.get("b")!.phase, "finished");
  assert.equal(views.get("b")!.winner, 1);
  assert.equal(views.get("b")!.closed, false);
  assert.match(views.get("b")!.reason, /断线超过 5 分钟/);
});
test("connected players do not expire merely for being idle longer than five minutes", () => {
  const { rooms, host, views, time } = setup();
  time(360_000);
  rooms.expire();
  assert.equal(rooms.rooms.has(host.room), true);
  assert.equal(views.get("a")!.phase, "playing");
  assert.equal(views.get("a")!.disconnected, false);
  assert.ok(
    views.get("a")!.players.every((player) => player.deadline === null),
  );
});
test("explicit leave ends immediately; last seat leaving deletes room", () => {
  const { rooms, host, views } = setup();
  rooms.leave("a");
  assert.equal(views.get("b")!.phase, "finished");
  rooms.update("b", views.get("b")!.revision, { type: "rematch" });
  assert.equal(views.get("b")!.canStart, false);
  rooms.leave("b");
  assert.equal(rooms.rooms.has(host.room), false);
});
test("both disconnected seats are retained for grace then deleted", () => {
  const { rooms, host, time } = setup();
  rooms.disconnect("a");
  rooms.disconnect("b");
  time(299_999);
  rooms.expire();
  assert.equal(rooms.rooms.has(host.room), true);
  time(300_000);
  rooms.expire();
  assert.equal(rooms.rooms.size, 0);
});
test("empty waiting room deleted immediately or after disconnect grace", () => {
  let now = 0;
  const r = new Rooms(
    () => {},
    undefined,
    () => now,
  );
  const a = r.create("a", "Alice");
  r.leave("a");
  assert.equal(r.rooms.has(a.room), false);
  r.create("b", "Bob");
  r.disconnect("b");
  now = 300_000;
  r.expire();
  assert.equal(r.rooms.size, 0);
});
test("waiting player reconnect stays in lobby and does not bypass readiness", () => {
  const r = new Rooms(() => {});
  const a = r.create("a", "Alice");
  r.disconnect("a");
  r.join(a.room, "b", "Bob");
  r.join(a.room, "a2", "Alice", a.token);
  assert.equal(r.rooms.get(a.room)!.game, null);
  assert.equal(r.rooms.get(a.room)!.seats[0]!.ready, false);
  assert.equal(r.view(r.rooms.get(a.room)!, 0).drawPileCount, 0);
});
test("both prepare again and host explicitly starts rematch; new deck; stale actions rejected", () => {
  const { rooms, host, views } = setup();
  const r = rooms.rooms.get(host.room)!;
  r.game!.winner = 0;
  const old = r.game;
  const revision = views.get("a")!.revision;
  rooms.update("a", revision, { type: "rematch" });
  assert.equal(r.game, old);
  assert.throws(
    () => rooms.update("a", revision, { type: "start" }),
    /状态已更新/,
  );
  rooms.update("b", revision, { type: "rematch" });
  assert.equal(r.game, old);
  rooms.update("a", views.get("a")!.revision, { type: "start" });
  assert.notEqual(r.game, old);
  assert.equal(views.get("a")!.activity!.length, 1);
  assert.equal(views.get("a")!.activity![0].event, null);
  assert.equal(r.game!.winner, null);
  assert.equal(r.game!.turn, 1);
  assert.deepEqual(
    r.seats.map((s) => s?.rematch),
    [false, false],
  );
});
