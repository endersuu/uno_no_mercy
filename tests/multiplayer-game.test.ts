import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  act,
  deck,
  eliminatePlayer,
  newGame,
  nextActivePlayer,
  playable,
  type Game,
} from "../src/server/game.js";
import type { Card, Color, Kind } from "../src/shared/types.js";

function card(
  kind: Kind = "number",
  color: Color | null = "red",
  value = 3,
): Card {
  return {
    id: randomUUID(),
    kind,
    color,
    ...(kind === "number" ? { value } : {}),
  };
}
function fixture(count = 4): Game {
  const g = newGame(0, undefined, count);
  g.hands = Array.from({ length: count }, () => [
    card(),
    card("number", "blue", 9),
  ]);
  g.discard = [card("number", "red", 5)];
  g.color = "red";
  return g;
}
function play(g: Game, p: number, played: Card, target?: number): void {
  act(g, p, { type: "play", cardId: played.id, color: "blue", target });
}
function assertConserved(g: Game): void {
  const cards = [...g.hands.flat(), ...g.deck, ...g.discard];
  assert.equal(cards.length, 168);
  assert.equal(new Set(cards.map((c) => c.id)).size, 168);
}

for (const count of [2, 3, 4, 5, 6, 7, 8]) {
  test(`${count} players receive seven cards with a valid starting seat`, () => {
    let initialDeck: Card[] = [];
    const g = newGame(
      count - 1,
      (cards) => {
        initialDeck = cards;
      },
      count,
    );
    assert.equal(initialDeck.length, 168);
    assert.equal(g.turn, count - 1);
    assert.deepEqual(
      g.hands.map((h) => h.length),
      Array(count).fill(7),
    );
    assert.deepEqual(g.eliminated, Array(count).fill(false));
    assert.equal(g.direction, 1);
    assertConserved(g);
  });
}
test("unsupported counts and starting seats are rejected", () => {
  for (const count of [0, 1, 9, 2.5, NaN, Infinity])
    assert.throws(() => newGame(0, undefined, count));
  for (const turn of [-1, 4, 0.5, NaN])
    assert.throws(() => newGame(turn, undefined, 4));
});

test("turns wrap around in either direction and skip eliminated seats", () => {
  const g = fixture(6);
  eliminatePlayer(g, 1, "离开");
  eliminatePlayer(g, 4, "离开");
  assert.equal(nextActivePlayer(g, 0), 2);
  assert.equal(nextActivePlayer(g, 3, 2), 0);
  g.direction = -1;
  assert.equal(nextActivePlayer(g, 0), 5);
  assert.equal(nextActivePlayer(g, 2), 0);
  play(g, 0, g.hands[0][0]);
  assert.equal(g.turn, 5);
});

test("skip, reverse and skip-all have distinct multiplayer effects", () => {
  for (const [kind, next, direction, skipped] of [
    ["skip", 2, 1, [1]],
    ["reverse", 3, -1, undefined],
    ["skipAll", 0, 1, [1, 2, 3]],
  ] as const) {
    const g = fixture();
    g.hands[0][0] = card(kind);
    play(g, 0, g.hands[0][0]);
    assert.equal(g.turn, next);
    assert.equal(g.direction, direction);
    assert.deepEqual(g.event?.skipped, skipped);
  }
  const g = fixture();
  eliminatePlayer(g, 1, "离开");
  g.hands[0][0] = card("skip");
  play(g, 0, g.hands[0][0]);
  assert.equal(g.turn, 3);
  assert.deepEqual(g.event?.skipped, [2]);
});

test("reverse and reverse +4 use the existing two-player rules after eliminations", () => {
  for (const kind of ["reverse", "wild4"] as const) {
    const g = fixture();
    eliminatePlayer(g, 1, "离开");
    eliminatePlayer(g, 3, "离开");
    g.hands[0][0] = card(kind, kind === "wild4" ? null : "red");
    play(g, 0, g.hands[0][0]);
    assert.equal(g.turn, kind === "reverse" ? 0 : 2);
    assert.equal(g.penalty, kind === "reverse" ? 0 : 4);
    assert.equal(g.winner, null);
  }
});

test("reverse +4 reverses the pending stack and challenges the actual last offender", () => {
  const g = fixture();
  g.hands[0] = [card("draw2"), card("number", "blue", 9)];
  g.hands[1] = [card("wild4", null), card("draw2", "red")];
  play(g, 0, g.hands[0][0]);
  play(g, 1, g.hands[1][0]);
  assert.equal(g.direction, -1);
  assert.equal(g.turn, 0);
  assert.equal(g.penalty, 6);
  assert.deepEqual(g.challenge, { offender: 1, illegal: true });
  act(g, 0, { type: "challenge" });
  assert.equal(g.turn, 0);
  assert.equal(g.penalty, 0);
  assert.equal(g.hands[1].length, 7);
  assert.equal(g.event?.target, 1);
  assert.deepEqual(g.event?.drawn, [0, 6, 0, 0]);
});

for (const direction of [1, -1] as const) {
  test(`zero passes hands simultaneously in direction ${direction}, excluding eliminated players`, () => {
    const g = fixture(5);
    g.direction = direction;
    eliminatePlayer(g, 2, "离开");
    g.hands[0][0] = card("number", "red", 0);
    const before = g.hands.map((h) => [...h]);
    const played = g.hands[0][0];
    before[0].shift();
    play(g, 0, played);
    for (const from of [0, 1, 3, 4])
      assert.deepEqual(g.hands[nextActivePlayer(g, from)], before[from]);
    assert.deepEqual(g.hands[2], before[2]);
    assert.deepEqual(
      g.event?.swaps,
      [0, 1, 3, 4].map((from) => ({ from, to: nextActivePlayer(g, from) })),
    );
    assert.deepEqual(g.event?.drawn, [0, 0, 0, 0, 0]);
    assert.equal(g.turn, direction === 1 ? 1 : 4);
  });
}

test("seven only swaps the selected player and validates its target before any mutation", () => {
  const g = fixture();
  g.hands[0][0] = card("number", "red", 7);
  eliminatePlayer(g, 3, "离开");
  g.vulnerable[1] = true;
  const before = structuredClone(g);
  for (const target of [undefined, 0, 3, -1, 10, 1.5, NaN]) {
    assert.throws(() => play(g, 0, g.hands[0][0], target));
    assert.deepEqual(g, before);
  }
  play(g, 0, g.hands[0][0], 2);
  assert.deepEqual(g.hands[0], before.hands[2]);
  assert.deepEqual(g.hands[2], before.hands[0].slice(1));
  assert.deepEqual(g.hands[1], before.hands[1]);
  assert.equal(g.event?.target, 2);
  assert.deepEqual(g.event?.swaps, [
    { from: 0, to: 2 },
    { from: 2, to: 0 },
  ]);
  assert.equal(g.vulnerable[1], false);
  assert.equal(g.vulnerable[2], true);
});

test("seven infers the only other surviving player", () => {
  const g = fixture(3);
  eliminatePlayer(g, 1, "离开");
  g.hands[0][0] = card("number", "red", 7);
  const other = [...g.hands[2]];
  play(g, 0, g.hands[0][0]);
  assert.deepEqual(g.hands[0], other);
  assert.equal(g.event?.target, 2);
});

test("last-card victory does not require a seven target or execute any action effect", () => {
  for (const played of [
    card("number", "red", 7),
    card("number", "red", 0),
    card("wild4", null),
    card("reverse"),
    card("skipAll"),
  ]) {
    const g = fixture();
    g.hands[0] = [played];
    const others = structuredClone(g.hands.slice(1));
    play(g, 0, played);
    assert.equal(g.winner, 0);
    assert.equal(g.direction, 1);
    assert.deepEqual(g.hands.slice(1), others);
    assert.equal(g.event?.swapped, false);
    assert.equal(g.event?.skipped, undefined);
    assert.equal(g.penalty, 0);
  }
});

test("mercy eliminates only its recipient and stops drawing at 25", () => {
  const g = fixture();
  g.hands[0] = Array.from({ length: 23 }, () => card());
  g.penalty = 10;
  g.lastPenalty = 10;
  act(g, 0, { type: "draw" });
  assert.equal(g.hands[0].length, 25);
  assert.deepEqual(g.eliminated, [true, false, false, false]);
  assert.equal(g.winner, null);
  assert.equal(g.turn, 1);
  assert.equal(g.penalty, 0);
  assert.equal(g.lastPenalty, 0);
  assert.deepEqual(g.event?.drawn, [2, 0, 0, 0]);
  assert.deepEqual(g.event?.eliminated, [0]);
  const before = structuredClone(g);
  for (const action of [
    { type: "uno" },
    { type: "draw" },
    { type: "catch", target: 1 },
  ] as const) {
    assert.throws(() => act(g, 0, action), /淘汰/);
    assert.deepEqual(g, before);
  }
  eliminatePlayer(g, 2, "离开");
  eliminatePlayer(g, 3, "离开");
  assert.equal(g.winner, 1);
});

test("normal draws and roulette stop at mercy and advance to the next survivor", () => {
  for (const roulette of [false, true]) {
    const g = fixture(4);
    eliminatePlayer(g, 1, "离开");
    g.hands[0] = Array.from({ length: 24 }, () => card("number", "blue", 1));
    g.deck = [card("number", "green", 3), card("number", "yellow", 8)];
    g.roulette = roulette;
    act(g, 0, roulette ? { type: "roulette", color: "red" } : { type: "draw" });
    assert.equal(g.eliminated[0], true);
    assert.equal(g.hands[0].length, 25);
    assert.equal(g.deck.length, 1);
    assert.equal(g.turn, 2);
    assert.equal(g.winner, null);
    assert.equal(g.roulette, false);
    assert.deepEqual(g.event?.drawn, [1, 0, 0, 0]);
  }
});

test("successful challenge can eliminate a third player while the challenger keeps their turn", () => {
  const g = fixture();
  g.turn = 1;
  g.hands[1] = [
    card("wild4", null),
    ...Array.from({ length: 24 }, () => card()),
  ];
  play(g, 1, g.hands[1][0]);
  assert.equal(g.turn, 0);
  act(g, 0, { type: "challenge" });
  assert.deepEqual(g.eliminated, [false, true, false, false]);
  assert.equal(g.turn, 0);
  assert.equal(g.winner, null);
  assert.equal(g.penalty, 0);
  assert.equal(g.challenge, null);
  assert.equal(g.event?.target, 1);
  assert.deepEqual(g.event?.drawn, [0, 1, 0, 0]);
  play(g, 0, g.hands[0][1]);
  assert.equal(g.turn, 3);
});

test("a failed challenge eliminates its challenger and continues in the current direction", () => {
  const g = fixture();
  g.hands[0] = [card("wild4", null), card("number", "blue", 1)];
  g.hands[3] = Array.from({ length: 24 }, () => card());
  play(g, 0, g.hands[0][0]);
  assert.equal(g.turn, 3);
  act(g, 3, { type: "challenge" });
  assert.equal(g.eliminated[3], true);
  assert.equal(g.turn, 2);
  assert.equal(g.winner, null);
  assert.equal(g.penalty, 0);
  assert.deepEqual(g.event?.drawn, [0, 0, 0, 1]);
  assert.equal(g.event?.target, 0);
});

test("departure preserves cards and clears the current eliminated player's pending effects", () => {
  const g = newGame(2, undefined, 5);
  g.penalty = 12;
  g.lastPenalty = 4;
  g.challenge = { offender: 1, illegal: true };
  g.roulette = true;
  const cards = [...g.hands[2]];
  eliminatePlayer(g, 2, "离开房间");
  assert.deepEqual(g.hands[2], cards);
  assert.equal(g.turn, 3);
  assert.equal(g.penalty, 0);
  assert.equal(g.lastPenalty, 0);
  assert.equal(g.challenge, null);
  assert.equal(g.roulette, false);
  assertConserved(g);
});

test("UNO catches use explicit targets when several players are vulnerable", () => {
  const g = fixture();
  g.hands[0] = [card("number", "blue", 9)];
  g.hands[2] = [card("number", "green", 8)];
  g.vulnerable = [true, false, true, false];
  const before = structuredClone(g);
  for (const target of [undefined, 1, 3, -1, 0.5]) {
    assert.throws(() => act(g, 1, { type: "catch", target }));
    assert.deepEqual(g, before);
  }
  act(g, 1, { type: "catch", target: 2 });
  assert.equal(g.hands[2].length, 3);
  assert.equal(g.event?.target, 2);
  assert.equal(g.vulnerable[0], true);
  act(g, 3, { type: "catch" });
  assert.equal(g.event?.target, 0);
  assert.equal(g.hands[0].length, 3);
});

test("only accepted turn actions close every previous UNO window", () => {
  const g = fixture();
  g.turn = 1;
  g.vulnerable = [true, false, true, false];
  const before = structuredClone(g);
  assert.throws(() => play(g, 1, g.hands[1][1]));
  assert.deepEqual(g, before);
  play(g, 1, g.hands[1][0]);
  assert.deepEqual(g.vulnerable, [false, true, false, false]);
  assert.throws(() => act(g, 3, { type: "catch", target: 0 }));
  act(g, 3, { type: "catch", target: 1 });
});

test("eight-player draws recycle eliminated hands when the remaining players exhaust the pile", () => {
  const g = newGame(0, undefined, 8);
  const cards = deck();
  const top = cards.find(
    (c) => c.kind === "number" && c.color === "red" && c.value === 9,
  )!;
  const held = cards
    .filter((c) => c.kind === "number" && c.color !== "red" && c.value !== 9)
    .slice(0, 17);
  const retired = cards.filter((c) => c !== top && !held.includes(c));
  assert.equal(retired.length, 150);
  g.hands = [
    held.slice(0, 8),
    held.slice(8),
    ...Array.from({ length: 6 }, (_, i) => retired.slice(i * 25, (i + 1) * 25)),
  ];
  g.eliminated = [false, false, true, true, true, true, true, true];
  g.deck = [];
  g.discard = [top];
  g.color = "red";
  assert.ok(g.hands[0].every((card) => !playable(g, card)));
  assert.ok(g.hands[1].every((card) => !playable(g, card)));
  act(g, 0, { type: "draw" });
  assert.ok(
    g.hands[0].length > 8,
    "the draw must make progress instead of passing forever",
  );
  assert.ok(g.deck.length > 0);
  assert.ok(g.hands.slice(2).every((hand) => hand.length === 0));
  assert.equal(g.discard.at(-1)!.id, top.id);
  assertConserved(g);
  for (const card of g.hands.flat())
    assert.equal(JSON.stringify(g.event).includes(card.id), false);
});

for (const count of [2, 3, 4, 5, 6, 7, 8]) {
  test(`24 simulated ${count}-player rounds preserve all cards and finish with a surviving winner`, () => {
    for (let round = 0; round < 24; round++) {
      const g = newGame(round % count, undefined, count);
      let steps = 0;
      while (g.winner === null && steps++ < 5000) {
        const p = g.turn;
        assert.equal(g.eliminated[p], false);
        if (g.roulette) act(g, p, { type: "roulette", color: "red" });
        else if (g.challenge && steps % 3 === 0)
          act(g, p, { type: "challenge" });
        else {
          const played = g.hands[p].find((c) => playable(g, c));
          if (played)
            act(g, p, {
              type: "play",
              cardId: played.id,
              color: "blue",
              target: nextActivePlayer(g, p),
            });
          else act(g, p, { type: "draw" });
        }
        assertConserved(g);
        assert.ok(
          g.hands.every((h, p) =>
            g.eliminated[p] ? h.length === 0 || h.length === 25 : h.length < 25,
          ),
        );
        const event = JSON.stringify(g.event);
        const revealed = new Set(
          g.event?.rouletteCards?.map((card) => card.id),
        );
        if (revealed.size) assert.equal(g.event!.action, "roulette");
        for (const held of g.hands.flat())
          assert.equal(event.includes(held.id), revealed.has(held.id));
      }
      assert.notEqual(g.winner, null, `round ${round} did not terminate`);
      assert.equal(g.eliminated[g.winner!], false);
    }
  });
}
