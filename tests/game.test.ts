import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  act,
  deck,
  newGame,
  playable,
  stackable,
  type Game,
} from "../src/server/game.js";
import type { Card, Color, Kind } from "../src/shared/types.js";
const c = (
  kind: Kind = "number",
  color: Color | null = "red",
  value = 3,
): Card => ({
  id: randomUUID(),
  kind,
  color,
  ...(kind === "number" ? { value } : {}),
});
function fixture(): Game {
  const g = newGame();
  g.hands = [
    [c(), c("number", "blue", 9)],
    [c("number", "green", 2), c("number", "yellow", 8)],
  ];
  g.discard = [c("number", "red", 5)];
  g.color = "red";
  return g;
}
function play(g: Game, p: number, card: Card) {
  act(g, p, {
    type: "play",
    cardId: card.id,
    ...(!card.color && card.kind !== "roulette"
      ? { color: "blue" as Color }
      : {}),
  });
}
test("168 unique cards with exact colored and wild composition", () => {
  const d = deck();
  assert.equal(d.length, 168);
  for (const color of ["red", "yellow", "green", "blue"])
    for (let v = 0; v < 10; v++)
      assert.equal(
        d.filter(
          (c) => c.color === color && c.kind === "number" && c.value === v,
        ).length,
        2,
      );
  assert.equal(new Set(d.map((c) => c.id)).size, 168);
  for (const color of ["red", "yellow", "green", "blue"])
    assert.equal(d.filter((c) => c.color === color).length, 36);
  for (const [kind, n] of [
    ["wild4", 8],
    ["wild6", 4],
    ["wild10", 4],
    ["roulette", 8],
  ] as const)
    assert.equal(d.filter((c) => c.kind === kind).length, n);
});
test("deal seven each, numerical starter, card conservation", () => {
  for (let i = 0; i < 20; i++) {
    const g = newGame();
    assert.deepEqual(
      g.hands.map((h) => h.length),
      [7, 7],
    );
    assert.equal(g.discard.at(-1)?.kind, "number");
    assert.equal(g.deck.length + g.discard.length + 14, 168);
    assert.equal(g.activity.length, 1);
    assert.equal(g.activity[0].event, null);
    assert.equal(g.activity[0].color, g.color);
  }
});
test("illegal moves are rejected without changing state", () => {
  const g = fixture(),
    before = JSON.stringify(g);
  assert.throws(() => play(g, 1, g.hands[1][0]));
  assert.throws(() => play(g, 0, g.hands[0][1]));
  assert.throws(() => act(g, 0, { type: "draw" }));
  assert.equal(JSON.stringify(g), before);
});
test("matching numbers across colors", () => {
  const g = fixture();
  g.hands[0][0] = c("number", "blue", 5);
  play(g, 0, g.hands[0][0]);
  assert.equal(g.turn, 1);
  assert.equal(g.color, "blue");
});
for (const kind of ["skip", "reverse", "skipAll"] as const)
  test(`${kind} grants another turn in 1v1`, () => {
    const g = fixture();
    g.hands[0][0] = c(kind);
    play(g, 0, g.hands[0][0]);
    assert.equal(g.turn, 0);
    assert.equal(g.activity.at(-1)!.event!.card!.kind, kind);
    assert.equal(g.activity.at(-1)!.turn, 0);
  });
test("blue skip can be followed by red skip in 1v1 and changes the active color", () => {
  const g = fixture();
  const blueSkip = c("skip", "blue"),
    redSkip = c("skip", "red"),
    redNumber = c("number", "red", 9),
    blueNumber = c("number", "blue", 9);
  g.discard = [c("number", "blue", 5)];
  g.color = "blue";
  g.hands[0] = [blueSkip, redSkip, redNumber, blueNumber];

  play(g, 0, blueSkip);
  assert.equal(g.turn, 0);
  assert.equal(g.color, "blue");
  assert.equal(playable(g, redSkip), true);
  play(g, 0, redSkip);
  assert.equal(g.turn, 0);
  assert.equal(g.color, "red");
  assert.equal(g.discard.at(-1)?.id, redSkip.id);
  assert.equal(playable(g, redNumber), true);
  assert.equal(playable(g, blueNumber), false);
  play(g, 0, redNumber);
  assert.equal(g.turn, 1);
});
for (const n of [0, 7])
  test(`${n} swaps both hands`, () => {
    const g = fixture();
    g.hands[0][0] = c("number", "red", n);
    const ids = g.hands[1].map((c) => c.id);
    play(g, 0, g.hands[0][0]);
    assert.deepEqual(
      g.hands[0].map((c) => c.id),
      ids,
    );
    assert.equal(g.hands[1].length, 1);
    assert.equal(g.vulnerable[1], true);
    assert.equal(g.activity.at(-1)!.event!.swapped, true);
  });
test("discard all keeps action on top and does not execute discarded effects", () => {
  const g = fixture();
  g.hands[0] = [
    c("discardAll"),
    c("draw4"),
    c("number", "red", 7),
    c("number", "blue", 9),
  ];
  play(g, 0, g.hands[0][0]);
  assert.equal(g.hands[0].length, 1);
  assert.equal(g.discard.at(-1)?.kind, "discardAll");
  assert.equal(g.penalty, 0);
});
test("stacking ignores color, requires equal or greater value, and skips on acceptance", () => {
  const g = fixture();
  g.hands[0] = [c("draw2"), c("number", "blue", 9)];
  g.hands[1] = [c("draw4", "green"), c("number", "yellow", 8)];
  play(g, 0, g.hands[0][0]);
  play(g, 1, g.hands[1][0]);
  assert.equal(g.penalty, 6);
  assert.equal(g.lastPenalty, 4);
  assert.equal(playable(g, c("draw2")), false);
  act(g, 0, { type: "draw" });
  assert.equal(g.hands[0].length, 7);
  assert.equal(g.turn, 1);
  assert.equal(g.penalty, 0);
});
test("stackable requires an active penalty and accepts equal or greater draws of any color", () => {
  const g = fixture();
  const equal = c("draw4", "blue");
  assert.equal(stackable(g, equal), false);
  g.penalty = 6;
  g.lastPenalty = 4;
  assert.equal(stackable(g, equal), true);
  assert.equal(stackable(g, c("draw4", "red")), true);
  assert.equal(stackable(g, c("wild4", null)), true);
  assert.equal(stackable(g, c("wild6", null)), true);
  assert.equal(stackable(g, c("wild10", null)), true);
  assert.equal(stackable(g, c("draw2", "red")), false);
  assert.equal(stackable(g, c("number", "red", 1)), false);
  g.roulette = true;
  assert.equal(stackable(g, equal), false);
  g.roulette = false;
  g.winner = 0;
  assert.equal(stackable(g, equal), false);
});
for (const kind of ["draw4", "wild4"] as const)
  test(`${kind}: successful challenge penalizes offender and preserves turn`, () => {
    const g = fixture();
    g.hands[0] = [
      c(kind, kind === "wild4" ? null : "red"),
      c("number", "red", 1),
    ];
    play(g, 0, g.hands[0][0]);
    act(g, 1, { type: "challenge" });
    assert.equal(g.hands[0].length, 5);
    assert.equal(g.hands[1].length, 2);
    assert.equal(g.turn, 1);
    assert.equal(g.penalty, 0);
  });
test("failed +4 challenge draws 6 and skips", () => {
  const g = fixture();
  g.hands[0] = [c("wild4", null), c("number", "blue", 1)];
  play(g, 0, g.hands[0][0]);
  act(g, 1, { type: "challenge" });
  assert.equal(g.hands[1].length, 8);
  assert.equal(g.turn, 0);
});
test("successful challenge on stacked +4 transfers and clears the whole debt", () => {
  const g = fixture();
  g.hands[0] = [c("draw2"), c("number", "blue", 1)];
  g.hands[1] = [c("draw4"), c("draw2", "red")];
  play(g, 0, g.hands[0][0]);
  play(g, 1, g.hands[1][0]);
  const counts = g.hands.map((hand) => hand.length);
  act(g, 0, { type: "challenge" });
  assert.deepEqual(
    g.hands.map((hand) => hand.length),
    [counts[0], counts[1] + 6],
  );
  assert.deepEqual(g.event?.drawn, [0, 6]);
  assert.equal(g.event?.challengeWon, true);
  assert.equal(g.challenge, null);
  assert.equal(g.penalty, 0);
  assert.equal(g.lastPenalty, 0);
  assert.equal(g.turn, 0);
});
test("failed stacked challenge draws total plus two", () => {
  const g = fixture();
  g.hands[0] = [c("draw2"), c("number", "blue", 1)];
  g.hands[1] = [c("draw4", "green"), c("number", "yellow", 1)];
  play(g, 0, g.hands[0][0]);
  play(g, 1, g.hands[1][0]);
  act(g, 0, { type: "challenge" });
  assert.equal(g.hands[0].length, 9);
  assert.deepEqual(g.event?.drawn, [8, 0]);
  assert.equal(g.event?.challengeWon, false);
  assert.equal(g.penalty, 0);
  assert.equal(g.lastPenalty, 0);
  assert.equal(g.challenge, null);
  assert.equal(g.turn, 1);
});

for (const scenario of [
  {
    name: "red 2: playing one of two red +4 cards is challengeable as illegal",
    hand: () => [c("draw4", "red"), c("draw4", "red")],
    playIndex: 0,
    illegal: true,
  },
  {
    name: "red 2: playing wild +4 while holding red +4 is challengeable as illegal",
    hand: () => [c("draw4", "red"), c("wild4", null)],
    playIndex: 1,
    illegal: true,
  },
  {
    name: "red 2: playing red +4 while holding only wild +4 is legal",
    hand: () => [c("draw4", "red"), c("wild4", null)],
    playIndex: 0,
    illegal: false,
  },
]) {
  test(scenario.name, () => {
    const g = fixture();
    g.discard = [c("number", "red", 2)];
    g.hands[0] = scenario.hand();

    play(g, 0, g.hands[0][scenario.playIndex]);

    assert.deepEqual(g.challenge, { offender: 0, illegal: scenario.illegal });
    assert.equal(g.hands[0].length, 1);
    assert.equal(g.penalty, 4);
    act(g, 1, { type: "challenge" });
    assert.equal(g.event?.challengeWon, scenario.illegal);
    assert.deepEqual(g.event?.drawn, scenario.illegal ? [4, 0] : [0, 6]);
    assert.equal(g.turn, scenario.illegal ? 1 : 0);
    assert.equal(g.penalty, 0);
    assert.equal(g.lastPenalty, 0);
    assert.equal(g.challenge, null);
  });
}

for (const pending of [true, false]) {
  test(`red +2 ${pending ? "pending" : "settled"}: wild +4 with a red number 4 is ${pending ? "legal" : "illegal"}`, () => {
    const g = fixture();
    const redFour = c("number", "red", 4);
    const wildFour = c("wild4", null);
    const drawTwo = c("draw2", "red");
    g.hands[0] = [redFour, wildFour];
    // A pending +2 comes from the opponent; a settled +2 was accepted by them.
    const opener = pending ? 1 : 0;
    g.turn = opener;
    g.hands[opener].unshift(drawTwo);
    play(g, opener, drawTwo);
    if (!pending) act(g, 1, { type: "draw" });

    assert.equal(g.turn, 0);
    assert.equal(g.discard.at(-1)?.id, drawTwo.id);
    assert.equal(g.color, "red");
    assert.equal(g.penalty, pending ? 2 : 0);
    assert.equal(g.lastPenalty, pending ? 2 : 0);
    assert.deepEqual(g.hands[0], [redFour, wildFour]);

    play(g, 0, wildFour);

    assert.deepEqual(g.challenge, { offender: 0, illegal: !pending });
    assert.equal(g.penalty, pending ? 6 : 4);
    act(g, 1, { type: "challenge" });
    assert.equal(g.event?.challengeWon, !pending);
    assert.deepEqual(g.event?.drawn, pending ? [0, 8] : [4, 0]);
    assert.equal(g.turn, pending ? 0 : 1);
    assert.equal(g.penalty, 0);
    assert.equal(g.lastPenalty, 0);
    assert.equal(g.challenge, null);
  });
}

for (const kind of ["draw4", "wild4"] as const) {
  for (const scenario of [
    {
      name: "does not count the played card itself",
      penalty: 0,
      alternative: () => c("number", "blue", 1),
      illegal: false,
    },
    {
      name: "counts a same-color +2 when responding to +2",
      penalty: 2,
      alternative: () => c("draw2", "red"),
      illegal: true,
    },
    {
      name: "ignores a same-color number when responding to +4",
      penalty: 4,
      alternative: () => c("number", "red", 1),
      illegal: false,
    },
    {
      name: "ignores a same-color +2 when responding to +4",
      penalty: 4,
      alternative: () => c("draw2", "red"),
      illegal: false,
    },
    {
      name: "counts a playable +4 of the original color",
      penalty: 4,
      alternative: () => c("draw4", "red"),
      illegal: true,
    },
    {
      name: "ignores a playable +4 of the new color",
      penalty: 4,
      alternative: () => c("draw4", "blue"),
      illegal: false,
    },
    {
      name: "ignores a playable wild card",
      penalty: 4,
      alternative: () => c("wild6", null),
      illegal: false,
    },
  ]) {
    test(`${kind}: challenge ${scenario.name}`, () => {
      const g = fixture();
      const card = c(
        kind,
        kind === "wild4" ? null : scenario.penalty ? "blue" : "red",
      );
      g.hands[0] = [card, scenario.alternative()];
      if (scenario.penalty) {
        const first = c(scenario.penalty === 2 ? "draw2" : "draw4", "red");
        g.hands[1] = [first, c("number", "yellow", 8)];
        g.turn = 1;
        play(g, 1, first);
      }
      play(g, 0, card);
      assert.deepEqual(g.challenge, { offender: 0, illegal: scenario.illegal });
      const counts = g.hands.map((hand) => hand.length);
      const penalty = scenario.penalty + 4;
      act(g, 1, { type: "challenge" });
      assert.deepEqual(
        g.hands.map((hand) => hand.length),
        scenario.illegal
          ? [counts[0] + penalty, counts[1]]
          : [counts[0], counts[1] + penalty + 2],
      );
      assert.equal(g.event?.challengeWon, scenario.illegal);
      assert.equal(g.turn, scenario.illegal ? 1 : 0);
      assert.equal(g.penalty, 0);
      assert.equal(g.lastPenalty, 0);
      assert.equal(g.challenge, null);
    });
  }
}

function stackedTwelve(kind: "draw4" | "wild4", illegal = true): Game {
  const g = fixture();
  const first = c("draw4", "red"),
    second = c("draw4", "green"),
    last = c(kind, kind === "wild4" ? null : "blue");
  g.turn = 1;
  g.hands = [
    [second, c("number", "blue", 9), c("number", "yellow", 8)],
    [first, last, c("draw4", illegal ? "green" : "yellow")],
  ];
  play(g, 1, first);
  play(g, 0, second);
  play(g, 1, last);
  assert.equal(g.penalty, 12);
  assert.equal(g.lastPenalty, 4);
  assert.equal(g.turn, 0);
  assert.equal(g.challenge?.illegal, illegal);
  return g;
}

for (const kind of ["draw4", "wild4"] as const) {
  test(`${kind}: challenging a 12-card stack successfully draws 0 for A and 12 for B`, () => {
    const g = stackedTwelve(kind);
    const before = g.hands.map((hand) => [...hand]);
    const color = g.color;
    act(g, 0, { type: "challenge" });
    assert.deepEqual(g.hands[0], before[0]);
    assert.equal(g.hands[1].length, before[1].length + 12);
    assert.deepEqual(g.event?.drawn, [0, 12]);
    assert.equal(g.event?.challengeWon, true);
    assert.equal(g.penalty, 0);
    assert.equal(g.lastPenalty, 0);
    assert.equal(g.challenge, null);
    assert.equal(g.turn, 0);
    assert.equal(g.color, color);
    assert.match(g.log.at(-1)!, /全部累计罚抽 12 张/);
    assert.throws(() => act(g, 0, { type: "challenge" }), /当前不能质疑/);
    // A can immediately play an ordinary matching card; no old +8 remains.
    assert.equal(playable(g, g.hands[0][0]), true);
    play(g, 0, g.hands[0][0]);
    assert.equal(g.turn, 1);
    assert.equal(g.penalty, 0);
  });
  test(`${kind}: losing a challenge to a 12-card stack draws 14 for A and 0 for B`, () => {
    const g = stackedTwelve(kind, false);
    const before = g.hands.map((hand) => [...hand]);
    act(g, 0, { type: "challenge" });
    assert.equal(g.hands[0].length, before[0].length + 14);
    assert.deepEqual(g.hands[1], before[1]);
    assert.deepEqual(g.event?.drawn, [14, 0]);
    assert.equal(g.event?.challengeWon, false);
    assert.equal(g.penalty, 0);
    assert.equal(g.lastPenalty, 0);
    assert.equal(g.challenge, null);
    assert.equal(g.turn, 1);
  });
  test(`${kind}: accepting a 12-card stack draws 12 for A without a challenge surcharge`, () => {
    const g = stackedTwelve(kind);
    const before = g.hands.map((hand) => [...hand]);
    act(g, 0, { type: "draw" });
    assert.equal(g.hands[0].length, before[0].length + 12);
    assert.deepEqual(g.hands[1], before[1]);
    assert.deepEqual(g.event?.drawn, [12, 0]);
    assert.equal(g.penalty, 0);
    assert.equal(g.lastPenalty, 0);
    assert.equal(g.challenge, null);
    assert.equal(g.turn, 1);
  });
}
test("a successful whole-stack challenge still observes mercy and clears all debt", () => {
  const g = stackedTwelve("draw4");
  while (g.hands[1].length < 14) g.hands[1].push(c("number", "green", 2));
  const challenger = [...g.hands[0]];
  act(g, 0, { type: "challenge" });
  assert.equal(g.winner, 0);
  assert.equal(g.hands[1].length, 25);
  assert.deepEqual(g.hands[0], challenger);
  assert.deepEqual(g.event?.drawn, [0, 11]);
  assert.equal(g.penalty, 0);
  assert.equal(g.lastPenalty, 0);
  assert.equal(g.challenge, null);
});
test("wilds require valid selected colors before mutation", () => {
  const g = fixture();
  g.hands[0][0] = c("wild6", null);
  const before = JSON.stringify(g);
  assert.throws(() => act(g, 0, { type: "play", cardId: g.hands[0][0].id }));
  assert.equal(JSON.stringify(g), before);
});
test("normal draw stops on playable card; mercy at 25 overrides playability", () => {
  const g = fixture();
  g.hands[0] = [c("number", "blue", 1)];
  g.deck = [c("number", "red", 2), c("number", "green", 3)];
  act(g, 0, { type: "draw" });
  assert.equal(g.hands[0].length, 3);
  assert.equal(g.turn, 0);
  g.hands[0] = Array.from({ length: 24 }, () => c("number", "blue", 1));
  g.deck = [c("number", "red", 2)];
  act(g, 0, { type: "draw" });
  assert.equal(g.winner, 1);
});
test("roulette ignores wilds, takes matching color, skips turn", () => {
  const g = fixture();
  g.hands[0][0] = c("roulette", null);
  g.deck = [c("number", "blue", 1), c("wild6", null), c("number", "green", 2)];
  play(g, 0, g.hands[0][0]);
  act(g, 1, { type: "roulette", color: "blue" });
  assert.equal(g.hands[1].length, 5);
  assert.equal(g.color, "blue");
  assert.equal(g.turn, 0);
  assert.equal(g.roulette, false);
  assert.ok(
    g.log.some(
      (line) => line.includes("轮盘公开翻牌") && line.includes("蓝色 1"),
    ),
  );
  const entry = g.activity.at(-1)!;
  assert.equal(entry.event!.action, "roulette");
  assert.equal(entry.color, "blue");
  assert.deepEqual(entry.event!.drawn, [0, 3]);
  assert.equal(entry.event!.card, undefined);
  assert.ok(
    entry.messages!.some(
      (line) => line.includes("轮盘公开翻牌") && line.includes("蓝色 1"),
    ),
  );
});
test("last card wins before swap or penalty effect", () => {
  for (const card of [c("number", "red", 7), c("wild10", null), c("draw4")]) {
    const g = fixture();
    g.hands[0] = [card];
    play(g, 0, card);
    assert.equal(g.winner, 0);
    assert.equal(g.penalty, 0);
    assert.equal(g.activity.at(-1)!.winner, 0);
    assert.equal(g.activity.at(-1)!.penalty, 0);
  }
});
test("UNO catch, declaration, and next action window", () => {
  const g = fixture();
  play(g, 0, g.hands[0][0]);
  assert.equal(g.vulnerable[0], true);
  act(g, 1, { type: "catch" });
  assert.equal(g.hands[0].length, 3);
  assert.throws(() => act(g, 1, { type: "catch" }));
  const h = fixture();
  act(h, 0, { type: "play", cardId: h.hands[0][0].id, uno: true });
  assert.equal(h.vulnerable[0], true);
  assert.equal(h.event!.declaredUno, false);
  const j = fixture();
  play(j, 0, j.hands[0][0]);
  act(j, 0, { type: "uno" });
  assert.equal(j.vulnerable[0], false);
});
test("reshuffle preserves top card and current color", () => {
  const g = fixture();
  g.hands[0] = [c("number", "blue", 1)];
  g.deck = [];
  const top = g.discard.at(-1)!;
  g.discard.unshift(c("number", "red", 2));
  act(g, 0, { type: "draw" });
  assert.equal(g.discard.at(-1)?.id, top.id);
  assert.equal(g.color, "red");
});
test("120 complete simulated rounds maintain conservation and terminate", () => {
  for (let i = 0; i < 120; i++) {
    const g = newGame(i % 2);
    let steps = 0;
    while (g.winner === null && steps++ < 3000) {
      const p = g.turn;
      if (g.roulette) act(g, p, { type: "roulette", color: "red" });
      else if (g.challenge && steps % 3 === 0) act(g, p, { type: "challenge" });
      else {
        const card = g.hands[p].find((c) => playable(g, c));
        if (card)
          act(g, p, {
            type: "play",
            cardId: card.id,
            color: "blue",
          });
        else act(g, p, { type: "draw" });
      }
      const all = [...g.deck, ...g.discard, ...g.hands.flat()];
      assert.equal(all.length, 168);
      assert.equal(new Set(all.map((c) => c.id)).size, 168);
      assert.ok(g.hands.every((h) => h.length <= 25));
    }
    assert.notEqual(g.winner, null);
  }
});
test("animation events carry public actions, accurate draw counts, and no private faces", () => {
  const g = fixture();
  g.hands[0] = [c("draw2"), c("number", "blue", 9)];
  const played = g.hands[0][0];
  play(g, 0, played);
  assert.equal(g.event?.id, 1);
  assert.equal(g.event?.card?.id, played.id);
  assert.equal(g.event?.discarded, 1);
  act(g, 1, { type: "draw" });
  assert.equal(g.event?.id, 2);
  assert.deepEqual(g.event?.drawn, [0, 2]);
  assert.equal(g.event?.card, undefined);
  const payload = JSON.stringify(g.event);
  for (const hand of g.hands)
    for (const card of hand) assert.equal(payload.includes(card.id), false);
  const snapshot = JSON.stringify(g.event);
  assert.throws(() => act(g, 1, { type: "draw" }));
  assert.equal(JSON.stringify(g.event), snapshot);
});
test("swap and final-card events describe the resolved effect", () => {
  const g = fixture();
  g.hands[0][0] = c("number", "red", 7);
  play(g, 0, g.hands[0][0]);
  assert.equal(g.event?.swapped, true);
  assert.deepEqual(g.event?.drawn, [0, 0]);
  const h = fixture();
  h.hands[0] = [c("number", "red", 7)];
  play(h, 0, h.hands[0][0]);
  assert.equal(h.event?.swapped, false);
  assert.equal(h.winner, 0);
});

test("public activity preserves the played faces and the resolved state of each stacked action", () => {
  const g = fixture();
  const first = c("draw2"),
    second = c("draw4");
  g.hands = [
    [first, c("number", "blue", 9)],
    [second, c("draw2", "red")],
  ];
  play(g, 0, first);
  const firstEntry = structuredClone(g.activity.at(-1)!);
  play(g, 1, second);
  const secondEntry = structuredClone(g.activity.at(-1)!);
  act(g, 0, { type: "challenge" });
  assert.deepEqual(g.activity[1], firstEntry);
  assert.deepEqual(g.activity[2], secondEntry);
  assert.deepEqual(firstEntry.event!.card, first);
  assert.equal(firstEntry.penalty, 2);
  assert.equal(firstEntry.previousPenalty, 0);
  assert.equal(firstEntry.turn, 1);
  assert.deepEqual(secondEntry.event!.card, second);
  assert.equal(secondEntry.penalty, 6);
  assert.equal(secondEntry.previousPenalty, 2);
  assert.equal(secondEntry.turn, 0);
  const challenged = g.activity.at(-1)!;
  assert.equal(challenged.event!.challengeWon, true);
  assert.deepEqual(challenged.event!.drawn, [0, 6]);
  assert.equal(challenged.previousPenalty, 6);
  assert.equal(challenged.penalty, 0);
  assert.equal(challenged.turn, 0);
  const before = JSON.stringify(g.activity);
  assert.throws(() => act(g, 0, { type: "challenge" }));
  assert.equal(JSON.stringify(g.activity), before);
});

test("ordinary and penalty draws expose counts without revealing private drawn faces in activity", () => {
  for (const penalty of [0, 2]) {
    const g = fixture();
    g.hands[0] = [c("number", "blue", 1)];
    g.deck = [c("number", "red", 2), c("number", "green", 3)];
    const drawn = [...g.deck];
    g.penalty = penalty;
    g.lastPenalty = penalty;
    act(g, 0, { type: "draw" });
    const entry = g.activity.at(-1)!;
    assert.deepEqual(entry.event!.drawn, [2, 0]);
    assert.equal(entry.event!.card, undefined);
    assert.equal(entry.previousPenalty, penalty);
    const serialized = JSON.stringify(g.activity);
    for (const card of [...drawn, ...g.hands.flat()])
      assert.equal(serialized.includes(card.id), false);
    for (const field of ["hands", "deck", "challenge", "vulnerable"])
      assert.equal(Object.hasOwn(entry, field), false);
  }
});

test("public activity keeps only the latest twelve accepted actions and a new round starts fresh", () => {
  const g = fixture();
  g.hands[0] = [c()];
  for (let i = 0; i < 15; i++) act(g, 0, { type: "uno" });
  assert.equal(g.activity.length, 12);
  assert.deepEqual(
    g.activity.map((entry) => entry.id),
    Array.from({ length: 12 }, (_, i) => i + 4),
  );
  assert.ok(g.activity.every((entry) => entry.event!.action === "uno"));
  const next = newGame();
  assert.equal(next.activity.length, 1);
  assert.equal(next.activity[0].id, 0);
  assert.equal(next.activity[0].event, null);
});
