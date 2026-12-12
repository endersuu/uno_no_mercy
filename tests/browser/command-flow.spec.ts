import { expect, test } from "@playwright/test";
import { card, deferred, match } from "./room-fixture";

test("a published play updates the hand but ordinary actions wait for its ACK", async ({
  page,
}) => {
  const room = match();
  // A skip leaves the same player on turn with another legal card. Only the
  // outstanding request can keep that card disabled once the flight settles.
  room.game.hands[0] = [
    { id: "skip", kind: "skip", color: "red" },
    card("next"),
  ];
  const ack = deferred();
  room.afterCommand(() => ack.promise);
  await room.mount(page);
  const app = page.locator("#app");
  const next = page.locator('[data-card="next"]');
  try {
    await page.locator('[data-card="skip"]').click();
    await expect(page.locator(".hand .card")).toHaveCount(1);
    await expect(app).toHaveAttribute("data-animating", "false");
    await expect(app).toHaveAttribute(
      "data-revision",
      String(room.view().revision),
    );
    await expect(app).toHaveClass(/is-pending/);
    await expect(next).toBeDisabled();
    ack.resolve();
    await expect(app).not.toHaveClass(/is-pending/);
    await expect(next).toBeEnabled();
    expect(room.actions("play")).toHaveLength(1);
  } finally {
    ack.resolve();
  }
});

test("losing the ACK after an accepted play restores the seat without replaying the play", async ({
  page,
}) => {
  const room = match();
  room.afterCommand(async (seat, command) => {
    if (command.action?.type === "play") {
      room.disconnect(seat);
      throw new Error("ACK lost after state delivery");
    }
  });
  await room.mount(page);
  await page.evaluate(({ room, token }) => {
    history.replaceState(null, "", `/?room=${room}`);
    sessionStorage.setItem(`uno-token-${room}`, token);
  }, room.host);

  await page.locator('[data-card="seat-0-card-0"]').click();
  await expect
    .poll(
      () =>
        room.commands.find(({ command }) => command.type === "join")?.command,
    )
    .toMatchObject(room.host);
  const app = page.locator("#app");
  await expect(app).not.toHaveClass(/is-pending/);
  await expect(app).toHaveAttribute(
    "data-revision",
    String(room.view().revision),
  );
  await expect(page.locator(".hand .card")).toHaveCount(1);
  await expect(page.locator(".hand .card")).toHaveAttribute(
    "data-card",
    "seat-0-card-1",
  );
  expect(room.commands.map(({ command }) => command.type)).toEqual([
    "action",
    "join",
  ]);
  expect(room.view().players[0].connected).toBe(true);
  expect(room.view().event?.action).toBe("play");

  // The join ACK must unlock UNO without waiting for another state push.
  await expect(page.locator("#uno")).toHaveAttribute("data-needed", "true");
  const restored = room.view();
  const deliveries = await page.evaluate(
    (state) => (window as any).__setViewportState(state),
    restored,
  );
  expect(deliveries).toBe(1);
  await page.locator("#uno").click();
  await expect.poll(() => room.view().unoNeeded).toBe(false);
  expect(room.actions("uno").map(({ command }) => command.revision)).toEqual([
    restored.revision,
  ]);
});

test("a pending debug export keeps its longer timeout without blocking play or UNO", async ({
  page,
}) => {
  const room = match();
  const exportAck = deferred();
  room.afterCommand(async (_seat, command) => {
    if (command.type === "debug-export") await exportAck.promise;
  });
  await room.mount(page);
  try {
    await page.locator(".activity summary").click();
    await page.locator("#export-debug").click();
    await expect(page.locator("#export-debug")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await page.locator(".activity summary").click();
    await page.locator('[data-card="seat-0-card-0"]').click();
    await expect(page.locator("#uno")).toHaveAttribute("data-needed", "true");
    await page.locator("#uno").click();
    await expect.poll(() => room.view().event?.action).toBe("uno");
    expect(
      await page.evaluate(() => (window as any).__viewportRequests),
    ).toEqual([
      { name: "command", kind: "debug-export", timeoutMs: 20_000 },
      { name: "command", kind: "play", timeoutMs: 6000 },
      { name: "command", kind: "uno", timeoutMs: 6000 },
    ]);
  } finally {
    exportAck.resolve();
  }
});

test("a debug export timeout allows retry without reconnecting", async ({
  page,
}) => {
  const room = match();
  room.afterCommand(async (_seat, command) => {
    if (command.type === "debug-export")
      throw new Error("operation has timed out");
  });
  await room.mount(page);
  await page.locator(".activity summary").click();
  const button = page.locator("#export-debug");
  await button.click();
  await expect(page.locator("#toast")).toContainText("导出未完成");
  await expect(button).toBeEnabled();
  await expect(page.locator("#debug-round")).toBeEnabled();

  room.afterCommand(undefined);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button.click(),
  ]);
  expect(await download.failure()).toBeNull();
  expect(await page.evaluate(() => (window as any).__viewportEvents)).toEqual([
    "connect",
    "ack:debug-export",
  ]);
  expect(room.commands.map(({ command }) => command.type)).toEqual([
    "debug-export",
    "debug-export",
  ]);
});

test("a successful export delivered after leaving the room is ignored", async ({
  page,
}) => {
  const room = match();
  const ack = deferred();
  room.afterCommand(async (_seat, command) => {
    if (command.type === "debug-export") await ack.promise;
  });
  const downloads: string[] = [];
  page.on("download", (download) =>
    downloads.push(download.suggestedFilename()),
  );
  await room.mount(page);
  try {
    await page.locator(".activity summary").click();
    await page.locator("#export-debug").click();
    await expect(page.locator("#export-debug")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await page.locator("#leave-room").click();
    await page.locator("#confirm-leave").click();
    await expect(page.locator("#entry")).toBeVisible();
  } finally {
    ack.resolve();
  }
  // Observe the old success in the browser before checking for side effects.
  await expect
    .poll(() => page.evaluate(() => (window as any).__viewportEvents))
    .toEqual(["connect", "ack:leave", "ack:debug-export"]);
  await expect(page.locator("#toast")).toBeEmpty();
  await expect(page.locator("a[download]")).toHaveCount(0);
  expect(downloads).toEqual([]);
});
