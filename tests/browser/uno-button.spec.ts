import { expect, test, type Page } from "@playwright/test";
import { Rooms } from "../../src/server/rooms";
import { failureReply, GameError } from "../../src/server/messages";
import type { Card, RoomAction } from "../../src/shared/types";
import { assertOpponentsFit, readyAndStart } from "./lobby";
import { mountView, type FixtureCommand } from "./view-fixture";

const card = (id: string, value = 3, color: Card["color"] = "red"): Card => ({
  id,
  kind: "number",
  color,
  value,
});
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
};

/** Use the actual room/rules implementation behind the test-only transport.
 * Only the initial deal is fixed; all commands, revisions and public views
 * thereafter come from production Rooms, without a production fixture endpoint.
 */
function match(playerCount = 2, ownCount = 2) {
  const rooms = new Rooms(() => {});
  const host = rooms.create("seat-0", "自己");
  for (let seat = 1; seat < playerCount; seat++)
    rooms.join(host.room, `seat-${seat}`, `对手${seat}的长昵称`);
  const room = rooms.rooms.get(host.room)!;
  for (let seat = 0; seat < playerCount; seat++)
    rooms.update(`seat-${seat}`, room.revision, { type: "ready", ready: true });
  rooms.update("seat-0", room.revision, { type: "start" });
  const game = room.game!;
  game.hands = Array.from({ length: playerCount }, (_, seat) =>
    Array.from({ length: seat === 0 ? ownCount : 3 }, (_, index) =>
      card(
        `seat-${seat}-card-${index}`,
        (index % 8) + 1,
        index ? "blue" : "red",
      ),
    ),
  );
  game.discard = [card("opening-card", 5)];
  game.color = "red";
  game.deck = Array.from({ length: 80 }, (_, index) =>
    card(`deck-${index}`, 8, "green"),
  );
  game.activity = [];
  const pages = new Map<number, Page>();
  const commands: { seat: number; command: FixtureCommand }[] = [];
  let before:
    ((seat: number, command: FixtureCommand) => Promise<void>) | undefined;
  let after:
    ((seat: number, command: FixtureCommand) => Promise<void>) | undefined;
  const view = (seat = 0) => structuredClone(rooms.view(room, seat));
  const publish = async () => {
    // Snapshot each public view before yielding: a concurrent UNO may advance
    // the room while a prior play's state is being delivered to another page.
    const deliveries = [...pages].map(([seat, page]) => ({
      page,
      state: view(seat),
    }));
    await Promise.all(
      deliveries.map(({ page, state }) =>
        page.evaluate(
          (state) => (window as any).__setViewportState(state),
          state,
        ),
      ),
    );
  };
  return {
    game,
    commands,
    view,
    publish,
    beforeCommand(callback: typeof before) {
      before = callback;
    },
    afterCommand(callback: typeof after) {
      after = callback;
    },
    async mount(page: Page, seat = 0) {
      await mountView(page, view(seat), undefined, async (_event, command) => {
        commands.push({ seat, command });
        try {
          await before?.(seat, command);
          if (command.type === "action" && command.action) {
            rooms.update(`seat-${seat}`, command.revision, command.action);
            await publish();
          }
          await after?.(seat, command);
          return { ok: true, room: host.room, token: `fixture-${seat}` };
        } catch (error) {
          return failureReply(error);
        }
      });
      pages.set(seat, page);
    },
    actions(type: RoomAction["type"]) {
      return commands.filter(({ command }) => command.action?.type === type);
    },
  };
}

async function settled(page: Page) {
  await expect(page.locator("#app")).toHaveAttribute("data-animating", "false");
}
async function noError(page: Page) {
  await expect(page.locator("#toast.show")).toHaveCount(0);
}

async function audioProbe(page: Page) {
  await page.addInitScript(() => {
    (window as any).__unoAudioStarts = 0;
    for (const prototype of [
      AudioBufferSourceNode.prototype,
      OscillatorNode.prototype,
    ]) {
      const start = prototype.start;
      prototype.start = function (...args: any[]) {
        (window as any).__unoAudioStarts++;
        return start.apply(this, args as [number]);
      };
    }
  });
}

test("UNO button real room uses local ordinary taps and sends a plain play over the public transport", async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: "zh-CN",
    reducedMotion: "reduce",
  });
  try {
    const [self, opponent] = await Promise.all([
      context.newPage(),
      context.newPage(),
    ]);
    const commands: FixtureCommand[] = [];
    const packet = (payload: string) => {
      for (const frame of payload.split("\x1e")) {
        if (!/^42\d*\[/.test(frame)) continue;
        const [event, command] = JSON.parse(frame.slice(frame.indexOf("[")));
        if (event === "command") commands.push(command);
      }
    };
    self.on("websocket", (socket) =>
      socket.on("framesent", ({ payload }) => packet(String(payload))),
    );
    self.on("request", (request) => {
      if (request.url().includes("/socket.io/") && request.method() === "POST")
        packet(request.postData() ?? "");
    });
    await self.goto("/");
    await self.getByRole("button", { name: "创建房间" }).click();
    await expect(self).toHaveURL(/room=/);
    await opponent.goto(self.url());
    await opponent.getByRole("button", { name: "加入房间" }).click();
    await readyAndStart([self, opponent]);
    await expect(self.locator(".hand .card")).toHaveCount(7);
    // The lobby also has animating=false. Wait for this deal before checking
    // which actions are enabled; UNO itself remains tappable during the deal.
    await settled(self);
    await expect(self.locator("#app")).not.toHaveClass(/is-pending/);
    await expect(self.locator("#auto-uno")).toHaveCount(0);
    await self.locator("#uno").click();
    await noError(self);
    expect(commands.some((command) => command.action?.type === "uno")).toBe(
      false,
    );
    if (!(await self.locator(".hand .card:enabled").count())) {
      await self.locator("#draw").click();
      await settled(self);
    }
    await self.locator(".hand .card:enabled").first().click();
    if (await self.locator("#colors").isVisible())
      await self.locator('#colors [data-color="blue"]').click();
    await expect
      .poll(
        () =>
          commands.filter((command) => command.action?.type === "play").length,
      )
      .toBe(1);
    expect(
      commands.find((command) => command.action?.type === "play")!.action,
    ).not.toHaveProperty("uno");
    await settled(self);
    await noError(self);
  } finally {
    await context.close();
  }
});

test("UNO button stays available and every ordinary tap gives local sound without reserving a future declaration", async ({
  page,
}) => {
  await audioProbe(page);
  const room = match();
  await room.mount(page);
  await expect(page.locator("#auto-uno, input[type=checkbox]")).toHaveCount(0);
  await expect(page.locator("#uno")).toBeEnabled();
  for (let tap = 1; tap <= 3; tap++) {
    const starts = await page.evaluate(() => (window as any).__unoAudioStarts);
    await page.locator("#uno").click();
    await expect(page.locator("#uno")).toHaveAttribute(
      "data-press-count",
      String(tap),
    );
    await expect
      .poll(() => page.evaluate(() => (window as any).__unoAudioStarts))
      .toBeGreaterThan(starts);
    await noError(page);
  }
  expect(room.commands).toEqual([]);
  await page.locator('[data-card="seat-0-card-0"]').click();
  await expect.poll(() => room.view().hand.length).toBe(1);
  await settled(page);
  expect(room.actions("uno")).toHaveLength(0);
  expect(room.view().unoNeeded).toBe(true);
  expect(room.view(1).canCatch).toBe(true);
  expect(room.actions("play")[0].command.action).not.toHaveProperty("uno");
});

test("UNO button manually clears one-card risk while waiting for an opponent and repeated taps declare only once", async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: "zh-CN",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  try {
    const [self, opponent] = await Promise.all([
      context.newPage(),
      context.newPage(),
    ]);
    const room = match();
    await room.mount(self);
    await room.mount(opponent, 1);
    await self.locator('[data-card="seat-0-card-0"]').click();
    await settled(self);
    await settled(opponent);
    await expect(opponent.locator("#catch")).toBeVisible();
    expect(room.view().turn).toBe(1);
    expect(room.view().unoNeeded).toBe(true);
    await expect(self.locator("#uno")).toBeEnabled();
    await self.screenshot({ path: "/tmp/uno-button-single-card.png" });
    await self.locator("#uno").evaluate((node: HTMLButtonElement) => {
      node.click();
      node.click();
      node.click();
    });
    await expect.poll(() => room.view().unoNeeded).toBe(false);
    await settled(self);
    await settled(opponent);
    await expect(opponent.locator("#catch")).toHaveCount(0);
    expect(room.view().event?.action).toBe("uno");
    expect(room.view().event?.declaredUno).toBe(true);
    expect(room.view().turn).toBe(1);
    expect(room.actions("uno")).toHaveLength(1);
    const revision = room.view().revision;
    await self.locator("#uno").click();
    await noError(self);
    expect(room.actions("uno")).toHaveLength(1);
    expect(room.view().revision).toBe(revision);
  } finally {
    await context.close();
  }
});

test("UNO button does not protect an unannounced player when an opponent catches first", async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: "zh-CN",
    reducedMotion: "reduce",
  });
  try {
    const [self, opponent] = await Promise.all([
      context.newPage(),
      context.newPage(),
    ]);
    const room = match();
    await room.mount(self);
    await room.mount(opponent, 1);
    await self.locator('[data-card="seat-0-card-0"]').click();
    await settled(opponent);
    await opponent.locator("#catch").click();
    await expect.poll(() => room.view().hand.length).toBe(3);
    await settled(self);
    await expect(self.locator("#uno")).toBeEnabled();
    await self.locator("#uno").click();
    await noError(self);
    expect(room.view().unoNeeded).toBe(false);
    expect(room.view().event?.action).toBe("catch");
    expect(room.view().event?.drawn).toEqual([2, 0]);
    expect(room.actions("uno")).toHaveLength(0);
  } finally {
    await context.close();
  }
});

for (const timing of [
  "before the play state arrives",
  "during flight before the play acknowledgement",
] as const) {
  test(`UNO button quick press ${timing} declares against the accepted play exactly once`, async ({
    page,
  }) => {
    const room = match();
    const gate = deferred();
    const accepted = deferred();
    if (timing === "before the play state arrives") {
      room.beforeCommand(async (_seat, command) => {
        if (command.action?.type === "play") await gate.promise;
      });
    } else {
      room.afterCommand(async (_seat, command) => {
        if (command.action?.type === "play") {
          accepted.resolve();
          await gate.promise;
        }
      });
    }
    await room.mount(page);
    try {
      await page.locator('[data-card="seat-0-card-0"]').click();
      await expect.poll(() => room.actions("play").length).toBe(1);
      if (timing === "during flight before the play acknowledgement") {
        await accepted.promise;
        await expect(page.locator("#app")).toHaveAttribute(
          "data-animating",
          "true",
        );
        // The visual hand is deliberately still old; the server view is already one card.
        await expect(page.locator(".hand .card")).toHaveCount(2);
      }
      await expect(page.locator("#uno")).toBeEnabled();
      await page.locator("#uno").evaluate((node: HTMLButtonElement) => {
        node.click();
        node.click();
        node.click();
      });
      if (timing === "before the play state arrives") {
        expect(room.actions("uno")).toHaveLength(0);
        gate.resolve();
      }
      await expect.poll(() => room.view().unoNeeded).toBe(false);
      await expect.poll(() => room.actions("uno").length).toBe(1);
      expect(room.actions("uno")[0].command.revision).toBe(
        room.actions("play")[0].command.revision + 1,
      );
      gate.resolve();
      await settled(page);
      await noError(page);
      expect(room.view().hand).toHaveLength(1);
      expect(room.view().event?.action).toBe("uno");
    } finally {
      gate.resolve();
    }
  });
}

test("UNO button pending manual press is discarded when the linked play is rejected", async ({
  page,
}) => {
  const room = match();
  const gate = deferred();
  room.beforeCommand(async (_seat, command) => {
    if (command.action?.type === "play") {
      await gate.promise;
      throw new Error("fixture rejects this play");
    }
  });
  await room.mount(page);
  try {
    await page.locator('[data-card="seat-0-card-0"]').click();
    await expect.poll(() => room.actions("play").length).toBe(1);
    await page.locator("#uno").click();
    gate.resolve();
    await expect(page.locator("#toast")).toContainText("请求失败");
    await expect(page.locator('[data-card="seat-0-card-0"]')).toBeEnabled();
    room.beforeCommand(undefined);
    await page.locator('[data-card="seat-0-card-0"]').click();
    await expect.poll(() => room.view().hand.length).toBe(1);
    await settled(page);
    expect(room.actions("uno")).toHaveLength(0);
    expect(room.view().unoNeeded).toBe(true);
  } finally {
    gate.resolve();
  }
});

test("UNO button pending play press cannot declare a later one-card window created by zero", async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: "zh-CN",
    reducedMotion: "reduce",
  });
  const allowPlay = deferred(),
    acknowledgePlay = deferred(),
    playPublished = deferred();
  try {
    const [self, opponent] = await Promise.all([
      context.newPage(),
      context.newPage(),
    ]);
    const room = match();
    room.game.hands[1] = [
      card("rotate-zero", 0),
      card("received-after-zero", 6, "blue"),
    ];
    room.beforeCommand(async (seat, command) => {
      if (seat === 0 && command.action?.type === "play")
        await allowPlay.promise;
    });
    room.afterCommand(async (seat, command) => {
      if (seat === 0 && command.action?.type === "play") {
        playPublished.resolve();
        await acknowledgePlay.promise;
      }
    });
    await room.mount(self);
    await room.mount(opponent, 1);
    await self.locator('[data-card="seat-0-card-0"]').click();
    await expect.poll(() => room.actions("play").length).toBe(1);
    await self.locator("#uno").click();
    allowPlay.resolve();
    await playPublished.promise;
    await settled(opponent);
    expect(room.view().unoNeeded).toBe(true);
    expect(room.actions("uno")).toHaveLength(0);
    await opponent.locator('[data-card="rotate-zero"]').click();
    await expect.poll(() => room.view().hand[0].id).toBe("received-after-zero");
    expect(room.view().unoNeeded).toBe(true);
    acknowledgePlay.resolve();
    await expect(self.locator("#app")).not.toHaveClass(/is-pending/);
    await settled(self);
    expect(room.actions("uno")).toHaveLength(0);
    expect(room.view().unoNeeded).toBe(true);
    await noError(self);
  } finally {
    allowPlay.resolve();
    acknowledgePlay.resolve();
    await context.close();
  }
});

test("UNO button a rejected declaration can be retried by a new manual press at the same revision", async ({
  page,
}) => {
  const room = match(2, 1);
  room.game.vulnerable[0] = true;
  room.game.turn = 1;
  room.beforeCommand(async (_seat, command) => {
    if (command.action?.type === "uno" && room.actions("uno").length === 1)
      throw new GameError(
        "server.error.rateLimited",
        "操作太频繁，请稍后再试。",
      );
  });
  await room.mount(page);
  const revision = room.view().revision;
  await page.locator("#uno").click();
  await expect.poll(() => room.actions("uno").length).toBe(1);
  expect(room.view().revision).toBe(revision);
  expect(room.view().unoNeeded).toBe(true);
  await expect(page.locator("#toast.show")).toContainText("操作太频繁");
  await page.locator("#uno").click();
  await expect.poll(() => room.actions("uno").length).toBe(2);
  await expect.poll(() => room.view().unoNeeded).toBe(false);
  expect(room.actions("uno").map(({ command }) => command.revision)).toEqual([
    revision,
    revision,
  ]);
  await settled(page);
  await expect(page.locator("#toast")).not.toContainText("只剩一张");
});

for (const mode of [
  "number",
  "wild color",
  "seven target",
  "discard all",
] as const) {
  test(`UNO button ${mode} play sends no automatic UNO field`, async ({
    page,
  }) => {
    const room = match(mode === "seven target" ? 3 : 2, 3);
    const played: Card =
      mode === "wild color"
        ? { id: "played", kind: "wild6", color: null }
        : mode === "discard all"
          ? { id: "played", kind: "discardAll", color: "red" }
          : card("played", mode === "seven target" ? 7 : 3);
    room.game.hands[0][0] = played;
    await room.mount(page);
    await expect(page.locator("#auto-uno")).toHaveCount(0);
    await page.locator('[data-card="played"]').click();
    if (mode === "wild color")
      await page.locator('#colors [data-color="blue"]').click();
    if (mode === "seven target")
      await page.locator('#targets [data-target="2"]').click();
    await expect.poll(() => room.actions("play").length).toBe(1);
    expect(room.actions("play")[0].command.action).not.toHaveProperty("uno");
    await settled(page);
    expect(room.view().event?.declaredUno).toBe(false);
    expect(room.actions("uno")).toHaveLength(0);
  });
}

for (const viewport of [
  { width: 375, height: 667 },
  { width: 390, height: 844 },
]) {
  for (const players of [2, 6]) {
    test(`UNO button mobile tap feedback and ${players}-player board remain unobstructed at ${viewport.width}x${viewport.height}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        locale: "zh-CN",
        viewport,
        isMobile: true,
        hasTouch: true,
      });
      try {
        const page = await context.newPage();
        const room = match(players, 24);
        await room.mount(page);
        await expect(page.locator("#uno")).toBeEnabled();
        await expect(page.locator("#auto-uno")).toHaveCount(0);
        await assertOpponentsFit(page);
        const geometry = await page.locator("#uno").evaluate((button) => {
          const rect = button.getBoundingClientRect();
          const overlaps = (other: DOMRect) =>
            Math.min(rect.right, other.right) -
              Math.max(rect.left, other.left) >
              1 &&
            Math.min(rect.bottom, other.bottom) -
              Math.max(rect.top, other.top) >
              1;
          const obstacles = [
            ".hand",
            ".table",
            "#draw",
            "#catch",
            ".hand-navigation",
          ].filter((selector) =>
            [...document.querySelectorAll(selector)].some((node) =>
              overlaps(node.getBoundingClientRect()),
            ),
          );
          const hit = document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          );
          return {
            obstacles,
            hit: !!hit && button.contains(hit),
            width: rect.width,
            height: rect.height,
            visible:
              rect.left >= 0 &&
              rect.right <= innerWidth + 1 &&
              rect.top >= 0 &&
              rect.bottom <= innerHeight + 1,
            documentFits: document.documentElement.scrollWidth <= innerWidth,
          };
        });
        expect(geometry).toMatchObject({
          obstacles: [],
          hit: true,
          visible: true,
          documentFits: true,
        });
        expect(geometry.width).toBeGreaterThanOrEqual(64);
        expect(geometry.height).toBeGreaterThanOrEqual(44);
        const before = await page
          .locator("#uno .uno-cap")
          .evaluate((node) => getComputedStyle(node).transform);
        await page.locator("#uno").tap();
        await expect(page.locator("#uno")).toHaveClass(/is-pressed/);
        await expect(page.locator("#uno")).toHaveAttribute(
          "data-press-count",
          "1",
        );
        await expect
          .poll(() =>
            page
              .locator("#uno .uno-cap")
              .evaluate((node) => getComputedStyle(node).transform),
          )
          .not.toBe(before);
        await expect(page.locator("#uno")).not.toHaveClass(/is-pressed/);
        await expect
          .poll(() =>
            page
              .locator("#uno .uno-cap")
              .evaluate((node) => getComputedStyle(node).transform),
          )
          .toBe(before);
        expect(room.commands).toEqual([]);
        const path =
          viewport.width === 390 && players === 6
            ? "/tmp/uno-button-mobile.png"
            : `/tmp/uno-button-mobile-${viewport.width}-${players}p.png`;
        await page.screenshot({ path });
        await noError(page);
      } finally {
        await context.close();
      }
    });
  }
}
