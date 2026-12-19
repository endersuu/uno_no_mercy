import { test } from "node:test";
import assert from "node:assert/strict";
import { Rooms } from "../src/server/rooms.js";
import { eliminatePlayer } from "../src/server/game.js";
import type { RoomAction, View } from "../src/shared/types.js";

function lobby(count: number) {
  let now = 0;
  const views = new Map<string, View>();
  const rooms = new Rooms(
    (id, view) => views.set(id, view),
    300_000,
    () => now,
  );
  const host = rooms.create("p0", "Player 0");
  const tokens = [host.token];
  for (let i = 1; i < count; i++)
    tokens.push(rooms.join(host.room, `p${i}`, `Player ${i}`).token);
  const room = rooms.rooms.get(host.room)!;
  const move = (p: number, action: RoomAction) =>
    rooms.update(`p${p}`, room.revision, action);
  const prepare = () => {
    for (let i = 0; i < count; i++)
      if (room.seats[i]?.socket) move(i, { type: "ready", ready: true });
  };
  return {
    rooms,
    room,
    host,
    tokens,
    views,
    move,
    prepare,
    time: (value: number) => {
      now = value;
    },
  };
}

test("one ready player cannot start; eight ready players wait for their host; ninth spectates", () => {
  const one = lobby(1);
  one.prepare();
  assert.equal(one.views.get("p0")!.canStart, false);
  assert.throws(() => one.move(0, { type: "start" }), /至少需要 2/);
  const ctx = lobby(8);
  assert.equal(ctx.views.get("p0")!.capacity, 8);
  assert.equal(ctx.views.get("p0")!.host, 0);
  ctx.rooms.join(ctx.host.room, "p8", "Ninth");
  assert.equal(ctx.views.get("p8")!.spectator, true);
  assert.equal(
    ctx.views.get("p0")!.players.filter((p) => p.occupied).length,
    8,
  );
  ctx.prepare();
  assert.equal(ctx.views.get("p0")!.canStart, true);
  assert.equal(ctx.room.game, null);
  assert.throws(() => ctx.move(1, { type: "start" }), /只有房主/);
  ctx.move(7, { type: "ready", ready: false });
  assert.equal(ctx.views.get("p0")!.canStart, false);
  assert.throws(() => ctx.move(0, { type: "start" }), /准备/);
  ctx.move(7, { type: "ready", ready: true });
  ctx.move(0, { type: "start" });
  assert.equal(ctx.room.game!.hands.length, 8);
  assert.equal(ctx.views.get("p7")!.phase, "playing");
  assert.throws(
    () => ctx.move(0, { type: "ready", ready: true }),
    /本局还未结束/,
  );
});

test("eight players can prepare from the same revision without rejecting concurrent clicks", () => {
  const ctx = lobby(8);
  const sharedRevision = ctx.room.revision;
  for (let p = 0; p < 8; p++)
    ctx.rooms.update(`p${p}`, sharedRevision, { type: "ready", ready: true });
  assert.equal(ctx.views.get("p0")!.canStart, true);
  assert.ok(ctx.room.seats.every((seat) => seat?.ready));
  assert.equal(ctx.room.game, null);
  ctx.move(0, { type: "start" });
  assert.equal(ctx.views.get("p0")!.phase, "playing");
  assert.throws(
    () =>
      ctx.rooms.update("p1", sharedRevision, { type: "ready", ready: true }),
    /本局还未结束/,
  );
});

test("stale start cannot override another player's cancellation even though stale ready can update a seat", () => {
  const ctx = lobby(3);
  ctx.prepare();
  const readyRevision = ctx.room.revision;
  ctx.rooms.update("p2", 0, { type: "ready", ready: false });
  assert.equal(ctx.views.get("p0")!.canStart, false);
  assert.throws(
    () => ctx.rooms.update("p0", readyRevision, { type: "start" }),
    /状态已更新/,
  );
  assert.throws(() => ctx.move(0, { type: "start" }), /准备/);
  assert.equal(ctx.room.game, null);
  assert.equal(ctx.room.seats[2]!.ready, false);
});

test("future and invalid readiness revisions are rejected without changing readiness", () => {
  const ctx = lobby(2);
  const revision = ctx.room.revision;
  for (const value of [revision + 1, -1, NaN, Infinity, 1.5])
    for (const action of [
      { type: "ready", ready: true },
      { type: "rematch" },
    ] as const) {
      assert.throws(() => ctx.rooms.update("p0", value, action), /状态已更新/);
      assert.equal(ctx.room.revision, revision);
      assert.equal(ctx.room.seats[0]!.ready, false);
    }
});

for (let count = 2; count <= 8; count++) {
  test(`${count} players receive only their own seven cards and public player counts`, () => {
    const ctx = lobby(count);
    ctx.prepare();
    ctx.move(0, { type: "start" });
    for (let p = 0; p < count; p++) {
      const view = ctx.views.get(`p${p}`)!;
      assert.equal(view.me, p);
      assert.equal(view.hand.length, 7);
      assert.equal(view.players.length, count);
      assert.ok(
        view.players.every(
          (player) =>
            player.occupied &&
            !player.eliminated &&
            !player.ready &&
            player.count === 7,
        ),
      );
      const json = JSON.stringify(view);
      for (let other = 0; other < count; other++)
        if (other !== p)
          for (const card of ctx.room.game!.hands[other])
            assert.equal(json.includes(card.id), false);
      for (const token of ctx.tokens) assert.equal(json.includes(token), false);
    }
  });
}

test("roster changes reset readiness and departed host transfers ownership without starting", () => {
  const ctx = lobby(2);
  ctx.prepare();
  ctx.rooms.join(ctx.host.room, "p2", "Player 2");
  assert.equal(ctx.views.get("p0")!.canStart, false);
  assert.ok(ctx.views.get("p0")!.players.every((player) => !player.ready));
  ctx.rooms.leave("p0");
  assert.equal(ctx.views.get("p1")!.host, 1);
  assert.equal(ctx.views.get("p1")!.players[0].occupied, false);
  ctx.move(1, { type: "ready", ready: true });
  ctx.move(2, { type: "ready", ready: true });
  ctx.move(1, { type: "start" });
  assert.equal(ctx.views.get("p1")!.me, 0);
  assert.equal(ctx.views.get("p1")!.host, 0);
  assert.equal(ctx.views.get("p2")!.me, 1);
  assert.deepEqual(ctx.rooms.debugSnapshot("p1").players, [
    "Player 1",
    "Player 2",
  ]);
});

test("disconnect clears readiness, transfers an offline host and reconnect does not auto-start", () => {
  const ctx = lobby(3);
  ctx.prepare();
  ctx.rooms.disconnect("p0");
  assert.equal(ctx.views.get("p1")!.host, 1);
  assert.equal(ctx.views.get("p1")!.players[0].ready, false);
  assert.equal(ctx.views.get("p1")!.canStart, false);
  ctx.rooms.join(ctx.host.room, "p0", "Player 0", ctx.tokens[0]);
  assert.equal(ctx.room.game, null);
  assert.equal(ctx.views.get("p0")!.players[0].ready, false);
  ctx.move(0, { type: "ready", ready: true });
  ctx.move(1, { type: "start" });
  assert.equal(ctx.views.get("p0")!.phase, "playing");
});

test("leaving during a round eliminates only that seat, clears their pause, and preserves indices", () => {
  const ctx = lobby(4);
  ctx.prepare();
  ctx.move(0, { type: "start" });
  ctx.move(0, { type: "pause" });
  const held = ctx.room.game!.hands.map((hand) => hand.map((card) => card.id));
  ctx.rooms.leave("p0");
  const view = ctx.views.get("p2")!;
  assert.equal(view.phase, "playing");
  assert.equal(view.host, 1);
  assert.equal(view.me, 2);
  assert.equal(view.turn, 1);
  assert.equal(view.pausedBy, null);
  assert.equal(view.closed, false);
  assert.equal(view.players[0].name, "Player 0");
  assert.equal(view.players[0].occupied, false);
  assert.equal(view.players[0].eliminated, true);
  assert.deepEqual(
    ctx.room.game!.hands.map((hand) => hand.map((card) => card.id)),
    held,
  );
  ctx.rooms.join(ctx.host.room, "replacement", "New player");
  assert.equal(ctx.views.get("replacement")!.spectator, true);
  assert.equal(ctx.views.get("replacement")!.players[0].occupied, false);
});

test("Mercy spectators cannot act or pause and their disconnect does not block live players", () => {
  const ctx = lobby(3);
  ctx.prepare();
  ctx.move(0, { type: "start" });
  eliminatePlayer(ctx.room.game!, 2, "Mercy 淘汰。");
  assert.throws(() => ctx.move(2, { type: "pause" }), /已淘汰/);
  assert.throws(() => ctx.move(2, { type: "uno" }), /已淘汰/);
  ctx.rooms.disconnect("p2");
  const active = ctx.views.get("p0")!;
  assert.equal(active.disconnected, false);
  assert.equal(active.players[2].eliminated, true);
  ctx.move(0, { type: "pause" });
  ctx.move(0, { type: "resume" });
  ctx.rooms.join(ctx.host.room, "p2", "Player 2", ctx.tokens[2]);
  assert.deepEqual(ctx.views.get("p2")!.playable, []);
  assert.deepEqual(ctx.views.get("p2")!.catchTargets, []);
});

test("multiple expired seats are removed without skipping anyone; remaining pair continues", () => {
  const ctx = lobby(4);
  ctx.prepare();
  ctx.move(0, { type: "start" });
  ctx.rooms.disconnect("p0");
  ctx.rooms.disconnect("p1");
  assert.equal(ctx.views.get("p2")!.disconnected, true);
  ctx.time(300_000);
  ctx.rooms.expire();
  const view = ctx.views.get("p2")!;
  assert.equal(view.phase, "playing");
  assert.equal(view.disconnected, false);
  assert.equal(view.host, 2);
  assert.deepEqual(ctx.room.game!.eliminated, [true, true, false, false]);
  assert.equal(view.turn, 2);
  ctx.rooms.leave("p3");
  assert.equal(ctx.views.get("p2")!.winner, 2);
  assert.equal(ctx.views.get("p2")!.phase, "finished");
});

test("next round compacts departed seats only after archiving old player indices", () => {
  const ctx = lobby(4);
  ctx.prepare();
  ctx.move(0, { type: "start" });
  const first = ctx.room.game!.roundId;
  ctx.rooms.leave("p0");
  ctx.rooms.leave("p2");
  ctx.room.game!.winner = 3;
  ctx.move(1, { type: "ready", ready: true });
  ctx.move(3, { type: "ready", ready: true });
  assert.equal(ctx.room.game!.roundId, first);
  ctx.move(1, { type: "start" });
  assert.equal(ctx.views.get("p1")!.me, 0);
  assert.equal(ctx.views.get("p3")!.me, 1);
  assert.equal(ctx.views.get("p1")!.host, 0);
  assert.deepEqual(ctx.room.game!.eliminated, [false, false]);
  const old = ctx.rooms.debugSnapshot("p1", first);
  assert.deepEqual(old.players, [
    "Player 0",
    "Player 1",
    "Player 2",
    "Player 3",
  ]);
  assert.equal(old.entries.at(-1)!.action!.type, "start");
  assert.equal(old.entries.at(-1)!.actor, 1);
  assert.equal(old.entries.at(-1)!.after.game.winner, 3);
  const current = ctx.rooms.debugSnapshot("p1");
  assert.deepEqual(current.players, ["Player 1", "Player 3"]);
  assert.equal(current.current.game.direction, 1);
  assert.equal(current.round.round, 2);
});

test("invalid readiness and target payloads fail without changing room or leaking raw payloads", () => {
  const ctx = lobby(3);
  assert.throws(
    () => ctx.move(0, { type: "ready", ready: "yes" } as unknown as RoomAction),
    /无效准备/,
  );
  assert.equal(ctx.room.seats[0]!.ready, false);
  ctx.prepare();
  ctx.move(0, { type: "start" });
  const initial = ctx.rooms.debugSnapshot("p0").current;
  for (const target of [-1, 6, 0.5, "secret-target", { secret: "payload" }]) {
    assert.throws(
      () => ctx.move(0, { type: "catch", target } as unknown as RoomAction),
      /有效玩家/,
    );
    assert.deepEqual(ctx.rooms.debugSnapshot("p0").current, initial);
  }
  assert.equal(
    JSON.stringify(ctx.rooms.debugSnapshot("p0")).includes("secret-target"),
    false,
  );
});

test("multiplayer catch targets and selected swap target are public and preserved in debug records", () => {
  const ctx = lobby(3);
  ctx.prepare();
  ctx.move(0, { type: "start" });
  const game = ctx.room.game!;
  game.hands[0] = [
    { id: "seven", kind: "number", color: game.color, value: 7 },
    { id: "kept", kind: "number", color: game.color, value: 4 },
  ];
  game.hands[1] = [
    { id: "hidden-one", kind: "number", color: "red", value: 2 },
  ];
  game.hands[2] = [
    { id: "hidden-two", kind: "number", color: "blue", value: 3 },
  ];
  game.vulnerable = [false, true, true];
  assert.deepEqual(ctx.rooms.view(ctx.room, 0).catchTargets, [1, 2]);
  ctx.move(0, { type: "play", cardId: "seven", target: 2 });
  const after = ctx.views.get("p0")!;
  assert.equal(after.hand[0].id, "hidden-two");
  assert.equal(after.event!.target, 2);
  assert.equal(JSON.stringify(after).includes("hidden-one"), false);
  const snapshot = ctx.rooms.debugSnapshot("p0");
  assert.equal(snapshot.entries.at(-1)!.action!.target, 2);
  assert.equal(snapshot.current.game.direction, 1);
  assert.deepEqual(snapshot.current.game.eliminated, [false, false, false]);
});
