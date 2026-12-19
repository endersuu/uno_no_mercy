import { expect, test } from "@playwright/test";
import { card, match } from "./room-fixture";

test.use({ reducedMotion: "reduce" });

test("draw pile count stays in sync for both players across empty and reshuffle states", async ({
  page,
  context,
}) => {
  const room = match();
  room.game.turn = 0;
  room.game.hands = [
    [card("own-blue", 1, "blue")],
    [card("other-blue", 2, "blue")],
  ];
  room.game.deck = [card("last-draw", 8)];
  room.game.discard = [card("old-1", 2), card("old-2", 3), card("top", 5)];
  const opponent = await context.newPage();
  await room.mount(page);
  await room.mount(opponent, 1);
  const assertCount = async (count: number) => {
    for (const player of [page, opponent]) {
      await expect(player.locator(".draw-pile-count")).toHaveText(
        `剩 ${count} 张`,
      );
      await expect(player.locator(".draw-pile-count")).toHaveAttribute(
        "aria-label",
        `抽牌堆剩余 ${count} 张`,
      );
    }
  };
  await assertCount(1);
  await page.locator("#draw").click();
  await assertCount(0);
  await page.locator('[data-card="last-draw"]').click();
  await opponent.locator("#draw").click();
  await assertCount(2);
  expect(room.game.discard.map((card) => card.id)).toEqual(["last-draw"]);
  expect(room.game.deck).toHaveLength(2);
});

for (const [locale, width, height, label] of [
  ["zh-CN", 320, 568, "剩 153 张"],
  ["en", 390, 844, "153 left"],
  ["ja", 667, 375, "残り153枚"],
  ["zh-CN", 1366, 768, "剩 153 张"],
] as const) {
  test(`draw pile count fits ${locale} at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const room = match();
    room.game.deck = Array.from({ length: 153 }, (_, i) => card(`deck-${i}`));
    await room.mount(page);
    await page.locator("#language-select").selectOption(locale);
    const count = page.locator(".draw-pile-count");
    await expect(count).toHaveText(label);
    const bounds = await count.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const table = document.querySelector(".table")!.getBoundingClientRect();
      const discard = document
        .querySelector(".discard")!
        .getBoundingClientRect();
      const info = document
        .querySelector(".table-info")!
        .getBoundingClientRect();
      const overlaps = (other: DOMRect) =>
        rect.left < other.right &&
        rect.right > other.left &&
        rect.top < other.bottom &&
        rect.bottom > other.top;
      return {
        inside:
          rect.left >= table.left &&
          rect.right <= table.right &&
          rect.top >= table.top &&
          rect.bottom <= table.bottom,
        overlaps: overlaps(discard) || overlaps(info),
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    expect(bounds).toEqual({ inside: true, overlaps: false, overflow: false });
  });
}

test("language redraws keep focus and activity open, then one UNO click fires once", async ({
  page,
}) => {
  const room = match(2, 1);
  room.game.vulnerable[0] = true;
  room.game.turn = 1;
  await room.mount(page);
  await page.locator(".activity summary").click();
  const language = page.locator("#language-select");
  await language.focus();
  for (const locale of ["en", "ja", "zh-CN"]) {
    await language.selectOption(locale);
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(language).toBeFocused();
    await expect(page.locator(".activity")).toHaveJSProperty("open", true);
  }

  await page.locator(".activity summary").click();
  const uno = page.locator("#uno");
  await uno.click();
  await expect.poll(() => room.view().unoNeeded).toBe(false);
  await expect(page.locator("#app")).toHaveAttribute(
    "data-revision",
    String(room.view().revision),
  );
  // Network deduplication alone could mask duplicate local click listeners.
  await expect(uno).toHaveAttribute("data-press-count", "1");
  await expect(uno).toBeFocused();
  expect(room.actions("uno")).toHaveLength(1);
});

test("an opponent's UNO invalidates an open color choice even when the same wild is still playable", async ({
  page,
  context,
}) => {
  const room = match();
  room.game.hands[0][0] = { id: "wild", kind: "wild6", color: null };
  room.game.hands[1] = [card("opponent")];
  room.game.vulnerable[1] = true;
  const opponent = await context.newPage();
  await room.mount(opponent, 1);
  await room.mount(page);
  const wild = page.locator('[data-card="wild"]');
  const colors = page.locator("#colors");
  await wild.click();
  await expect(colors).toBeVisible();
  await room.publish();
  await expect(colors).toBeVisible();

  await opponent.locator("#uno").click();
  await expect(colors).toBeHidden();
  await expect(wild).toBeEnabled();
  expect(room.actions("play")).toHaveLength(0);
  const revision = room.view().revision;
  await wild.click();
  await colors.locator('[data-color="blue"]').click();
  await expect.poll(() => room.view().color).toBe("blue");
  expect(room.actions("play").map(({ command }) => command)).toEqual([
    {
      type: "action",
      revision,
      action: { type: "play", cardId: "wild", color: "blue" },
    },
  ]);
});
