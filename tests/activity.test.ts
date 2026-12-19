import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { activityMarkup, describeActivity } from "../src/client/activity.js";
import { describeEvent } from "../src/client/motion.js";
import { cardLabel, cardMarkup } from "../src/client/cards.js";
import { setLanguagePreference } from "../src/client/i18n.js";

beforeEach(async () => {
  await setLanguagePreference("zh-CN");
});
import type {
  ActivityEntry,
  Card,
  GameEvent,
  View,
} from "../src/shared/types.js";

const viewer: Pick<View, "me" | "players"> = {
  me: 0,
  players: ["Alice", "Bob"].map((name) => ({
    name,
    connected: true,
    count: 7,
    deadline: null,
    rematch: false,
  })),
};
function event(extra: Partial<GameEvent> = {}): GameEvent {
  return {
    id: 1,
    action: "play",
    actor: 0,
    drawn: [0, 0],
    swapped: false,
    discarded: 1,
    declaredUno: false,
    ...extra,
  };
}
function entry(
  e: GameEvent,
  extra: Partial<ActivityEntry> = {},
): ActivityEntry {
  return {
    id: e.id,
    event: e,
    color: "red",
    turn: 1,
    penalty: 0,
    previousPenalty: 0,
    roulette: false,
    winner: null,
    reason: "",
    ...extra,
  };
}
const card = (kind: Card["kind"], value?: number): Card => ({
  id: `public-${kind}-${value ?? "action"}`,
  color: kind.startsWith("wild") ? null : "red",
  kind,
  ...(value === undefined ? {} : { value }),
});
function view(activity: ActivityEntry[], extra: Partial<View> = {}): View {
  return {
    ...viewer,
    activity,
    room: "activity-room",
    roundId: "activity-round",
    revision: 1,
    event: null,
    phase: "playing",
    hand: [],
    top: null,
    drawPileCount: 80,
    color: "red",
    turn: 0,
    playable: [],
    penalty: 0,
    lastPenalty: 0,
    challenge: false,
    roulette: false,
    winner: null,
    reason: "",
    pausedBy: null,
    disconnected: false,
    log: [],
    canCatch: false,
    unoNeeded: false,
    closed: false,
    ...extra,
  };
}

test("a historical wild draw uses its captured color and stack, even after the current stack is cleared", () => {
  const played = entry(event({ card: card("wild4") }), {
    color: "blue",
    penalty: 12,
    previousPenalty: 8,
  });
  const before = structuredClone(played);
  const feedback = describeActivity(played, viewer);
  assert.match(feedback.detail, /选择蓝色/);
  assert.match(feedback.detail, /累计罚抽 \+12/);
  assert.match(feedback.detail, /Bob.*可以叠加/);
  assert.match(feedback.detail, /可以质疑/);
  const html = activityMarkup(view([played], { penalty: 0, color: "yellow" }));
  assert.match(html, /累计罚抽 \+12/);
  assert.match(html, /选择蓝色/);
  assert.doesNotMatch(html, /选择黄色/);
  assert.deepEqual(played, before);
});

test("skip and hand swaps describe the resolved next player, including both swap numbers", () => {
  const skip = describeActivity(
    entry(event({ card: card("skip") }), { turn: 0 }),
    viewer,
  );
  assert.match(skip.detail, /跳过 Bob/);
  assert.match(skip.detail, /你 再出一张/);
  for (const value of [0, 7]) {
    const swap = describeActivity(
      entry(event({ card: card("number", value), swapped: true })),
      viewer,
    );
    assert.match(swap.detail, /双方交换了全部手牌/);
    assert.match(swap.detail, /轮到 Bob/);
    assert.doesNotMatch(swap.detail, /再出一张/);
  }
});

test("discard all shows its total, while a winning last card never claims an unexecuted penalty, skip, or swap", () => {
  const discard = describeActivity(
    entry(event({ card: card("discardAll"), discarded: 5 })),
    viewer,
  );
  assert.match(discard.detail, /共打出 5 张/);
  for (const played of [card("skip"), card("wild10"), card("number", 0)]) {
    const finished = describeActivity(
      entry(event({ card: played }), {
        winner: 0,
        reason: "率先出完所有手牌。",
      }),
      viewer,
    );
    assert.match(finished.detail, /你出完所有手牌，获胜/);
    assert.doesNotMatch(finished.detail, /累计罚抽|再出一张|交换了全部手牌/);
  }
});

test("challenges show the actual full-stack settlement and Mercy does not claim more cards than were drawn", () => {
  const won = describeActivity(
    entry(
      event({
        action: "challenge",
        drawn: [0, 12],
        discarded: 0,
        challengeWon: true,
      }),
      { turn: 0, previousPenalty: 12 },
    ),
    viewer,
  );
  assert.match(won.detail, /Bob承担全部累计罚抽，实际抽 12 张/);
  assert.match(won.detail, /你抽 0 张/);
  assert.match(won.detail, /罚抽已清零/);
  assert.match(won.detail, /你继续出牌/);
  const lost = describeActivity(
    entry(
      event({
        action: "challenge",
        drawn: [14, 0],
        discarded: 0,
        challengeWon: false,
      }),
      { previousPenalty: 12 },
    ),
    viewer,
  );
  assert.match(lost.detail, /你实际抽 14 张/);
  assert.match(lost.detail, /跳过 你 的回合/);
  const mercy = describeActivity(
    entry(
      event({
        action: "challenge",
        drawn: [11, 0],
        discarded: 0,
        challengeWon: false,
      }),
      { previousPenalty: 12, winner: 1 },
    ),
    viewer,
  );
  assert.match(mercy.detail, /你实际抽 11 张/);
  assert.match(mercy.detail, /你达到 25 张手牌，Bob获胜/);
  assert.doesNotMatch(mercy.detail, /抽 14 张|继续出牌|跳过/);
});

test("normal draws, accepted penalties and a Mercy UNO catch keep their actual counts and effects distinct", () => {
  const drawn = describeActivity(
    entry(event({ action: "draw", drawn: [3, 0], discarded: 0 }), { turn: 0 }),
    viewer,
  );
  assert.match(drawn.title, /抽了 3 张牌/);
  assert.match(drawn.detail, /继续出牌/);
  assert.doesNotMatch(drawn.detail, /罚抽/);
  const accepted = describeActivity(
    entry(event({ action: "draw", drawn: [8, 0], discarded: 0 }), {
      previousPenalty: 8,
    }),
    viewer,
  );
  assert.match(accepted.title, /接受罚抽/);
  assert.match(accepted.detail, /累计罚抽 8 张，实际抽 8 张/);
  assert.match(accepted.detail, /跳过/);
  const caught = describeActivity(
    entry(event({ action: "catch", drawn: [0, 1], discarded: 0 }), {
      winner: 0,
    }),
    viewer,
  );
  assert.match(caught.detail, /Bob罚抽 1 张/);
  assert.match(caught.detail, /Bob达到 25 张手牌，你获胜/);
  assert.doesNotMatch(caught.detail, /罚抽 2 张/);
});

test("activity markup escapes names and fallback logs and never turns a private draw into a card face", () => {
  const unsafeName = '<img src=x onerror="alert(1)">';
  const ordinaryDraw = entry(
    event({ action: "draw", actor: 1, drawn: [0, 3], discarded: 0 }),
    { turn: 1 },
  );
  const drawnView = view([ordinaryDraw], {
    players: [viewer.players[0], { ...viewer.players[1], name: unsafeName }],
    hand: [
      {
        id: "private-card-never-rendered",
        kind: "number",
        color: "green",
        value: 9,
      },
    ],
  });
  const drawnMarkup = activityMarkup(drawnView);
  assert.match(drawnMarkup, /&lt;img/);
  assert.doesNotMatch(
    drawnMarkup,
    /<img|private-card-never-rendered|card-art|data-card=/,
  );
  const playedMarkup = activityMarkup(
    view([entry(event({ card: card("skip") }))]),
  );
  assert.match(playedMarkup, /card-art/);
  assert.doesNotMatch(playedMarkup, /<button|data-card=/);
  const fallback = activityMarkup(view([], { log: [unsafeName] }));
  assert.match(fallback, /&lt;img/);
  assert.doesNotMatch(fallback, /<img/);
});

const multiplayer: Pick<View, "me" | "players"> = {
  me: 0,
  players: ["Alice", "Bob", "Carol", "Diego", "Eve", "Frank"].map((name) => ({
    name,
    connected: true,
    count: 7,
    deadline: null,
    rematch: false,
    occupied: true,
    eliminated: false,
  })),
};

test("multiplayer skip and reverse name the actual affected and next seats", () => {
  const skip = describeActivity(
    entry(
      event({
        actor: 2,
        card: card("skip"),
        drawn: [0, 0, 0, 0, 0, 0],
        skipped: [3],
      }),
      { turn: 4 },
    ),
    multiplayer,
  );
  assert.match(skip.detail, /跳过 Diego，轮到 Eve/);
  assert.doesNotMatch(skip.detail, /再出一张|Bob|你被跳过/);
  const reverse = describeActivity(
    entry(
      event({
        actor: 3,
        card: card("reverse"),
        drawn: [0, 0, 0, 0, 0, 0],
        direction: -1,
        skipped: [],
      }),
      { turn: 2 },
    ),
    multiplayer,
  );
  assert.match(reverse.detail, /方向已反转。轮到 Carol/);
  assert.doesNotMatch(reverse.detail, /跳过|再出一张/);
  const reverseDraw = describeActivity(
    entry(
      event({
        actor: 3,
        card: card("wild4"),
        direction: -1,
      }),
      { turn: 2, penalty: 10 },
    ),
    multiplayer,
  );
  assert.match(reverseDraw.detail, /方向已反转/);
  assert.match(reverseDraw.detail, /Carol 可以叠加/);
});

test("skip all reports all skipped opponents while granting only the actor another turn", () => {
  const skip = describeActivity(
    entry(
      event({
        actor: 4,
        card: card("skipAll"),
        skipped: [5, 0, 1, 2, 3],
      }),
      { turn: 4 },
    ),
    multiplayer,
  );
  assert.match(skip.detail, /跳过 Frank、你、Bob、Carol、Diego，Eve 再出一张/);
});

test("seven identifies its selected opponent and zero describes table-wide hand rotation", () => {
  const seven = describeActivity(
    entry(
      event({
        actor: 2,
        card: card("number", 7),
        swapped: true,
        target: 5,
        swaps: [
          { from: 2, to: 5 },
          { from: 5, to: 2 },
        ],
      }),
      { turn: 3 },
    ),
    multiplayer,
  );
  assert.match(seven.detail, /Carol 与 Frank 交换了全部手牌。轮到 Diego/);
  assert.doesNotMatch(seven.detail, /双方|Bob/);
  const zero = describeActivity(
    entry(
      event({
        actor: 2,
        card: card("number", 0),
        swapped: true,
        direction: -1,
        swaps: [0, 1, 2, 3, 4, 5].map((from) => ({ from, to: (from + 5) % 6 })),
      }),
      { turn: 1 },
    ),
    multiplayer,
  );
  assert.match(
    zero.detail,
    /所有仍在局的玩家按当前方向传递了全部手牌。轮到 Bob/,
  );
  assert.doesNotMatch(zero.detail, /双方交换/);
});

test("multiplayer catch and successful challenge use their explicit affected seat", () => {
  const caught = describeActivity(
    entry(
      event({
        actor: 4,
        action: "catch",
        target: 2,
        drawn: [0, 0, 2, 0, 0, 0],
        discarded: 0,
      }),
      { turn: 5 },
    ),
    multiplayer,
  );
  assert.match(caught.detail, /Carol罚抽 2 张/);
  assert.doesNotMatch(caught.detail, /Bob|undefined/);
  const challenged = describeActivity(
    entry(
      event({
        actor: 4,
        action: "challenge",
        target: 2,
        challengeWon: true,
        drawn: [0, 0, 1, 0, 0, 0],
        discarded: 0,
        eliminated: [2],
      }),
      { turn: 4, previousPenalty: 10 },
    ),
    multiplayer,
  );
  assert.match(challenged.detail, /Carol承担全部累计罚抽，实际抽 1 张/);
  assert.match(challenged.detail, /Eve继续出牌/);
  assert.match(challenged.detail, /Carol达到 25 张手牌，已淘汰。其余玩家继续/);
  assert.doesNotMatch(challenged.detail, /获胜|undefined/);
});

test("Mercy elimination keeps multiplayer play going and identifies a nonadjacent final winner", () => {
  const mercyEvent = event({
    actor: 5,
    action: "draw",
    drawn: [0, 0, 0, 0, 0, 4],
    discarded: 0,
    eliminated: [5],
  });
  const continuing = describeActivity(
    entry(mercyEvent, { turn: 2 }),
    multiplayer,
  );
  assert.match(
    continuing.detail,
    /Frank达到 25 张手牌，已淘汰。其余玩家继续，轮到 Carol/,
  );
  assert.doesNotMatch(continuing.detail, /牌堆已无|获胜|继续出牌/);
  const finished = describeActivity(
    entry(mercyEvent, { turn: 2, winner: 2 }),
    multiplayer,
  );
  assert.match(finished.detail, /Frank达到 25 张手牌，Carol获胜/);
  assert.doesNotMatch(finished.detail, /undefined|其余玩家继续/);
});

test("multiplayer activity escapes selected targets and does not expose transferred private cards", () => {
  const dangerousName = '<script>alert("target")</script>';
  const swap = entry(
    event({
      actor: 4,
      card: card("number", 7),
      target: 5,
      swapped: true,
      swaps: [
        { from: 4, to: 5 },
        { from: 5, to: 4 },
      ],
    }),
    { turn: 5 },
  );
  const markup = activityMarkup(
    view([swap], {
      ...multiplayer,
      players: multiplayer.players.map((player, seat) =>
        seat === 5 ? { ...player, name: dangerousName } : player,
      ),
      hand: [{ id: "private-transferred-card", kind: "wild10", color: null }],
    }),
  );
  assert.match(markup, /&lt;script&gt;/);
  assert.doesNotMatch(markup, /<script>|private-transferred-card/);
});

test("live feedback identifies later seats and a leave winner even if the last card event is unchanged", () => {
  const challenge = event({
    actor: 4,
    action: "challenge",
    target: 2,
    challengeWon: true,
    drawn: [0, 0, 1, 0, 0, 0],
    discarded: 0,
    eliminated: [2],
  });
  const live = describeEvent(
    view([], {
      ...multiplayer,
      event: challenge,
      turn: 4,
    }),
  );
  assert.match(live.detail, /Carol承担全部累计罚抽，已抽 1 张/);
  assert.match(live.detail, /Carol达到 25 张手牌，已淘汰/);
  assert.doesNotMatch(live.detail, /undefined|获胜/);

  const lastPlay = event({ actor: 4, card: card("number", 3) });
  const afterLeave = describeEvent(
    view([entry(lastPlay, { turn: 5 })], {
      ...multiplayer,
      event: lastPlay,
      phase: "finished",
      winner: 4,
      reason: "其他玩家已离开。",
    }),
  );
  assert.match(afterLeave.detail, /Eve获胜。其他玩家已离开/);
  assert.doesNotMatch(afterLeave.detail, /出完所有手牌/);

  const beforeFirstPlay = describeEvent(
    view([], {
      ...multiplayer,
      phase: "finished",
      winner: 3,
      reason: "其他玩家已离开。",
    }),
  );
  assert.match(beforeFirstPlay.detail, /Diego获胜/);
  assert.equal(beforeFirstPlay.title, "本局结束");
});

test("the same public event is translated per viewer without changing its state", async () => {
  const drawn = entry(
    event({
      actor: 2,
      action: "draw",
      drawn: [0, 0, 1, 0, 0, 0],
      discarded: 0,
    }),
    { turn: 2 },
  );
  const original = structuredClone(drawn);
  await setLanguagePreference("en");
  const english = describeActivity(drawn, multiplayer);
  assert.equal(english.title, "Carol drew 1 card");
  assert.match(english.detail, /playable card/);
  const plural = describeActivity(
    { ...drawn, event: { ...drawn.event!, drawn: [0, 0, 3, 0, 0, 0] } },
    multiplayer,
  );
  assert.equal(plural.title, "Carol drew 3 cards");
  await setLanguagePreference("ja");
  const japanese = describeActivity(drawn, multiplayer);
  assert.equal(japanese.title, "Carolが1枚引きました");
  assert.match(japanese.detail, /出せるカード/);
  await setLanguagePreference("zh-CN");
  assert.equal(describeActivity(drawn, multiplayer).title, "Carol 抽了 1 张牌");
  assert.deepEqual(drawn, original);
});

test("card faces keep universal symbols while labels and accessible names change language", async () => {
  const skip = card("skip");
  await setLanguagePreference("en");
  const english = cardMarkup(skip, true, true, true);
  assert.match(english, /aria-label="Red Skip"/);
  assert.match(english, /title="Red Skip"/);
  assert.match(english, /uno-action-label">Skip/);
  assert.match(english, /new-card-tag">New/);
  assert.match(english, /⊘/);
  assert.equal(cardLabel(card("wild4")), "Wild Reverse +4");
  await setLanguagePreference("ja");
  const japanese = cardMarkup(skip, true, true, true);
  assert.match(japanese, /aria-label="赤のスキップ"/);
  assert.match(japanese, /uno-action-label">スキップ/);
  assert.match(japanese, /⊘/);
  assert.equal(cardLabel(card("wild4")), "ワイルドリバース +4");
  for (const locale of ["zh-CN", "en", "ja"] as const) {
    await setLanguagePreference(locale);
    for (const kind of [
      "number",
      "skip",
      "reverse",
      "draw2",
      "draw4",
      "discardAll",
      "skipAll",
      "wild4",
      "wild6",
      "wild10",
      "roulette",
    ] as const) {
      const html = cardMarkup(
        card(kind, kind === "number" ? 7 : undefined),
        true,
        true,
        true,
      );
      assert.doesNotMatch(
        html,
        /cards\.(?:kind|short|color|label|fresh)|undefined|\{\{/,
      );
    }
  }
});

test("roulette reveal is translated from public card facts instead of parsing Chinese log text", async () => {
  const roulette = entry(
    event({
      action: "roulette",
      actor: 1,
      drawn: [0, 2],
      discarded: 0,
      rouletteCards: [card("wild10"), card("number", 5)],
    }),
    { messages: ["轮盘公开翻牌：旧中文文字不应显示"], turn: 0 },
  );
  await setLanguagePreference("en");
  const english = activityMarkup(view([roulette]));
  assert.match(english, /Roulette cards revealed: Wild Draw 10 → Red 5/);
  assert.doesNotMatch(english, /旧中文|轮盘公开翻牌/);
  await setLanguagePreference("ja");
  const japanese = activityMarkup(view([roulette]));
  assert.match(
    japanese,
    /ルーレットで公開されたカード：ワイルドドロー10 → 赤の5/,
  );
  assert.doesNotMatch(japanese, /旧中文|轮盘公开翻牌/);
});

test("structured default names, result reasons and legacy logs use the viewer language", async () => {
  const defaultPlayer = {
    ...viewer.players[1],
    name: "玩家 2",
    nameMessage: { key: "server.player.default", params: { player: 2 } },
  };
  await setLanguagePreference("en");
  const uno = describeActivity(entry(event({ actor: 1, action: "uno" })), {
    ...viewer,
    players: [viewer.players[0], defaultPlayer],
  });
  assert.equal(uno.title, "Player 2 called UNO!");
  const finished = describeEvent(
    view([], {
      phase: "finished",
      winner: 1,
      reason: "旧中文结束原因",
      reasonMessage: { key: "server.reason.lastStanding" },
    }),
  );
  assert.match(finished.detail, /Bob won/);
  assert.doesNotMatch(finished.detail, /旧中文|server\.reason/);
  const logs = activityMarkup(
    view([], {
      log: ["新一局开始，每人 7 张牌。", "旧版未知中文"],
      logMessages: [{ key: "server.log.newRound" }],
    }),
  );
  assert.match(logs, /Earlier game record/);
  assert.doesNotMatch(logs, /新一局|旧版未知中文|server\.log/);
  // A user-selected nickname is not a translation key or an old placeholder.
  const nickname = describeActivity(entry(event({ actor: 1, action: "uno" })), {
    ...viewer,
    players: [viewer.players[0], { ...viewer.players[1], name: "等待玩家" }],
  });
  assert.equal(nickname.title, "等待玩家 called UNO!");
});
