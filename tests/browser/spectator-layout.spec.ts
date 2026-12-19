import { expect, test, type Page } from "@playwright/test";
import { Rooms } from "../../src/server/rooms";
import type { Card, View } from "../../src/shared/types";
import { assertOpponentsFit } from "./lobby";
import { mountView, type FixtureCommand } from "./view-fixture";

test.use({ reducedMotion: "reduce" });

const makeHands = (count: number): Card[][] =>
  Array.from({ length: 8 }, (_, seat) =>
    Array.from({ length: count }, (_, index) => ({
      id: `player-${seat}-card-${index}`,
      kind: index === 0 ? "wild6" : "number",
      color: index === 0 ? null : "red",
      value: index % 10,
    })),
  );

const hands = makeHands(24);

function spectatorView(seat: number, hands: Card[][]): View {
  return {
    room: "spectator-layout",
    roundId: "spectator-round",
    revision: 10,
    me: seat,
    spectator: true,
    spectatorId: "watcher",
    spectating: seat,
    isHost: false,
    host: 0,
    capacity: 8,
    canStart: false,
    spectators: [{ id: "watcher", name: "观战者", connected: true }],
    players: hands.map((hand, index) => ({
      name: `玩家${index}的长昵称`,
      count: hand.length,
      connected: true,
      occupied: true,
      eliminated: false,
      ready: false,
      deadline: null,
      rematch: false,
    })),
    phase: "playing",
    hand: hands[seat],
    top: { id: "top", kind: "number", color: "red", value: 4 },
    drawPileCount: 0,
    color: "red",
    turn: seat,
    playable: hands[seat].map((card) => card.id),
    penalty: 10,
    lastPenalty: 6,
    challenge: true,
    roulette: true,
    canCatch: true,
    catchTargets: [1, 2],
    unoNeeded: true,
    pausedBy: null,
    disconnected: false,
    event: null,
    direction: 1,
    winner: null,
    reason: "",
    log: [],
    closed: false,
  };
}

async function mountSpectator(page: Page, count = 24) {
  const hands = makeHands(count);
  const commands: FixtureCommand[] = [];
  await mountView(
    page,
    spectatorView(0, hands),
    undefined,
    async (_event, command) => {
      commands.push(command);
      if (command.action?.type === "watch") {
        await page.evaluate(
          (view) => (window as any).__setViewportState(view),
          spectatorView(command.action.target, hands),
        );
      }
      return { ok: true };
    },
  );
  return commands;
}

async function assertWatchControlFits(page: Page) {
  await expect(page.locator("#watch-player")).toBeVisible();
  await expect(page.locator("#watch-player")).toBeEnabled();
  const metrics = await page.locator("#watch-player").evaluate((node) => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return {
      left: box.left,
      top: box.top,
      right: box.right,
      bottom: box.bottom,
      width: box.width,
      height: box.height,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
      covered: hit !== node && !node.contains(hit),
      documentWidth: document.documentElement.scrollWidth,
    };
  });
  expect(metrics.left).toBeGreaterThanOrEqual(0);
  expect(metrics.top).toBeGreaterThanOrEqual(0);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 1);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.viewportHeight + 1);
  expect(metrics.width).toBeGreaterThanOrEqual(100);
  expect(metrics.height).toBeGreaterThanOrEqual(32);
  expect(metrics.covered).toBe(false);
  expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewportWidth + 1);
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 844, height: 390 },
  { width: 1366, height: 768 },
]) {
  test(`eight-player spectator can switch a read-only hand at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize(viewport);
    const commands = await mountSpectator(page);
    await expect(page.locator(".opponent[data-player]")).toHaveCount(7);
    await assertOpponentsFit(page);
    await assertWatchControlFits(page);
    await expect(page.locator(".hand .card:enabled")).toHaveCount(0);
    await expect(
      page.locator("#uno, #draw, #challenge, #roulette, #catch, #resume"),
    ).toHaveCount(0);
    await expect(page.locator("#colors")).not.toBeVisible();
    await expect(page.locator("#targets")).not.toBeVisible();

    for (const seat of [7, 2, 0]) {
      await page.locator("#watch-player").selectOption(String(seat));
      await expect(page.locator("#watch-player")).toHaveValue(String(seat));
      const watched = page.locator(".ring-seat.is-watched");
      await expect(watched).toHaveAttribute("data-seat", String(seat));
      await expect(watched.locator("b")).toHaveText(`玩家${seat}的长昵称`);
      await expect(page.locator(".ring-seat.is-self")).toHaveCount(0);
      await expect(
        page.locator(".ring-seat b").filter({ hasText: /^你$/ }),
      ).toHaveCount(0);
      await expect(
        page.locator(`.opponent[data-player="${seat}"]`),
      ).toHaveCount(0);
      await expect(page.locator(".draw-pile-count")).toHaveText("剩 0 张");
      const belowCards = await watched.evaluate(
        (node) =>
          node.getBoundingClientRect().top >=
          document.querySelector(".discard .card")!.getBoundingClientRect()
            .bottom -
            1,
      );
      expect(belowCards).toBe(true);
      await expect(page.locator(".hand-heading h3")).toContainText(
        `玩家${seat}的长昵称`,
      );
      await expect(page.locator(".hand .card").first()).toHaveAttribute(
        "data-card",
        hands[seat][0].id,
      );
      await expect(page.locator(".hand .card:enabled")).toHaveCount(0);
      await assertWatchControlFits(page);
    }
    // Viewing the rules as a watcher must never pause the actual match.
    await page.locator("#pause").click();
    await expect(page.locator("#rules")).toBeVisible();
    await page.locator("#close-rules").click();
    expect(
      commands
        .filter((command) => command.action)
        .map((command) => command.action),
    ).toEqual([
      { type: "watch", target: 7 },
      { type: "watch", target: 2 },
      { type: "watch", target: 0 },
    ]);
    expect(errors).toEqual([]);
  });
}

test("a spectator can still take a seat after the last player leaves", async ({
  page,
}) => {
  let watcher!: View;
  const rooms = new Rooms((socket, view) => {
    if (socket === "watcher") watcher = view;
  });
  const { room: id } = rooms.create("p0", "房主");
  const room = rooms.rooms.get(id)!;
  const seats = ["p0", "p1", "p2", "p3"];
  for (const socket of seats.slice(1)) rooms.join(id, socket, socket);
  for (const socket of seats)
    rooms.update(socket, room.revision, { type: "ready", ready: true });
  rooms.update("p0", room.revision, { type: "start" });
  rooms.join(id, "watcher", "观战者");
  await mountView(page, watcher);
  for (const socket of seats) rooms.leave(socket);
  expect(watcher.me).toBe(-1);
  expect(watcher.spectating).toBeNull();
  await page.evaluate(
    (view) => (window as any).__setViewportState(view),
    watcher,
  );
  await expect(page.locator(".result")).toBeVisible();
  await expect(page.locator("#switch-seat")).toBeEnabled();
  await expect(page.locator(".hand .card, #watch-player option")).toHaveCount(
    0,
  );
});

test("switching perspective shows all 24 read-only cards without scrolling in landscape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await mountSpectator(page);
  for (const seat of [0, 1]) {
    if (seat !== 0)
      await page.locator("#watch-player").selectOption(String(seat));
    await expect(page.locator(".hand .card").first()).toHaveAttribute(
      "data-card",
      hands[seat][0].id,
    );
    await expect(page.locator(".hand-navigation")).toBeHidden();
    await expect(page.locator(".hand .card:enabled")).toHaveCount(0);
    const metrics = await page.locator(".hand").evaluate((hand) => {
      const area = hand.getBoundingClientRect();
      const cards = Array.from(hand.querySelectorAll<HTMLElement>(".card"));
      return {
        ids: cards.map((card) => card.dataset.card),
        scrollable:
          hand.scrollWidth > hand.clientWidth + 1 ||
          hand.scrollHeight > hand.clientHeight + 1,
        clipped: cards
          .filter((card) => {
            const rect = card.getBoundingClientRect();
            return (
              rect.width === 0 ||
              rect.height === 0 ||
              rect.left < Math.max(0, area.left) - 1 ||
              rect.right > Math.min(innerWidth, area.right) + 1 ||
              rect.top < Math.max(0, area.top) - 1 ||
              rect.bottom > Math.min(innerHeight, area.bottom) + 1
            );
          })
          .map((card) => card.dataset.card),
      };
    });
    expect(metrics).toEqual({
      ids: hands[seat].map((card) => card.id),
      scrollable: false,
      clipped: [],
    });
  }
  await expect(page.locator("#colors")).not.toBeVisible();
  await expect(page.locator("#targets")).not.toBeVisible();
});

test("switching perspective resets hand pagination without inheriting another player's page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await mountSpectator(page, 100);
  await expect(page.locator(".hand-navigation")).toBeVisible();
  await expect(page.locator("#hand-next")).toBeEnabled();
  await page.locator("#hand-next").click();
  await expect(page.locator("#hand-prev")).toBeEnabled();
  await expect(page.locator(`[data-card="${hands[0][0].id}"]`)).toHaveCount(0);
  await page.locator("#watch-player").selectOption("1");
  await expect(page.locator(".hand .card").first()).toHaveAttribute(
    "data-card",
    hands[1][0].id,
  );
  await expect(page.locator("#hand-prev")).toBeDisabled();
  await expect(page.locator("#colors")).not.toBeVisible();
  await expect(page.locator("#targets")).not.toBeVisible();
  await expect(page.locator(".hand .card:enabled")).toHaveCount(0);
});
