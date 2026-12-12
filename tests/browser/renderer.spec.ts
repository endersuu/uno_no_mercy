import { expect, test } from "@playwright/test";
import { card, match } from "./room-fixture";

test.use({ reducedMotion: "reduce" });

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
