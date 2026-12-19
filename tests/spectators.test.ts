import { test } from "node:test";
import assert from "node:assert/strict";
import { Rooms } from "../src/server/rooms.js";
import type { RoomAction, View } from "../src/shared/types.js";

function setup(count = 3) {
  let now = 0;
  const views = new Map<string, View>();
  const rooms = new Rooms(
    (socket, view) => views.set(socket, view),
    300_000,
    () => now,
  );
  const host = rooms.create("p0", "Player 0");
  const tokens = [host.token];
  for (let i = 1; i < count; i++)
    tokens.push(rooms.join(host.room, `p${i}`, `Player ${i}`).token);
  const room = rooms.rooms.get(host.room)!;
  const view = (socket: string) => views.get(socket)!;
  const move = (socket: string, action: RoomAction) =>
    rooms.update(socket, room.revision, action);
  const start = () => {
    for (const seat of room.seats)
      if (seat?.socket) move(seat.socket, { type: "ready", ready: true });
    const hostSocket = [...views.keys()].find((socket) => view(socket).isHost)!;
    move(hostSocket, { type: "start" });
  };
  const watch = (socket = "watcher", name = "Watcher") =>
    rooms.join(host.room, socket, name);
  return {
    rooms,
    room,
    host,
    tokens,
    views,
    view,
    move,
    start,
    watch,
    time: (value: number) => {
      now = value;
    },
  };
}

test("late spectators can switch every player's live hand without changing game state or revision", () => {
  const ctx = setup(8);
  ctx.start();
  const before = structuredClone(ctx.room.game);
  const revision = ctx.room.revision;
  const spectator = ctx.watch();
  assert.equal(ctx.view("watcher").spectator, true);
  assert.equal(ctx.view("p0").spectators?.length, 1);
  for (const target of [7, 0, 4, 1, 6, 2, 5, 3, 7]) {
    ctx.move("watcher", { type: "watch", target });
    const watched = ctx.view("watcher");
    const player = ctx.view(`p${target}`);
    assert.equal(watched.spectating, target);
    assert.equal(watched.me, target);
    for (const key of [
      "hand",
      "top",
      "color",
      "turn",
      "direction",
      "phase",
      "players",
      "event",
      "log",
      "playable",
      "catchTargets",
      "challenge",
      "roulette",
      "canCatch",
      "unoNeeded",
    ] as const)
      assert.deepEqual(watched[key], player[key], key);
    assert.equal(ctx.room.revision, revision);
    assert.deepEqual(ctx.room.game, before);
    const json = JSON.stringify(watched);
    assert.equal(json.includes(spectator.token), false);
    for (const token of ctx.tokens) assert.equal(json.includes(token), false);
    for (let other = 0; other < 8; other++)
      if (other !== target)
        for (const card of ctx.room.game!.hands[other])
          assert.equal(json.includes(card.id), false);
  }
});

test("selected spectator perspective receives live hand and public table updates", () => {
  const ctx = setup();
  ctx.start();
  const game = ctx.room.game!;
  game.hands[0] = [
    { id: "played", kind: "number", color: game.color, value: 3 },
    { id: "kept", kind: "number", color: game.color, value: 4 },
  ];
  ctx.watch();
  ctx.move("watcher", { type: "watch", target: 0 });
  ctx.move("p0", { type: "play", cardId: "played" });
  assert.deepEqual(ctx.view("watcher").hand, ctx.view("p0").hand);
  assert.equal(ctx.view("watcher").hand[0].id, "kept");
  assert.deepEqual(ctx.view("watcher").top, ctx.view("p0").top);
  assert.deepEqual(ctx.view("watcher").event, ctx.view("p0").event);
  assert.equal(ctx.view("watcher").unoNeeded, ctx.view("p0").unoNeeded);
  assert.deepEqual(ctx.view("watcher").playable, ctx.view("p0").playable);
});

test("spectators cannot perform game actions even when watching the current player", () => {
  const ctx = setup();
  ctx.start();
  ctx.watch();
  ctx.move("watcher", { type: "watch", target: 0 });
  const before = structuredClone(ctx.room.game);
  const revision = ctx.room.revision;
  const actions: RoomAction[] = [
    { type: "play", cardId: ctx.view("watcher").hand[0].id, color: "red" },
    { type: "draw" },
    { type: "uno" },
    { type: "catch", target: 1 },
    { type: "challenge" },
    { type: "roulette", color: "blue" },
    { type: "pause" },
    { type: "resume" },
    { type: "ready", ready: true },
    { type: "rematch" },
    { type: "start" },
    { type: "seat", role: "player" },
  ];
  for (const action of actions) {
    assert.throws(() => ctx.move("watcher", action), action.type);
    assert.deepEqual(ctx.room.game, before, action.type);
    assert.equal(ctx.room.revision, revision, action.type);
  }
});

test("players cannot inspect another hand and malformed spectator targets do not change perspective", () => {
  const ctx = setup();
  ctx.start();
  ctx.watch();
  assert.throws(() => ctx.move("p0", { type: "watch", target: 1 }));
  const before = structuredClone(ctx.view("watcher"));
  for (const target of [-1, 3, 1.5, NaN, "1", null, undefined]) {
    assert.throws(() =>
      ctx.move("watcher", { type: "watch", target } as unknown as RoomAction),
    );
    assert.deepEqual(ctx.view("watcher"), before);
  }
});

test("spectator disconnect and explicit leave remove them immediately without pausing or resetting players", () => {
  const ctx = setup();
  ctx.start();
  ctx.watch("w1", "One");
  ctx.watch("w2", "Two");
  const before = structuredClone(ctx.room.game);
  const revision = ctx.room.revision;
  ctx.rooms.disconnect("w1");
  assert.deepEqual(
    ctx.view("p0").spectators?.map((s) => s.name),
    ["Two"],
  );
  assert.throws(() => ctx.rooms.find("w1"));
  assert.equal(ctx.view("p0").disconnected, false);
  assert.equal(ctx.view("p0").pausedBy, null);
  ctx.rooms.leave("w2");
  assert.deepEqual(ctx.view("p0").spectators, []);
  assert.equal(ctx.room.revision, revision);
  assert.deepEqual(ctx.room.game, before);
  ctx.move("p0", { type: "pause" });
  ctx.move("p0", { type: "resume" });
});

test("spectators can switch perspective during a player's disconnect pause", () => {
  const ctx = setup();
  ctx.start();
  ctx.watch();
  ctx.rooms.disconnect("p1");
  const revision = ctx.room.revision;
  ctx.move("watcher", { type: "watch", target: 1 });
  assert.equal(ctx.view("watcher").disconnected, true);
  assert.deepEqual(ctx.view("watcher").hand, ctx.room.game!.hands[1]);
  assert.equal(ctx.room.revision, revision);
  ctx.rooms.disconnect("watcher");
  assert.equal(ctx.view("p0").disconnected, true);
  assert.equal(ctx.view("p0").players[1].deadline, 300_000);
  ctx.rooms.join(ctx.host.room, "p1", "Player 1", ctx.tokens[1]);
  assert.equal(ctx.view("p0").disconnected, false);
});

test("only the host can transfer ownership and the new host can start immediately", () => {
  const ctx = setup();
  for (let p = 0; p < 3; p++) ctx.move(`p${p}`, { type: "ready", ready: true });
  assert.throws(() => ctx.move("p1", { type: "transferHost", target: 2 }));
  ctx.move("p0", { type: "transferHost", target: 2 });
  assert.equal(ctx.view("p0").isHost, false);
  assert.equal(ctx.view("p2").isHost, true);
  assert.equal(ctx.view("p0").host, 2);
  assert.equal(ctx.view("p2").canStart, true);
  assert.throws(() => ctx.move("p0", { type: "start" }));
  ctx.move("p2", { type: "start" });
  assert.equal(ctx.view("p2").phase, "playing");
  const game = structuredClone(ctx.room.game);
  ctx.move("p2", { type: "transferHost", target: 1 });
  assert.equal(ctx.view("p1").isHost, true);
  assert.deepEqual(ctx.room.game, game);
});

test("host transfer rejects disconnected, missing and ambiguous targets", () => {
  const ctx = setup();
  ctx.rooms.disconnect("p2");
  for (const action of [
    { type: "transferHost", target: 2 },
    { type: "transferHost", target: 9 },
    { type: "transferHost", spectatorId: "missing" },
    { type: "transferHost" },
    { type: "transferHost", target: 1, spectatorId: "missing" },
  ] as RoomAction[]) {
    assert.throws(() => ctx.move("p0", action));
    assert.equal(ctx.view("p0").isHost, true);
  }
});

test("players move themselves to spectator and back before start, resetting readiness", () => {
  const ctx = setup();
  for (let p = 0; p < 3; p++) ctx.move(`p${p}`, { type: "ready", ready: true });
  ctx.move("p1", { type: "seat", role: "spectator" });
  assert.equal(ctx.view("p1").spectator, true);
  assert.equal(ctx.view("p1").me, -1);
  assert.deepEqual(ctx.view("p1").hand, []);
  assert.equal(ctx.view("p0").players.filter((p) => p.occupied).length, 2);
  assert.equal(ctx.view("p0").canStart, false);
  assert.ok(ctx.view("p0").players.every((p) => !p.ready));
  assert.deepEqual(
    ctx.view("p0").spectators?.map((p) => p.name),
    ["Player 1"],
  );
  assert.throws(() => ctx.move("p1", { type: "ready", ready: true }));
  ctx.move("p1", { type: "seat", role: "player" });
  assert.equal(ctx.view("p1").spectator, false);
  assert.equal(ctx.view("p0").players.filter((p) => p.occupied).length, 3);
  assert.deepEqual(ctx.view("p0").spectators, []);
  ctx.start();
  assert.equal(ctx.room.game!.hands.length, 3);
});

test("full room spectators can take a vacated seat but cannot displace an occupied seat", () => {
  const ctx = setup(8);
  ctx.watch();
  const revision = ctx.room.revision;
  assert.throws(() => ctx.move("watcher", { type: "seat", role: "player" }));
  assert.equal(ctx.room.revision, revision);
  ctx.move("p7", { type: "seat", role: "spectator" });
  ctx.move("watcher", { type: "seat", role: "player" });
  assert.equal(ctx.view("watcher").spectator, false);
  assert.equal(ctx.view("p7").spectator, true);
  assert.equal(ctx.view("p0").players.filter((p) => p.occupied).length, 8);
  assert.deepEqual(
    ctx.view("p0").spectators?.map((p) => p.name),
    ["Player 7"],
  );
  ctx.start();
  assert.equal(ctx.room.game!.hands.length, 8);
  assert.equal(ctx.view("p7").phase, "playing");
});

test("spectator hosts can start rounds and automatically transfer host on disconnect", () => {
  const ctx = setup();
  ctx.move("p2", { type: "seat", role: "spectator" });
  const id = ctx.view("p2").spectatorId!;
  ctx.move("p0", { type: "transferHost", spectatorId: id });
  assert.equal(ctx.view("p2").isHost, true);
  assert.equal(ctx.view("p0").host, -1);
  assert.equal(ctx.view("p0").hostSpectatorId, id);
  ctx.move("p0", { type: "ready", ready: true });
  ctx.move("p1", { type: "ready", ready: true });
  ctx.move("p2", { type: "start" });
  const before = structuredClone(ctx.room.game);
  ctx.rooms.disconnect("p2");
  assert.equal(ctx.view("p0").isHost, true);
  assert.equal(ctx.view("p0").disconnected, false);
  assert.deepEqual(ctx.view("p0").spectators, []);
  assert.deepEqual(ctx.room.game, before);
});

test("host identity follows their own seat changes and spectator-only lobbies remain usable", () => {
  const ctx = setup(1);
  ctx.move("p0", { type: "seat", role: "spectator" });
  assert.equal(ctx.rooms.rooms.has(ctx.host.room), true);
  assert.equal(ctx.view("p0").isHost, true);
  assert.equal(ctx.view("p0").spectator, true);
  ctx.move("p0", { type: "seat", role: "player" });
  assert.equal(ctx.view("p0").isHost, true);
  assert.equal(ctx.view("p0").spectator, false);
  ctx.move("p0", { type: "seat", role: "spectator" });
  ctx.rooms.disconnect("p0");
  assert.equal(ctx.rooms.rooms.has(ctx.host.room), false);
});

test("finished round spectator roster persists and self seating starts a fresh lobby for rematch", () => {
  const ctx = setup();
  ctx.start();
  ctx.watch();
  const first = ctx.room.game!.roundId;
  ctx.room.game!.winner = 0;
  ctx.move("p0", { type: "ready", ready: true });
  assert.equal(ctx.view("watcher").phase, "finished");
  assert.deepEqual(
    ctx.view("p0").spectators?.map((s) => s.name),
    ["Watcher"],
  );
  ctx.move("p1", { type: "seat", role: "spectator" });
  assert.equal(ctx.view("p0").phase, "waiting");
  assert.deepEqual(ctx.view("watcher").hand, []);
  assert.equal(ctx.room.game, null);
  ctx.move("watcher", { type: "seat", role: "player" });
  ctx.start();
  assert.equal(ctx.view("p1").spectator, true);
  assert.equal(ctx.view("watcher").spectator, false);
  assert.equal(ctx.view("watcher").hand.length, 7);
  assert.equal(ctx.room.game!.hands.length, 3);
  assert.notEqual(ctx.room.game!.roundId, first);
  assert.deepEqual(ctx.rooms.debugSnapshot("p0", first).players, [
    "Player 0",
    "Player 1",
    "Player 2",
  ]);
  assert.equal(ctx.rooms.debugSnapshot("p0").round.round, 2);
});

test("spectator perspective follows the same member when rematch compacts departed seats", () => {
  const ctx = setup(4);
  ctx.start();
  ctx.watch();
  ctx.move("watcher", { type: "watch", target: 3 });
  ctx.rooms.leave("p1");
  ctx.rooms.leave("p2");
  ctx.room.game!.winner = 0;
  ctx.start();
  assert.equal(ctx.view("watcher").spectating, 1);
  assert.equal(ctx.view("p3").me, 1);
  assert.deepEqual(ctx.view("watcher").hand, ctx.view("p3").hand);
});

test("a spectator can replace a departed player after the round ends and keep the room usable", () => {
  const ctx = setup(2);
  ctx.start();
  ctx.watch();
  ctx.rooms.leave("p1");
  assert.equal(ctx.view("watcher").phase, "finished");
  assert.equal(ctx.view("p0").closed, false);
  ctx.move("watcher", { type: "seat", role: "player" });
  ctx.start();
  assert.equal(ctx.view("watcher").phase, "playing");
  assert.equal(ctx.view("watcher").spectator, false);
  assert.equal(ctx.room.game!.hands.length, 2);
});

test("spectator departure preserves prepared seats and readiness to start", () => {
  const ctx = setup(8);
  ctx.watch();
  for (let p = 0; p < 8; p++) ctx.move(`p${p}`, { type: "ready", ready: true });
  const revision = ctx.room.revision;
  ctx.rooms.disconnect("watcher");
  assert.equal(ctx.view("p0").canStart, true);
  assert.ok(ctx.view("p0").players.every((player) => player.ready));
  assert.equal(ctx.room.revision, revision);
  ctx.move("p0", { type: "start" });
  assert.equal(ctx.room.game!.hands.length, 8);
});
