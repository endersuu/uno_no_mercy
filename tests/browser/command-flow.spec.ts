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
});
