import { expect, type Page } from "@playwright/test";

/** Exercise the real lobby instead of assuming that the second join deals. */
export async function readyAndStart(players: Page[]) {
  // The join button's click resolves before its state broadcast. Wait until
  // every client knows the roster before a join can reset an early ready vote.
  for (const page of players) {
    await expect(page.locator(".waiting")).toBeVisible();
    await expect(page.locator(".lobby-player[data-player]")).toHaveCount(
      players.length,
    );
  }
  for (const [seat, page] of players.entries()) {
    if ((await page.locator("#ready").getAttribute("aria-pressed")) !== "true")
      await page.locator("#ready").click();
    await expect(page.locator("#ready")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Each vote increments the room revision. The next player must receive it
    // before submitting their own action, or that action is correctly rejected.
    for (const viewer of players)
      await expect(
        viewer.locator(`.lobby-player[data-player="${seat}"]`),
      ).toHaveClass(/is-ready/);
  }
  await expect(players[0].locator("#start-game")).toBeEnabled();
  await players[0].locator("#start-game").click();
}

/** Cards can overflow a grid without making the document itself wider. */
export async function assertOpponentsFit(page: Page) {
  const problems = await page.evaluate(() => {
    const issues: string[] = [];
    const area = document.querySelector(".opponents")!.getBoundingClientRect();
    const table = document.querySelector(".table")!.getBoundingClientRect();
    const players = [
      ...document.querySelectorAll<HTMLElement>(".opponent[data-player]"),
    ].map((node) => ({
      seat: node.dataset.player,
      rect: node.getBoundingClientRect(),
    }));
    const overlaps = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const inside = (a: DOMRect, b: DOMRect) =>
      a.left >= b.left - 1 &&
      a.right <= b.right + 1 &&
      a.top >= b.top - 1 &&
      a.bottom <= b.bottom + 1;
    for (const { seat, rect } of players) {
      if (!inside(rect, area))
        issues.push(`seat ${seat} leaves opponents area`);
      if (!inside(rect, table)) issues.push(`seat ${seat} leaves table`);
      if (
        rect.left < -1 ||
        rect.right > innerWidth + 1 ||
        rect.top < -1 ||
        rect.bottom > innerHeight + 1
      )
        issues.push(`seat ${seat} leaves viewport`);
      for (const selector of [
        ".action-receipt",
        ".hand-section",
        ".table-center",
      ]) {
        const other = document.querySelector(selector)?.getBoundingClientRect();
        if (other && overlaps(rect, other))
          issues.push(`seat ${seat} overlaps ${selector}`);
      }
    }
    for (let a = 0; a < players.length; a++)
      for (let b = a + 1; b < players.length; b++)
        if (overlaps(players[a].rect, players[b].rect))
          issues.push(
            `seats ${players[a].seat} and ${players[b].seat} overlap`,
          );
    return issues;
  });
  expect(problems).toEqual([]);
}
