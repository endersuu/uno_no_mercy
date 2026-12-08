import { test, expect, type Page } from "@playwright/test";
import type { View } from "../../src/shared/types";
import { assertOpponentsFit } from "./lobby";

/** Observe the actual public transport; do not inject private game state. */
function observeViews(page: Page) {
  const received: View[] = [];
  const packet = (payload: string) => {
    for (const frame of payload.split("\x1e")) {
      if (!/^42\[/.test(frame)) continue;
      const data = JSON.parse(frame.slice(2));
      if (data[0] === "state") received.push(data[1]);
    }
  };
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => packet(String(payload)));
  });
  page.on("response", async (response) => {
    if (
      response.url().includes("/socket.io/") &&
      response.request().method() === "GET"
    ) {
      try {
        packet(await response.text());
      } catch {
        // Closing a browser context aborts outstanding polling responses.
      }
    }
  });
  return received;
}

test("six players prepare in the lobby, the host starts, and every table shows five private opponents", async ({
  browser,
}) => {
  const contexts = await Promise.all(
    Array.from({ length: 7 }, (_, i) =>
      browser.newContext({
        locale: "zh-CN",
        reducedMotion: "reduce",
        ...(i === 0
          ? {
              viewport: { width: 390, height: 844 },
              isMobile: true,
              hasTouch: true,
            }
          : {}),
      }),
    ),
  );
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const views = pages.map(observeViews);
  const errors: string[] = [];
  pages.forEach((page) =>
    page.on("pageerror", (error) => errors.push(error.message)),
  );
  const host = pages[0];
  try {
    await host.goto("/");
    await host.locator("#name").fill("房主甲");
    await host.getByRole("button", { name: "创建房间" }).click();
    await expect(host).toHaveURL(/room=/);
    await expect(host.locator("#start-game")).toBeDisabled();
    for (let i = 1; i < 6; i++) {
      await pages[i].goto(host.url());
      await pages[i].locator("#name").fill(`朋友${i}`);
      await pages[i].getByRole("button", { name: "加入房间" }).click();
      await expect(pages[i].locator(".waiting")).toBeVisible();
      await expect(pages[i].locator("#start-game")).toHaveCount(0);
    }
    await expect(host.locator(".lobby-player[data-player]")).toHaveCount(6);
    await expect(host.locator(".hand")).toHaveCount(0);
    await expect(host.locator("#start-game")).toBeDisabled();

    await pages[6].goto(host.url());
    await pages[6].getByRole("button", { name: "加入房间" }).click();
    await expect(pages[6].locator("#toast")).toContainText(/已满|6/);
    for (const [seat, page] of pages.slice(0, 6).entries()) {
      await page.locator("#ready").click();
      await expect(page.locator("#ready")).toContainText("取消准备");
      for (const viewer of pages.slice(0, 6))
        await expect(
          viewer.locator(`.lobby-player[data-player="${seat}"]`),
        ).toHaveClass(/is-ready/);
    }
    await expect(host.locator("#start-game")).toBeEnabled();
    await pages[5].locator("#ready").click();
    await expect(host.locator("#start-game")).toBeDisabled();
    await pages[5].locator("#ready").click();
    await expect(host.locator("#start-game")).toBeEnabled();
    await host.screenshot({
      path: "/tmp/uno-six-player-lobby.png",
      fullPage: true,
    });
    await host.locator("#start-game").click();

    for (const [seat, page] of pages.slice(0, 6).entries()) {
      await expect(page.locator(".hand .card")).toHaveCount(7);
      await expect(page.locator("#app")).toHaveAttribute(
        "data-animating",
        "false",
      );
      await expect(page.locator(".opponent[data-player]")).toHaveCount(5);
      await expect(
        page.locator(`.opponent[data-player="${seat}"]`),
      ).toHaveCount(0);
      for (let other = 0; other < 6; other++) {
        if (other === seat) continue;
        await expect(
          page.locator(`.opponent[data-player="${other}"]`),
        ).toContainText(other === 0 ? "房主甲" : `朋友${other}`);
      }
      await expect.poll(() => views[seat].at(-1)?.phase).toBe("playing");
    }
    const dealt = views.slice(0, 6).map((received) => received.at(-1)!);
    for (let seat = 0; seat < 6; seat++) {
      expect(dealt[seat].players).toHaveLength(6);
      expect(dealt[seat].hand).toHaveLength(7);
      const publicState = JSON.stringify(dealt[seat]);
      expect(publicState).not.toContain('"token"');
      for (let other = 0; other < 6; other++) {
        if (other === seat) continue;
        for (const card of dealt[other].hand)
          expect(publicState).not.toContain(card.id);
      }
    }
    expect(
      await host.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await host.screenshot({
      path: "/tmp/uno-six-player-mobile.png",
      fullPage: true,
    });
    await assertOpponentsFit(host);
    await host.setViewportSize({ width: 320, height: 568 });
    await expect(host.locator(".opponent[data-player]")).toHaveCount(5);
    await assertOpponentsFit(host);
    await host.screenshot({
      path: "/tmp/uno-six-player-mobile-320.png",
      fullPage: true,
    });

    // Leaving removes only that player; all remaining seats keep the same round.
    const roundId = dealt[0].roundId;
    await pages[5].locator("#leave-room").click();
    await pages[5].locator("#confirm-leave").click();
    await expect.poll(() => views[0].at(-1)?.players[5].eliminated).toBe(true);
    expect(views[0].at(-1)?.roundId).toBe(roundId);
    expect(views[0].at(-1)?.phase).toBe("playing");
    await expect(host.locator(".result")).toHaveCount(0);
    await expect(host.locator(".pause-banner")).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
