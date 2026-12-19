import { test } from "node:test";
import assert from "node:assert/strict";
import { tableOrder } from "../src/client/table-order.js";
import { newGame, nextActivePlayer } from "../src/server/game.js";
import { MAX_PLAYERS, type PlayerView } from "../src/shared/types.js";

function player(seat: number): PlayerView {
  return {
    name: String(seat),
    connected: true,
    occupied: true,
    count: 7,
    rematch: false,
    deadline: null,
  };
}

test("every ring follows the server's next active seat from every perspective", () => {
  for (let size = 3; size <= MAX_PLAYERS; size++) {
    const game = newGame(0, undefined, size);
    const players = game.hands.map((_, i) => player(i));
    for (let out = 0; out <= size - 2; out++) {
      if (out) players[out - 1].eliminated = game.eliminated[out - 1] = true;
      for (const direction of [1, -1] as const) {
        game.direction = direction;
        for (let turn = out; turn < size; turn++) {
          for (let me = 0; me < size; me++) {
            const order = tableOrder({
              players,
              me,
              turn,
              direction,
              phase: "playing",
            });
            assert.deepEqual(
              order.clockwise,
              players.map((_, i) => (i + me) % size),
            );
            assert.equal(order.current, turn);
            assert.equal(order.next, nextActivePlayer(game, turn));
          }
        }
      }
    }
  }
});

test("keep disconnected and departed seats, omit empty slots and clear highlights at round end", () => {
  const players = [
    player(0),
    { ...player(1), connected: false },
    { ...player(2), occupied: false, eliminated: true },
    { ...player(3), occupied: false },
  ];
  const view = { players, me: 0, turn: 0, phase: "playing" } as const;
  assert.deepEqual(tableOrder(view), {
    clockwise: [0, 1, 2],
    current: 0,
    next: 1,
  });
  assert.deepEqual(tableOrder({ ...view, me: -1, phase: "finished" }), {
    clockwise: [0, 1, 2],
    current: null,
    next: null,
  });
});
