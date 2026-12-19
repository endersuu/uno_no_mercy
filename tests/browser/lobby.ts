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
    // On a ring the player's own seat (or watched seat) has no data-player.
    const ring = !!document.querySelector(".ring-seat");
    const pieces = [
      ...document.querySelectorAll<HTMLElement>(
        ring ? ".ring-seat, .seat-arrow" : ".opponent[data-player]",
      ),
    ].map((node, index) => ({
      label: node.classList.contains("seat-arrow")
        ? `arrow ${index}`
        : `seat ${node.dataset.seat ?? node.dataset.player}`,
      rect: node.getBoundingClientRect(),
    }));
    const obstacles = [
      ".action-receipt",
      ".hand-section",
      ".table-center",
      ...(ring ? [".draw-pile", ".discard .card", ".draw-pile-count"] : []),
    ].map((selector) => ({
      selector,
      rect: document.querySelector(selector)?.getBoundingClientRect(),
    }));
    const overlaps = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const inside = (a: DOMRect, b: DOMRect) =>
      a.left >= b.left - 1 &&
      a.right <= b.right + 1 &&
      a.top >= b.top - 1 &&
      a.bottom <= b.bottom + 1;
    for (const { label, rect } of pieces) {
      if (!rect.width || !rect.height) issues.push(`${label} has no size`);
      if (!inside(rect, area)) issues.push(`${label} leaves opponents area`);
      if (!inside(rect, table)) issues.push(`${label} leaves table`);
      if (
        rect.left < -1 ||
        rect.right > innerWidth + 1 ||
        rect.top < -1 ||
        rect.bottom > innerHeight + 1
      )
        issues.push(`${label} leaves viewport`);
      for (const { selector, rect: other } of obstacles) {
        if (other && overlaps(rect, other))
          issues.push(`${label} overlaps ${selector}`);
      }
    }
    for (let a = 0; a < pieces.length; a++)
      for (let b = a + 1; b < pieces.length; b++)
        if (overlaps(pieces[a].rect, pieces[b].rect))
          issues.push(`${pieces[a].label} and ${pieces[b].label} overlap`);
    return issues;
  });
  expect(problems).toEqual([]);
}
