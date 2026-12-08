import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createInstance } from "i18next";
import { act, newGame } from "../src/server/game.js";
import { Rooms } from "../src/server/rooms.js";
import { failureReply, GameError } from "../src/server/messages.js";
import { serverCatalog } from "../src/client/locales/server.js";
import type {
  Card,
  LocalizedMessage,
  RoomAction,
  View,
} from "../src/shared/types.js";

const i18n = createInstance();
void i18n.init({
  lng: "en",
  fallbackLng: "en",
  initAsync: false,
  keySeparator: false,
  interpolation: { escapeValue: false },
  resources: Object.fromEntries(
    Object.entries(serverCatalog).map(([locale, translation]) => [
      locale,
      { translation },
    ]),
  ),
});
const render = (message: LocalizedMessage, language: "zh-CN" | "en" | "ja") =>
  i18n.t(message.key, { lng: language, ...message.params });
const card = (id: string, color: Card["color"], value = 3): Card => ({
  id,
  kind: "number",
  color,
  value,
});

function startedRoom(count = 2) {
  const views = new Map<string, View>();
  const rooms = new Rooms((socket, view) => views.set(socket, view));
  const host = rooms.create("p0", "");
  for (let p = 1; p < count; p++) rooms.join(host.room, `p${p}`, `Name ${p}`);
  const r = rooms.rooms.get(host.room)!;
  const move = (p: number, action: RoomAction) =>
    rooms.update(`p${p}`, r.revision, action);
  for (let p = 0; p < count; p++) move(p, { type: "ready", ready: true });
  move(0, { type: "start" });
  return { views, rooms, r, move };
}

test("every explicit server translation key and placeholder is available in Chinese, English and Japanese", () => {
  const keys = Object.keys(serverCatalog["zh-CN"]).sort();
  for (const language of ["en", "ja"] as const) {
    assert.deepEqual(
      [
        ...new Set(
          Object.keys(serverCatalog[language]).map((key) =>
            key.replace(/_(one|other)$/, ""),
          ),
        ),
      ].sort(),
      keys,
    );
    for (const key of keys) {
      const placeholders = (value: string) =>
        [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();
      assert.deepEqual(
        placeholders(serverCatalog[language][key]),
        placeholders(serverCatalog["zh-CN"][key]),
        key,
      );
    }
  }
  for (const name of ["game", "rooms", "index", "debug-records", "messages"]) {
    const source = readFileSync(
      new URL(`../src/server/${name}.ts`, import.meta.url),
      "utf8",
    );
    for (const [key] of source.matchAll(
      /server\.(?:error|log|reason|player)\.[A-Za-z]+/g,
    ))
      assert.ok(keys.includes(key), `Missing ${key} from ${name}`);
  }
});

test("business errors send stable keys with legacy text and unknown errors cannot leak internal details", () => {
  assert.throws(
    () => newGame(0, undefined, 7),
    (error: unknown) => {
      assert.ok(error instanceof GameError);
      const reply = failureReply(error);
      assert.deepEqual(reply.message, {
        key: "server.error.playerCount",
        params: { min: 2, max: 6 },
      });
      assert.match(reply.error, /2–6/);
      assert.equal(render(reply.message!, "en"), "Games require 2–6 players.");
      assert.equal(
        render(reply.message!, "ja"),
        "プレイヤーは2～6人必要です。",
      );
      return true;
    },
  );
  const unknown = failureReply(new Error("private internal detail"));
  assert.deepEqual(unknown.message, { key: "server.error.requestFailed" });
  assert.equal(
    JSON.stringify(unknown).includes("private internal detail"),
    false,
  );
});

test("room failures and rejected debug actions carry language-neutral error metadata", () => {
  const ctx = startedRoom();
  assert.throws(
    () => ctx.move(1, { type: "draw" }),
    (error: unknown) => {
      assert.ok(error instanceof GameError);
      assert.equal(error.localizedMessage.key, "server.error.notYourTurn");
      assert.equal(
        render(error.localizedMessage, "en"),
        "It is not your turn yet.",
      );
      return true;
    },
  );
  const rejection = ctx.rooms.debugSnapshot("p0").entries.at(-1)!;
  assert.equal(rejection.accepted, false);
  assert.equal(rejection.message!.key, "server.error.notYourTurn");
});

test("empty-hand victory and room departure results have translated reasons in views and debug snapshots", () => {
  const ctx = startedRoom();
  ctx.r.game!.hands[0] = [card("winning", ctx.r.game!.color)];
  ctx.move(0, { type: "play", cardId: "winning" });
  const won = ctx.views.get("p0")!;
  assert.equal(won.reasonMessage!.key, "server.reason.emptyHand");
  assert.equal(
    won.activity!.at(-1)!.reasonMessage!.key,
    "server.reason.emptyHand",
  );
  assert.equal(
    ctx.rooms.debugSnapshot("p0").current.game.reasonMessage!.key,
    "server.reason.emptyHand",
  );
  assert.doesNotMatch(render(won.reasonMessage!, "en"), /[\u3400-\u9fff]/);

  const left = startedRoom(3);
  left.rooms.leave("p0");
  assert.deepEqual(left.views.get("p1")!.logMessages!.at(-1), {
    key: "server.log.left",
    params: { player: 1 },
  });
  assert.equal(left.views.get("p1")!.phase, "playing");
  left.rooms.leave("p1");
  assert.equal(
    left.views.get("p2")!.reasonMessage!.key,
    "server.reason.lastStandingLeft",
  );
  assert.match(
    render(left.views.get("p2")!.reasonMessage!, "zh-CN"),
    /玩家 2 离开了房间/,
  );
  assert.match(
    render(left.views.get("p2")!.reasonMessage!, "en"),
    /Player 2 left the room/,
  );
  assert.match(
    render(left.views.get("p2")!.reasonMessage!, "ja"),
    /プレイヤー2がルームから退出/,
  );
  assert.equal(
    render(left.views.get("p2")!.logMessages!.at(-1)!, "en"),
    "Player 2 left the room.",
  );
});

test("timeout and Mercy winner reasons retain their specific translated cause", () => {
  const expired = startedRoom();
  expired.rooms.disconnect("p0");
  expired.r.seats[0]!.deadline = 0;
  expired.rooms.expire();
  const timeoutReason = expired.views.get("p1")!.reasonMessage!;
  assert.deepEqual(timeoutReason, {
    key: "server.reason.lastStandingExpired",
    params: { player: 1 },
  });
  assert.match(render(timeoutReason, "zh-CN"), /断线超过 5 分钟/);
  assert.match(
    render(timeoutReason, "en"),
    /disconnected for more than five minutes/,
  );
  assert.match(render(timeoutReason, "ja"), /切断から5分以上/);
  assert.deepEqual(
    expired.rooms.debugSnapshot("p1").current.game.reasonMessage,
    timeoutReason,
  );

  const mercy = startedRoom();
  const game = mercy.r.game!;
  game.hands[0] = Array.from({ length: 24 }, (_, i) =>
    card(`held-${i}`, "green", 2),
  );
  game.deck = [card("mercy-draw", "blue", 3)];
  game.color = "red";
  game.discard = [card("top", "red", 5)];
  mercy.move(0, { type: "draw" });
  const mercyReason = mercy.views.get("p1")!.reasonMessage!;
  assert.deepEqual(mercyReason, {
    key: "server.reason.lastStandingMercy",
    params: { player: 1 },
  });
  assert.match(render(mercyReason, "zh-CN"), /25 张手牌.*Mercy/);
  assert.match(render(mercyReason, "en"), /25 cards.*Mercy/);
  assert.match(render(mercyReason, "ja"), /25枚.*マーシー/);
  assert.deepEqual(
    mercy.views.get("p1")!.activity!.at(-1)!.reasonMessage,
    mercyReason,
  );
});

test("roulette exposes only its public reveal in order while ordinary draws remain private", () => {
  const g = newGame();
  g.roulette = true;
  g.deck = [card("matching", "red"), card("first", "blue")];
  act(g, 0, { type: "roulette", color: "red" });
  assert.deepEqual(
    g.event!.rouletteCards!.map((value) => value.id),
    ["first", "matching"],
  );
  assert.equal(g.event!.drawn[0], 2);
  assert.deepEqual(
    g.activity.at(-1)!.event!.rouletteCards,
    g.event!.rouletteCards,
  );
  assert.ok(g.logMessages!.every((message) => serverCatalog.en[message.key]));
  const saved = structuredClone(g.activity.at(-1)!);
  g.turn = 1;
  g.color = "red";
  g.discard = [card("top", "red", 5)];
  g.hands[1] = [card("private-held", "green", 2)];
  g.deck = [card("private-drawn", "red", 2)];
  act(g, 1, { type: "draw" });
  assert.equal(g.event!.rouletteCards, undefined);
  assert.equal(JSON.stringify(g.event).includes("private-drawn"), false);
  assert.equal(JSON.stringify(g.event).includes("private-held"), false);
  assert.deepEqual(g.activity.at(-2), saved);
});

test("default names translate independently while user-entered names remain untouched", () => {
  const ctx = startedRoom();
  const [anonymous, named] = ctx.views.get("p0")!.players;
  assert.equal(render(anonymous.nameMessage!, "en"), "Player 1");
  assert.equal(render(anonymous.nameMessage!, "ja"), "プレイヤー1");
  assert.equal(named.nameMessage, undefined);
  assert.equal(named.name, "Name 1");
  ctx.rooms.leave("p0");
  assert.deepEqual(
    ctx.views.get("p1")!.players[0].nameMessage,
    anonymous.nameMessage,
  );
});

test("English draw and roulette logs use singular card for a single reveal", () => {
  assert.equal(
    render({ key: "server.log.draw", params: { player: 2, count: 1 } }, "en"),
    "Player 2 drew 1 card.",
  );
  assert.equal(
    render({ key: "server.log.draw", params: { player: 2, count: 2 } }, "en"),
    "Player 2 drew 2 cards.",
  );
  assert.equal(
    render({ key: "server.log.rouletteReveal", params: { count: 1 } }, "en"),
    "Roulette publicly revealed 1 card.",
  );
  assert.match(
    render(
      { key: "server.log.roulette", params: { player: 1, count: 1 } },
      "en",
    ),
    /drew 1 card,/,
  );
});
