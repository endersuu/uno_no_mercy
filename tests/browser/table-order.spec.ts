import { expect, test, type Page } from "@playwright/test";
import { assertOpponentsFit } from "./lobby";
import { match } from "./room-fixture";

test.use({
  locale: "zh-CN",
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
  hasTouch: true,
});

const reverse = { id: "flip", color: "red", kind: "reverse" } as const;

for (const count of [3, 4, 5, 6, 7, 8]) {
  test(`${count} seats and arrows fit around the piles at 320x568`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await match(count, 24).mount(page);
    await expect(page.locator(".ring-seat")).toHaveCount(count);
    await expect(page.locator(".seat-arrow")).toHaveCount(count);
    await expect(page.locator(".draw-pile-count")).toBeVisible();
    await assertOpponentsFit(page);
  });
}

function seats(page: Page) {
  return page.locator(".ring-seat").evaluateAll((nodes) =>
    nodes.map((node) => {
      const { x, y } = node.getBoundingClientRect();
      return [node.getAttribute("data-seat"), x, y];
    }),
  );
}

function arrows(page: Page) {
  return page.locator(".seat-arrow").evaluateAll((nodes) =>
    nodes.map((node) => {
      const { a, b } = new DOMMatrixReadOnly(getComputedStyle(node).transform);
      return [a, b];
    }),
  );
}

async function expectTurn(page: Page, current: number, next: number) {
  await expect(page.locator(".ring-seat.is-current")).toHaveAttribute(
    "data-seat",
    String(current),
  );
  await expect(page.locator(".ring-seat.is-next")).toHaveAttribute(
    "data-seat",
    String(next),
  );
}

test("reverse flips every arrow without moving the eight seats or opening a turn list", async ({
  page,
}) => {
  const room = match(8, 7);
  room.game.hands[0][0] = reverse;
  await room.mount(page);
  const direction = page.locator(".play-direction");
  await expect(direction).toContainText("顺时针");
  await expect(page.locator(".ring-seat")).toHaveCount(8);
  await direction.dispatchEvent("click");
  await expect(
    page.locator(
      "dialog[open], button.play-direction, .seat-rank, [data-rank]",
    ),
  ).toHaveCount(0);
  await expect(
    page.locator(".seat-arrow").filter({ hasText: /\d/ }),
  ).toHaveCount(0);
  await expectTurn(page, 0, 1);
  const initial = await seats(page);
  const before = await arrows(page);
  expect(before).toHaveLength(8);

  await page.locator('[data-card="flip"]').tap();
  await expect(direction).toContainText("逆时针");
  await expectTurn(page, 7, 6);
  await expect(page.locator(".ring-seat.is-current")).toContainText("当前");
  await expect(page.locator(".ring-seat.is-next")).toContainText("下家");
  await expect(page.locator("#app")).toHaveAttribute("data-animating", "false");
  expect(await seats(page)).toEqual(initial);
  const after = await arrows(page);
  expect(after).toHaveLength(before.length);
  for (const [i, [a, b]] of before.entries()) {
    expect(after[i][0]).toBeCloseTo(-a, 2);
    expect(after[i][1]).toBeCloseTo(-b, 2);
  }
});

test("Mercy keeps a seat visible but out of rotation, distinct from leaving and disconnecting", async ({
  page,
  context,
}) => {
  const room = match(4, 24);
  room.game.penalty = room.game.lastPenalty = 2;
  room.game.discard = [{ id: "penalty", kind: "draw2", color: "red" }];
  room.game.hands[1][0] = reverse;
  const host = await context.newPage();
  await room.mount(host);
  await room.mount(page, 1);
  const first = page.locator('.ring-seat[data-seat="0"]');
  const initial = await seats(page);
  await expect(page.locator(".draw-pile-count")).toContainText("80");
  await host.locator("#draw").tap();
  await expect(first).toHaveClass(/is-eliminated/);
  await expect(first).toContainText("淘汰");
  await expect(first).toContainText("25");
  await expect(page.locator(".draw-pile-count")).toContainText("79");
  await expectTurn(page, 1, 2);

  // In reverse order, seat 1 must skip seat 0 and pass to seat 3.
  await page.locator('[data-card="flip"]').tap();
  await expectTurn(page, 3, 2);
  expect(await seats(page)).toEqual(initial);
  await expect(host.locator("#app")).not.toHaveClass(/is-pending/);
  await host.locator("#leave-room").tap();
  await host.locator("#confirm-leave").tap();
  await expect(host.locator("#entry")).toBeVisible();
  await room.publish();
  await expect(first).toContainText("已离开");
  expect(await seats(page)).toEqual(initial);

  room.disconnect(2);
  await room.publish();
  const offline = page.locator('.ring-seat[data-seat="2"]');
  await expect(offline).toHaveClass(/is-offline/);
  await expect(offline).not.toHaveClass(/is-eliminated/);
  await expect(offline).toContainText("离线");
  await expect(page.locator("#countdown")).toBeVisible();
  await expect(page.locator("#countdown")).toContainText("重连");
  await offline.tap({ trial: true });
});
