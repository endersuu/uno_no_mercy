import { mountView } from "./view-fixture";
import { readyAndStart, assertOpponentsFit } from "./lobby";
import { test, expect, type Browser, type Page } from "@playwright/test";
import type { ActivityEntry, Card, View } from "../../src/shared/types";

const screens = [
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
  { width: 375, height: 667 },
  { width: 320, height: 568 },
  { width: 844, height: 390 },
  { width: 667, height: 375 },
];

async function settled(page: Page) {
  await expect(page.locator("#app")).toHaveAttribute("data-animating", "false");
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    );
  });
}
async function assertBoardFits(page: Page) {
  await settled(page);
  const metrics = await page.evaluate(async () => {
    // A rotation updates the viewport CSS first, then the hand's ResizeObserver.
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const viewport = { width: innerWidth, height: innerHeight };
    const problems: string[] = [];
    const selectors = [
      ".turn-banner",
      ".discard .card",
      ".opponent",
      ".table-info",
      ".hand-heading",
      ".play-controls > .button-row",
      ".play-controls .penalty-label",
      ".play-controls .penalty-outcome",
      "#pause",
      "#draw",
      "#uno",
      "#challenge",
      "#catch",
      ".hand .card",
      ".hand .uno-action-label",
      "#resume",
      "#rematch",
      "#start-game",
    ];
    const handNode = document.querySelector<HTMLElement>(".hand")!;
    const hand = handNode.getBoundingClientRect();
    const portrait = matchMedia(
      "(max-width: 650px) and (orientation: portrait)",
    ).matches;
    const cards = [...handNode.querySelectorAll<HTMLElement>("[data-card]")];
    const total = Number(
      document.querySelector(".hand-heading h3 > span")!.textContent,
    );
    if (total <= 30 && cards.length !== total)
      problems.push(`only ${cards.length} of ${total} cards rendered`);
    if (
      handNode.scrollWidth > handNode.clientWidth + 1 ||
      handNode.scrollHeight > handNode.clientHeight + 1 ||
      handNode.scrollTop !== 0 ||
      handNode.scrollLeft !== 0
    )
      problems.push(
        `hand needs scrolling: ${handNode.scrollWidth}×${handNode.scrollHeight} in ${handNode.clientWidth}×${handNode.clientHeight}`,
      );

    // Keep the original readability threshold wherever the space permits it.
    // On compact screens prioritize complete, non-overlapping card faces.
    const regularWidth = portrait ? 44 : 53;
    const handStyle = getComputedStyle(handNode);
    const slots = (extent: number, gap: number, size: number) =>
      Math.floor((extent + gap) / (size + gap));
    const columns = slots(
      handNode.clientWidth -
        parseFloat(handStyle.paddingLeft) -
        parseFloat(handStyle.paddingRight),
      parseFloat(handStyle.columnGap),
      regularWidth,
    );
    const rows = slots(
      handNode.clientHeight -
        parseFloat(handStyle.paddingTop) -
        parseFloat(handStyle.paddingBottom),
      parseFloat(handStyle.rowGap),
      regularWidth * 1.5,
    );
    const minWidth = columns * rows >= cards.length ? regularWidth : 24;
    const faces = cards.map((card) => card.getBoundingClientRect());
    for (const [i, a] of faces.entries()) {
      for (let j = 0; j < i; j++) {
        const b = faces[j];
        if (
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
        )
          problems.push(`cards ${i} and ${j} overlap`);
      }
    }
    const table = document.querySelector(".table")!.getBoundingClientRect();
    for (const selector of selectors) {
      for (const node of document.querySelectorAll<HTMLElement>(selector)) {
        const style = getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        // Dense hands can omit the secondary caption. Their SVG artwork,
        // accessible name and hit target still have to pass the checks below.
        if (node.matches(".hand .uno-action-label") && style.display === "none")
          continue;
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          !rect.width ||
          !rect.height
        ) {
          problems.push(`${selector} is hidden`);
          continue;
        }
        if (
          rect.left < -1 ||
          rect.right > viewport.width + 1 ||
          rect.top < -1 ||
          rect.bottom > viewport.height + 1
        )
          problems.push(
            `${selector} leaves viewport: ${JSON.stringify(rect.toJSON())}`,
          );
        if (
          node.matches(".discard .card") &&
          (rect.left < table.left - 1 ||
            rect.top < table.top - 1 ||
            rect.right > table.right + 1 ||
            rect.bottom > table.bottom + 1)
        )
          problems.push(
            `discard is clipped by table: ${JSON.stringify(rect.toJSON())}`,
          );
        if (
          node.matches(".hand .uno-action-label") &&
          (rect.left < hand.left - 1 ||
            rect.right > hand.right + 1 ||
            rect.top < hand.top - 1 ||
            rect.bottom > hand.bottom + 1)
        )
          problems.push(
            `card caption is clipped by hand area: ${JSON.stringify(rect.toJSON())}`,
          );
        if (node.matches(".hand .card")) {
          if (!node.getAttribute("aria-label")?.trim())
            problems.push(`card ${node.dataset.card} has no accessible name`);
          const art = node.querySelector<SVGSVGElement>(".card-art");
          if (!art) problems.push(`card ${node.dataset.card} has no SVG face`);
          else {
            const artRect = art.getBoundingClientRect();
            const artStyle = getComputedStyle(art);
            for (const [part, partStyle] of [
              ["button", style],
              ["SVG", artStyle],
            ] as const) {
              if (
                partStyle.display === "none" ||
                partStyle.visibility !== "visible" ||
                Number(partStyle.opacity) <= 0 ||
                [
                  ...partStyle.filter.matchAll(
                    /(?:opacity|brightness)\(([^)]+)\)/g,
                  ),
                ].some(([, value]) => Number.parseFloat(value) === 0)
              )
                problems.push(`card ${node.dataset.card} ${part} is invisible`);
            }
            if (
              artRect.width <= 0 ||
              artRect.height <= 0 ||
              Math.abs(artRect.width - rect.width) > 1 ||
              Math.abs(artRect.height - rect.height) > 1 ||
              Math.abs(artRect.left - rect.left) > 1 ||
              Math.abs(artRect.top - rect.top) > 1
            )
              problems.push(
                `card ${node.dataset.card} SVG does not fill its button: ${JSON.stringify({ card: rect.toJSON(), svg: artRect.toJSON() })}`,
              );
          }
          if (rect.width < minWidth || rect.height < Math.floor(minWidth * 1.5))
            problems.push(`card is too small: ${rect.width}x${rect.height}`);
          if (
            rect.left < hand.left - 1 ||
            rect.right > hand.right + 1 ||
            rect.top < hand.top - 1 ||
            rect.bottom > hand.bottom + 1
          )
            problems.push(
              `card is clipped by hand area: ${JSON.stringify(rect.toJSON())}`,
            );
          const hit = document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          );
          if (!hit || !node.contains(hit))
            problems.push(`card ${node.dataset.card} is covered`);
        }
      }
    }
    const banner = document
      .querySelector(".turn-banner")!
      .getBoundingClientRect();
    for (const node of document.querySelectorAll<HTMLElement>(
      ".turn-banner b, .turn-banner p",
    )) {
      if (getComputedStyle(node).display === "none") continue;
      const rect = node.getBoundingClientRect();
      if (
        rect.left < banner.left - 1 ||
        rect.top < banner.top - 1 ||
        rect.right > banner.right + 1 ||
        rect.bottom > banner.bottom + 1
      )
        problems.push(
          `turn message leaves its banner: ${JSON.stringify(rect.toJSON())}`,
        );
    }
    return {
      problems,
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      viewport,
      scrollX,
      scrollY,
    };
  });
  expect(metrics.problems).toEqual([]);
  expect(metrics.width).toBeLessThanOrEqual(metrics.viewport.width + 1);
  expect(metrics.height).toBeLessThanOrEqual(metrics.viewport.height + 1);
  // Browsers may retain a subpixel-rounding scroll offset when entering the table.
  expect(Math.abs(metrics.scrollX)).toBeLessThanOrEqual(1);
  expect(Math.abs(metrics.scrollY)).toBeLessThanOrEqual(1);
}
/** Check one frame before any click, paging or browser auto-scroll can expose a hidden card. */
async function visibleHandIds(page: Page) {
  await expect(page.locator(".hand-navigation")).toBeHidden();
  await assertBoardFits(page);
  return new Set(
    await page
      .locator(".hand [data-card]")
      .evaluateAll((cards) =>
        cards.map((node) => node.getAttribute("data-card")!),
      ),
  );
}

async function assertControlsFit(page: Page) {
  const blocked = await page.evaluate(() => {
    const hand = document.querySelector(".hand")!.getBoundingClientRect();
    return [
      ...document.querySelectorAll<HTMLButtonElement>(
        "#uno, #draw, #challenge, #catch, #rematch, #start-game, #pause",
      ),
    ].flatMap((button) => {
      const rect = button.getBoundingClientRect();
      if (!rect.width || !rect.height) return [button.id];
      const hit = document.elementFromPoint(
        rect.x + rect.width / 2,
        rect.y + rect.height / 2,
      );
      const overlapsHand =
        Math.min(rect.right, hand.right) - Math.max(rect.left, hand.left) > 1 &&
        Math.min(rect.bottom, hand.bottom) - Math.max(rect.top, hand.top) > 1;
      return !hit || !button.contains(hit) || overlapsHand ? [button.id] : [];
    });
  });
  expect(blocked).toEqual([]);
}
async function pair(
  browser: Browser,
  viewport: { width: number; height: number },
) {
  const ca = await browser.newContext({ locale: "zh-CN", viewport });
  const cb = await browser.newContext({ locale: "zh-CN", viewport });
  const a = await ca.newPage(),
    b = await cb.newPage();
  await a.goto("/");
  await a.getByRole("button", { name: "创建房间" }).click();
  await expect(a.locator(".waiting")).toBeVisible();
  await expect(a).toHaveURL(/room=/);
  await b.goto(a.url());
  await b.getByRole("button", { name: "加入房间" }).click();
  await readyAndStart([a, b]);
  await expect(a.locator(".game")).toBeVisible();
  await expect(b.locator(".game")).toBeVisible();
  await settled(a);
  await settled(b);
  return { a, b, ca, cb };
}
for (const viewport of screens) {
  test(`real game fits ${viewport.width}x${viewport.height}, including pause controls`, async ({
    browser,
  }) => {
    const { a, b, ca, cb } = await pair(browser, viewport);
    try {
      if (viewport.width === 375 || viewport.width === 390) {
        await expect(a.locator(".hand .card")).toHaveCount(7);
        await expect(b.locator(".hand .card")).toHaveCount(7);
      }
      expect((await visibleHandIds(a)).size).toBe(7);
      expect((await visibleHandIds(b)).size).toBe(7);
      await a.locator("#pause").click();
      await expect(a.locator("#rules")).toBeVisible();
      await a.locator("#close-rules").click();
      await expect(a.locator("#resume")).toBeVisible();
      await assertBoardFits(a);
      await assertBoardFits(b);
      await a.locator("#resume").click();
      await expect(a.locator(".pause-banner")).toHaveCount(0);
      await assertBoardFits(a);
      await a.screenshot({
        path: `/tmp/uno-fit-${viewport.width}x${viewport.height}.png`,
      });
    } finally {
      await ca.close();
      await cb.close();
    }
  });
}

for (const viewport of [
  { width: 393, height: 852 },
  { width: 402, height: 874 },
  { width: 430, height: 932 },
  { width: 440, height: 956 },
]) {
  test(`portrait ${viewport.width}x${viewport.height} displays 24–30 cards together without paging or scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    for (const count of [24, 25, 30]) {
      const view = denseSnapshot(count);
      if (count >= 25)
        Object.assign(view, {
          phase: "finished",
          winner: 1,
          playable: [],
          canCatch: false,
          challenge: false,
          reason: "手牌达到 25 张，本局结束。",
        });
      await denseGame(page, view);
      await expect(page.locator(".hand [data-card]")).toHaveCount(count);
      await expect(page.locator(".hand-navigation")).toBeHidden();
      const hand = await page.locator(".hand").evaluate((node) => ({
        height: node.clientHeight,
        content: node.scrollHeight,
      }));
      expect(hand.content).toBeLessThanOrEqual(hand.height + 1);
      expect((await visibleHandIds(page)).size).toBe(count);
      await page.screenshot({
        path: `/tmp/uno-portrait-${viewport.width}x${viewport.height}-${count}.png`,
      });
    }
  });
}

for (const viewport of [
  { width: 393, height: 650 },
  { width: 402, height: 700 },
  { width: 440, height: 740 },
]) {
  test(`portrait browser controls at ${viewport.width}x${viewport.height} leave all 30 cards visible without scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await denseGame(page, denseSnapshot(30));
    await expect(page.locator(".hand [data-card]")).toHaveCount(30);
    await expect(page.locator(".hand-navigation")).toBeHidden();
    await assertControlsFit(page);
    expect((await visibleHandIds(page)).size).toBe(30);
    await page.screenshot({
      path: `/tmp/uno-portrait-${viewport.width}x${viewport.height}-30.png`,
    });
  });
}

test("portrait safe-area padding keeps 24 and 30 cards and their controls reachable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 402, height: 874 });
  // Desktop browser engines do not expose an iPhone's safe-area env values.
  // Substitute conservative Dynamic Island/home-indicator insets in the same CSS.
  const safeArea = { top: 62, bottom: 34 };
  for (const count of [24, 30]) {
    const view = denseSnapshot(count);
    if (count === 30)
      Object.assign(view, {
        phase: "finished",
        winner: 1,
        playable: [],
        canCatch: false,
        challenge: false,
        reason: "手牌达到 25 张，本局结束。",
      });
    await denseGame(page, view, safeArea);
    await expect(page.locator(".hand [data-card]")).toHaveCount(count);
    await expect(page.locator(".hand-navigation")).toBeHidden();
    const bounds = await page.evaluate(() => {
      const style = getComputedStyle(document.body);
      const controls = Array.from(
        document.querySelectorAll<HTMLElement>(
          "#pause, #draw, #challenge, #catch, #rematch, #uno, .play-controls",
        ),
      ).map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          id: node.id || node.className,
          top: rect.top,
          bottom: rect.bottom,
        };
      });
      return {
        top: style.paddingTop,
        bottom: style.paddingBottom,
        controls,
      };
    });
    expect(bounds.top).toBe("62px");
    expect(bounds.bottom).toBe("34px");
    await assertControlsFit(page);
    for (const control of bounds.controls) {
      expect(control.top, control.id).toBeGreaterThanOrEqual(safeArea.top);
      expect(control.bottom, control.id).toBeLessThanOrEqual(
        874 - safeArea.bottom,
      );
    }
    expect((await visibleHandIds(page)).size).toBe(count);
    await assertBoardFits(page);
    await page.screenshot({ path: `/tmp/uno-safe-area-402x874-${count}.png` });
  }
});

test("phone portrait can play the last card without scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const view = denseSnapshot(24);
  const id = view.hand.at(-1)!.id;
  view.playable = [id];
  await denseGame(page, view);
  await expect(page.locator(".hand [data-card]")).toHaveCount(24);
  await expect(page.locator(".hand-navigation")).toBeHidden();
  const card = page.locator(`.hand [data-card="${id}"]`);
  await assertBoardFits(page);
  await card.click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__viewportCommands
          .filter((command: any) => command.action?.type === "play")
          .map((command: any) => command.action.cardId),
      ),
    )
    .toEqual([id]);
});

test("Safari-style visual viewport changes resize the board while pinch zoom keeps the layout stable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await denseGame(page);
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, "height", {
      configurable: true,
      get: () => 650,
    });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue(
          "--game-viewport-height",
        ),
      ),
    )
    .toBe("650px");
  await expect(page.locator(".hand [data-card]")).toHaveCount(24);
  const bottom = await page
    .locator(".play-controls")
    .evaluate((node) => node.getBoundingClientRect().bottom);
  expect(bottom).toBeLessThanOrEqual(650);
  expect((await visibleHandIds(page)).size).toBe(24);
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, "scale", {
      configurable: true,
      get: () => 2,
    });
    Object.defineProperty(visualViewport, "height", {
      configurable: true,
      get: () => 325,
    });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  expect(
    await page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--game-viewport-height"),
    ),
  ).toBe("650px");
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, "scale", {
      configurable: true,
      get: () => 1,
    });
    Object.defineProperty(visualViewport, "height", {
      configurable: true,
      get: () => 852,
    });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.documentElement.style.getPropertyValue(
          "--game-viewport-height",
        ),
      ),
    )
    .toBe("852px");
  await assertBoardFits(page);
});

test("phone rules keep their close button available while the rules content scrolls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 650 });
  await denseGame(page);
  await page.locator("#pause").click();
  await expect(page.locator("#rules")).toBeVisible();
  const bounds = await page.locator("#rules").evaluate((node) => {
    const r = node.getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      width: innerWidth,
      height: innerHeight,
    };
  });
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.top).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(bounds.width + 1);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.height + 1);
  await page.locator("#rules").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  const closeVisible = await page.locator("#close-rules").evaluate((node) => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(
      r.x + r.width / 2,
      r.y + r.height / 2,
    );
    return r.top >= 0 && r.bottom <= innerHeight && !!hit && node.contains(hit);
  });
  expect(closeVisible).toBe(true);
  await page.locator("#close-rules").click();
  await expect(page.locator("#rules")).not.toBeVisible();
  await expect(page.locator("#resume")).toBeVisible();
});

function denseSnapshot(count = 24): View {
  const kinds: Card["kind"][] = [
    "number",
    "skip",
    "reverse",
    "draw2",
    "draw4",
    "discardAll",
    "skipAll",
    "wild4",
    "wild6",
    "wild10",
    "roulette",
  ];
  const hand: Card[] = Array.from({ length: count }, (_, i) => {
    const kind = kinds[i % kinds.length];
    return {
      id: `dense-${i}`,
      kind,
      color: kind.startsWith("wild") || kind === "roulette" ? null : "red",
      ...(kind === "number" ? { value: i % 10 } : {}),
    };
  });
  return {
    roundId: "viewport-round",
    room: "viewport-room",
    revision: 1,
    event: {
      id: 1,
      action: "play",
      card: { id: "dense-top", kind: "draw4", color: "red" },
      actor: 1,
      drawn: [0, 0],
      swapped: false,
      discarded: 1,
      declaredUno: false,
    },
    me: 0,
    players: [
      {
        name: "玩家甲",
        connected: true,
        count: hand.length,
        deadline: null,
        rematch: false,
      },
      {
        name: "这是一个十六字长的对手昵称测试呀",
        connected: true,
        count: 1,
        deadline: null,
        rematch: false,
      },
    ],
    phase: "playing",
    hand,
    top: { id: "dense-top", kind: "draw4", color: "red" },
    drawPileCount: 80,
    color: "red",
    turn: 0,
    playable: hand.map((card) => card.id),
    penalty: 4,
    lastPenalty: 4,
    challenge: true,
    roulette: false,
    winner: null,
    reason: "",
    pausedBy: null,
    disconnected: false,
    log: ["对方打出红色抽四"],
    canCatch: true,
    unoNeeded: false,
    closed: false,
  };
}
async function denseGame(
  page: Page,
  view = denseSnapshot(),
  safeArea?: { top: number; bottom: number },
) {
  await mountView(page, view, safeArea);
  await settled(page);
}
for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
]) {
  test(`visual activity keeps played card faces and historical effects readable at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const action = (
      id: number,
      event: ActivityEntry["event"],
      extra: Partial<ActivityEntry> = {},
    ): ActivityEntry => ({
      id,
      event,
      color: "red",
      turn: 0,
      penalty: 0,
      previousPenalty: 0,
      roulette: false,
      winner: null,
      reason: "",
      ...extra,
    });
    const base = {
      drawn: [0, 0],
      swapped: false,
      discarded: 1,
      declaredUno: false,
    };
    const activity: ActivityEntry[] = [
      action(
        1,
        {
          ...base,
          id: 1,
          action: "play",
          actor: 1,
          card: { id: "history-skip", color: "red", kind: "skip" },
        },
        { turn: 1 },
      ),
      action(
        2,
        {
          ...base,
          id: 2,
          action: "play",
          actor: 0,
          card: { id: "history-wild", color: null, kind: "wild4" },
        },
        { color: "blue", turn: 1, penalty: 12, previousPenalty: 8 },
      ),
      action(
        3,
        {
          ...base,
          id: 3,
          action: "challenge",
          actor: 1,
          drawn: [0, 14],
          discarded: 0,
          challengeWon: false,
        },
        { previousPenalty: 12 },
      ),
      action(4, {
        ...base,
        id: 4,
        action: "draw",
        actor: 0,
        drawn: [3, 0],
        discarded: 0,
      }),
    ];
    const view: View = {
      ...denseSnapshot(7),
      activity,
      penalty: 0,
      lastPenalty: 0,
      challenge: false,
      debugRounds: [
        {
          roundId: "viewport-round",
          round: 1,
          startedAt: "2026-11-13T00:00:00Z",
          finishedAt: null,
          entryCount: 5,
          complete: true,
        },
      ],
    };
    await denseGame(page, view);
    await page.locator(".activity summary").click();
    await expect(page.locator(".activity-entry")).toHaveCount(4);
    expect(
      await page
        .locator(".activity-entry")
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute("data-activity-id")),
        ),
    ).toEqual(["4", "3", "2", "1"]);
    const row = (id: number) =>
      page.locator(`.activity-entry[data-activity-id="${id}"]`);
    await expect(row(1).locator(".activity-title")).toContainText(
      view.players[1].name,
    );
    await expect(row(1).locator(".activity-effect")).toContainText("再出一张");
    await expect(row(2).locator(".activity-effect")).toContainText("12");
    await expect(row(2).locator(".activity-effect")).toContainText("蓝色");
    await expect(row(3).locator(".activity-effect")).toContainText("14");
    await expect(row(4)).toContainText("3");
    for (const id of [3, 4]) {
      await expect(row(id).locator(".card-art")).toHaveCount(0);
      await expect(row(id).locator(".activity-glyph")).toHaveCount(1);
    }
    await expect(
      page.locator(".activity-entry button, .activity-entry [data-card]"),
    ).toHaveCount(0);
    for (const id of [1, 2]) {
      const card = row(id).locator(".activity-card .uno-card");
      await card.scrollIntoViewIfNeeded();
      await expect(card).toBeVisible();
      await expect(card.locator(".card-art")).toHaveCount(1);
      const fits = await row(id).evaluate((node) => {
        const bounds = node.getBoundingClientRect();
        const card = node.querySelector(".uno-card")!.getBoundingClientRect();
        const art = node.querySelector(".card-art")!.getBoundingClientRect();
        const lines = [
          ...node.querySelectorAll(".activity-title, .activity-effect"),
        ].flatMap((text) => {
          const range = document.createRange();
          range.selectNodeContents(text);
          return [...range.getClientRects()];
        });
        return (
          card.width >= 28 &&
          card.height >= 42 &&
          Math.abs(card.width - art.width) <= 1 &&
          Math.abs(card.height - art.height) <= 1 &&
          card.left >= bounds.left - 1 &&
          card.right <= bounds.right + 1 &&
          lines.every(
            (line) =>
              line.left >= bounds.left - 1 && line.right <= bounds.right + 1,
          )
        );
      });
      expect(
        fits,
        "miniature cards and wrapped text fit their activity row",
      ).toBe(true);
    }
    await page.screenshot({ path: `/tmp/uno-activity-${viewport.width}.png` });
    await page.locator("#export-debug").scrollIntoViewIfNeeded();
    await expect(page.locator("#export-debug")).toBeVisible();
    await expect(page.locator("#debug-round")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.evaluate((next) => (window as any).__setViewportState(next), {
      ...view,
      revision: view.revision + 1,
      penalty: 20,
    });
    await expect(row(2).locator(".activity-effect")).toContainText("12");
    await expect(row(2).locator(".activity-effect")).not.toContainText("20");
    // The collapsed summary must use the actual Mercy draw count too.
    await page.evaluate((next) => (window as any).__setViewportState(next), {
      ...view,
      revision: view.revision + 2,
      log: ["质疑失败：罚抽 14 张，跳过回合。"],
      activity: [
        ...activity,
        action(
          5,
          {
            ...base,
            id: 5,
            action: "challenge",
            actor: 0,
            drawn: [11, 0],
            discarded: 0,
            challengeWon: false,
          },
          { previousPenalty: 12, winner: 1 },
        ),
      ],
    });
    await expect(page.locator(".activity summary")).toContainText(
      "实际抽 11 张",
    );
    await expect(page.locator(".activity summary")).not.toContainText("14 张");
  });
}
for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 568 },
]) {
  test(`stacked challenge buttons show the full penalty and fit ${viewport.width}px phones`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    let view = { ...denseSnapshot(7), penalty: 6 };
    await denseGame(page, view);
    for (const penalty of [6, 8, 12]) {
      view = { ...view, revision: view.revision + 1, penalty };
      await page.evaluate((next) => {
        (window as any).__setViewportState(next);
      }, view);
      const challenge = page.locator("#challenge");
      const draw = page.locator("#draw");
      await expect(challenge.locator(".penalty-label")).toHaveText("质疑");
      await expect(challenge.locator(".penalty-outcome")).toHaveCount(2);
      await expect(challenge.locator(".penalty-outcome").nth(0)).toHaveText(
        `成功：出牌者抽 ${penalty} 张`,
      );
      await expect(challenge.locator(".penalty-outcome").nth(1)).toHaveText(
        `失败：你抽 ${penalty + 2} 张`,
      );
      await expect(draw.locator(".penalty-label")).toHaveText("接受");
      await expect(draw.locator(".penalty-outcome")).toHaveCount(1);
      await expect(draw.locator(".penalty-outcome")).toHaveText(
        `你抽 ${penalty} 张`,
      );
      await expect(page.locator("#challenge-outcomes")).toHaveCount(0);
      await assertBoardFits(page);
      const layout = await page.locator(".play-controls").evaluate((node) => {
        return [
          ...node.querySelectorAll<HTMLElement>("#challenge, #draw"),
        ].every((button) => {
          const bounds = button.getBoundingClientRect();
          const labels = [
            ...button.querySelectorAll<HTMLElement>(
              ".penalty-label, .penalty-outcome",
            ),
          ];
          return labels.every((label) => {
            const text = document.createRange();
            text.selectNodeContents(label);
            return (
              label.scrollWidth <= label.clientWidth + 1 &&
              [...text.getClientRects()].every(
                (box) =>
                  box.left >= bounds.left - 1 &&
                  box.right <= bounds.right + 1 &&
                  box.top >= bounds.top - 1 &&
                  box.bottom <= bounds.bottom + 1,
              )
            );
          });
        });
      });
      expect(
        layout,
        "penalty labels and outcomes fit inside their buttons",
      ).toBe(true);
    }
    await page.screenshot({ path: `/tmp/uno-challenge-${viewport.width}.png` });
    for (const next of [
      { ...view, revision: view.revision + 1, turn: 1 as const },
      { ...view, revision: view.revision + 2, challenge: false },
    ]) {
      await page.evaluate((next) => {
        (window as any).__setViewportState(next);
      }, next);
      await expect(page.locator("#challenge-outcomes")).toHaveCount(0);
      await expect(page.locator("#challenge")).toHaveCount(0);
    }
  });
}
test("number and action card faces remain visible on either turn after phone rotation and pinch zoom", async ({
  page,
  browserName,
}) => {
  const hand: Card[] = [
    ...[0, 6, 9].map((value): Card => ({
      id: `number-${value}`,
      kind: "number",
      color: "red",
      value,
    })),
    { id: "action-discard", kind: "discardAll", color: "red" },
    { id: "action-reverse", kind: "reverse", color: "green" },
    { id: "action-wild", kind: "wild4", color: null },
    { id: "action-draw", kind: "draw2", color: "green" },
  ];
  const expectedIds = hand.map((card) => card.id).sort();
  for (const turn of [0, 1]) {
    const view = denseSnapshot(hand.length);
    Object.assign(view, {
      hand,
      turn,
      event: null,
      top: { id: "top-zero", kind: "number", color: "blue", value: 0 },
      color: "blue",
      playable: turn === 0 ? ["number-0", "action-wild"] : [],
      penalty: 0,
      lastPenalty: 0,
      challenge: false,
      canCatch: false,
    });
    await page.setViewportSize({ width: 390, height: 720 });
    await denseGame(page, view);
    await expect(page.locator(".hand .card")).toHaveCount(7);
    await expect(page.locator(".hand .card:enabled")).toHaveCount(
      turn === 0 ? 2 : 0,
    );
    expect([...(await visibleHandIds(page))].sort()).toEqual(expectedIds);

    await page.setViewportSize({ width: 720, height: 390 });
    expect([...(await visibleHandIds(page))].sort()).toEqual(expectedIds);

    await page.setViewportSize({ width: 390, height: 720 });
    await expect(page.locator(".hand .card")).toHaveCount(7);
    expect([...(await visibleHandIds(page))].sort()).toEqual(expectedIds);
    if (browserName === "chromium") {
      // Exercise a real visual-viewport scale change, rather than replacing its
      // properties. Layout must stay stable while the browser repaints the SVGs.
      const cdp = await page.context().newCDPSession(page);
      const layout = () =>
        page.locator(".hand .card").evaluateAll((nodes) =>
          nodes.map((node) => ({
            id: node.getAttribute("data-card"),
            card: node.getBoundingClientRect().toJSON(),
            art: node
              .querySelector(".card-art")!
              .getBoundingClientRect()
              .toJSON(),
          })),
        );
      const beforeLayout = await layout();
      const before = await page.locator(".hand").screenshot({
        path: `/tmp/uno-card-faces-turn-${turn}-before-zoom.png`,
        animations: "disabled",
      });
      try {
        for (const scale of [1.5, 2, 1]) {
          await cdp.send("Emulation.setPageScaleFactor", {
            pageScaleFactor: scale,
          });
          await expect
            .poll(() => page.evaluate(() => visualViewport!.scale))
            .toBeCloseTo(scale, 2);
          await page.evaluate(
            () =>
              new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
              ),
          );
          expect(await layout()).toEqual(beforeLayout);
        }
        await assertBoardFits(page);
        const after = await page.locator(".hand").screenshot({
          path: `/tmp/uno-card-faces-turn-${turn}-after-zoom.png`,
          animations: "disabled",
        });
        const changedPixels = await page.evaluate(
          async (images) => {
            const [a, b] = await Promise.all(
              images.map(async (encoded) => {
                const image = new Image();
                image.src = `data:image/png;base64,${encoded}`;
                await image.decode();
                const canvas = document.createElement("canvas");
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                const context = canvas.getContext("2d")!;
                context.drawImage(image, 0, 0);
                return context.getImageData(0, 0, canvas.width, canvas.height);
              }),
            );
            if (a.width !== b.width || a.height !== b.height)
              throw new Error("Hand screenshot dimensions changed after zoom");
            let changed = 0;
            for (let i = 0; i < a.data.length; i += 4)
              for (let channel = 0; channel < 4; channel++)
                if (Math.abs(a.data[i + channel] - b.data[i + channel]) > 16) {
                  changed++;
                  break;
                }
            return changed;
          },
          [before.toString("base64"), after.toString("base64")],
        );
        // A zoom round-trip can slightly change edge antialiasing; a missing or
        // displaced card would alter far more than these few tolerated pixels.
        expect(changedPixels).toBeLessThanOrEqual(20);
      } finally {
        await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
        await cdp.detach();
      }
    }
    await page.screenshot({ path: `/tmp/uno-card-faces-turn-${turn}.png` });
  }
});
for (const viewport of screens) {
  test(`24-card hand stays readable and fully reachable at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await denseGame(page);
    await expect(page.locator("#challenge")).toBeVisible();
    await expect(page.locator("#catch")).toBeVisible();
    await page.screenshot({
      path: `/tmp/uno-dense-${viewport.width}x${viewport.height}.png`,
    });
    expect((await visibleHandIds(page)).size).toBe(24);
    await assertControlsFit(page);
  });
}
test("single-page hands hide navigation and recover all cards after a later page shrinks or gains space", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /ResizeObserver/.test(message.text()))
      errors.push(message.text());
  });
  const snapshot = (count: number, revision = 1): View => ({
    ...denseSnapshot(count),
    revision,
    event: null,
    penalty: 0,
    lastPenalty: 0,
    challenge: false,
    canCatch: false,
  });
  let view = snapshot(6);
  await page.setViewportSize({ width: 1366, height: 768 });
  await denseGame(page, view);

  async function expectSinglePage() {
    await expect(page.locator(".hand [data-card]")).toHaveCount(
      view.hand.length,
    );
    await expect(page.locator(".hand-navigation")).toBeHidden();
    await assertBoardFits(page);
    expect(
      await page
        .locator(".hand [data-card]")
        .evaluateAll((cards) =>
          cards.map((card) => card.getAttribute("data-card")),
        ),
    ).toEqual(view.hand.map((card) => card.id));
    await expect(page.locator("#hand-prev")).toBeDisabled();
    await expect(page.locator("#hand-next")).toBeDisabled();
    await expect(page.locator(".hand-page-label")).toHaveAttribute(
      "aria-label",
      "第 1 组，共 1 组手牌",
    );
    const frames = await page.evaluate(async () => {
      const samples: string[] = [];
      // Observe consecutive layout deliveries, not an arbitrary wall-clock
      // delay: hiding navigation must not provoke a show/hide resize loop.
      for (let frame = 0; frame < 8; frame++) {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => resolve()),
        );
        const navigation =
          document.querySelector<HTMLElement>(".hand-navigation")!;
        samples.push(
          JSON.stringify({
            hidden: navigation.hidden,
            navigation: navigation.getBoundingClientRect().toJSON(),
            hand: document
              .querySelector(".hand")!
              .getBoundingClientRect()
              .toJSON(),
            cards: [
              ...document.querySelectorAll<HTMLElement>(".hand [data-card]"),
            ].map((card) => ({
              id: card.dataset.card,
              rect: card.getBoundingClientRect().toJSON(),
            })),
          }),
        );
      }
      return samples;
    });
    expect(
      new Set(frames.slice(2)).size,
      "single-page geometry stays stable across resize deliveries",
    ).toBe(1);
    expect(errors).toEqual([]);
  }
  async function setHand(count: number) {
    view = snapshot(count, view.revision + 1);
    await page.evaluate(
      (next) => (window as any).__setViewportState(next),
      view,
    );
    await expect(page.locator("#app")).toHaveAttribute(
      "data-revision",
      String(view.revision),
    );
    await settled(page);
  }
  async function moveToLaterPage() {
    await expect(page.locator(".hand-navigation")).toBeVisible();
    await expect(page.locator("#hand-next")).toBeEnabled();
    await page.locator("#hand-next").click();
    await expect(page.locator("#hand-prev")).toBeEnabled();
    await expect(page.locator(`[data-card="${view.hand[0].id}"]`)).toHaveCount(
      0,
    );
    await assertBoardFits(page);
  }

  await expectSinglePage();
  await page.screenshot({ path: "/tmp/uno-hand-single-page.png" });
  await page.setViewportSize({ width: 1024, height: 768 });
  await expectSinglePage();

  await page.setViewportSize({ width: 844, height: 390 });
  await setHand(24);
  await expectSinglePage();
  // Exercise the pagination fallback with an oversized synthetic hand.
  await setHand(80);
  await moveToLaterPage();
  await setHand(2);
  await expectSinglePage();

  await setHand(80);
  await moveToLaterPage();
  await page.setViewportSize({ width: 1366, height: 1024 });
  await expectSinglePage();
});
test("rotating a dense hand preserves all cards and keeps the round controls in view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await denseGame(page);
  expect((await visibleHandIds(page)).size).toBe(24);
  await page.setViewportSize({ width: 844, height: 390 });
  expect((await visibleHandIds(page)).size).toBe(24);
  await page.evaluate(() => {
    const w = window as any;
    w.__setViewportState({
      ...w.__viewportFixture,
      revision: 2,
      phase: "finished",
      winner: 0,
      reason: "对手手牌达到 25 张。",
      playable: [],
      canCatch: false,
      challenge: false,
    });
  });
  await expect(page.locator("#rematch")).toBeVisible();
  await assertBoardFits(page);
  await page.locator(".activity summary").click();
  await expect(page.locator(".activity ol")).toBeVisible();
  const documentSize = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    viewport: innerHeight,
  }));
  expect(documentSize.height).toBeLessThanOrEqual(documentSize.viewport + 1);
});

test("jump to a hidden playable card keeps its real identity when playing from a later page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const view = denseSnapshot(50);
  const playableId = view.hand.at(-1)!.id;
  view.playable = [playableId];
  await denseGame(page, view);
  await expect(page.locator(`.hand [data-card="${playableId}"]`)).toHaveCount(
    0,
  );
  await page.locator("#hand-playable").click();
  await assertBoardFits(page);
  const playable = page.locator(`.hand [data-card="${playableId}"]`);
  await expect(playable).toBeEnabled();
  await playable.click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__viewportCommands
          .filter((command: any) => command.action?.type === "play")
          .map((command: any) => command.action.cardId),
      ),
    )
    .toEqual([playableId]);
});

function multiplayerSnapshot(count = 24, seats = 6): View {
  const view = denseSnapshot(count);
  return {
    ...view,
    host: 0,
    capacity: 8,
    canStart: false,
    direction: 1,
    event: null,
    penalty: 0,
    lastPenalty: 0,
    challenge: false,
    canCatch: false,
    catchTargets: [],
    players: Array.from({ length: seats }, (_, index) => ({
      name: index === 0 ? "自己" : `对手${index}的长昵称`,
      connected: true,
      occupied: true,
      eliminated: false,
      ready: false,
      count: index === 0 ? count : 24 - index,
      deadline: null,
      rematch: false,
    })),
  };
}

for (const viewport of screens) {
  test(`multiplayer table and full hand share one screen at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    for (const [seats, count] of [
      [6, 24],
      [8, 24],
      [8, 30],
    ]) {
      const view = multiplayerSnapshot(count, seats);
      await denseGame(page, view);
      await expect(page.locator(".opponent[data-player]")).toHaveCount(
        seats - 1,
      );
      for (let index = 1; index < seats; index++) {
        await expect(
          page.locator(`.opponent[data-player="${index}"]`),
        ).toContainText(`对手${index}`);
      }
      expect([...(await visibleHandIds(page))]).toEqual(
        view.hand.map((card) => card.id),
      );
      await assertControlsFit(page);
      await assertOpponentsFit(page);
    }
    await page.screenshot({
      path: `/tmp/uno-multiplayer-dense-${viewport.width}.png`,
    });
  });
}

for (const viewport of [
  { width: 320, height: 514 },
  { width: 320, height: 568 },
  { width: 568, height: 320 },
  { width: 680, height: 511 },
]) {
  test(`eight seats and 24 cards fit during a challenge at ${viewport.width}x${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const view = {
      ...multiplayerSnapshot(24, 8),
      challenge: true,
      penalty: 12,
      lastPenalty: 4,
      canCatch: true,
      catchTargets: [1],
    };
    await denseGame(page, view);
    for (const language of ["zh-CN", "en", "ja"]) {
      if (language !== "zh-CN")
        await page.locator("#language-select").selectOption(language);
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(page.locator("#challenge")).toBeVisible();
      await expect(page.locator("#catch")).toBeVisible();
      await assertOpponentsFit(page);
      await assertControlsFit(page);
      expect([...(await visibleHandIds(page))]).toEqual(
        view.hand.map((card) => card.id),
      );
    }
  });
}

test("seven chooses a specific surviving opponent and cancelling sends no action", async ({
  page,
}) => {
  const view = multiplayerSnapshot(2);
  view.hand = [
    { id: "choose-seven", kind: "number", color: "red", value: 7 },
    { id: "keep-blue", kind: "number", color: "blue", value: 3 },
  ];
  view.playable = ["choose-seven"];
  view.players[2].eliminated = true;
  await denseGame(page, view);
  await page.locator('[data-card="choose-seven"]').click();
  await expect(page.locator("#targets")).toBeVisible();
  await expect(page.locator('#targets [data-target="0"]')).toHaveCount(0);
  await expect(page.locator('#targets [data-target="2"]')).toHaveCount(0);
  await expect(page.locator("#targets [data-target]")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(page.locator("#targets")).not.toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as any).__viewportCommands.filter(
        (command: any) => command.action?.type === "play",
      ),
    ),
  ).toHaveLength(0);
  await page.locator('[data-card="choose-seven"]').click();
  await page.locator('#targets [data-target="4"]').click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__viewportCommands
          .filter((command: any) => command.action?.type === "play")
          .map((command: any) => command.action),
      ),
    )
    .toEqual([
      expect.objectContaining({
        type: "play",
        cardId: "choose-seven",
        target: 4,
      }),
    ]);
});

test("UNO catch chooses among eligible opponents and stale target selection closes", async ({
  page,
}) => {
  const view = multiplayerSnapshot(2);
  view.catchTargets = [1, 4];
  view.canCatch = true;
  await denseGame(page, view);
  await page.locator("#catch").click();
  await expect(page.locator("#targets")).toBeVisible();
  await expect(page.locator("#targets [data-target]")).toHaveCount(2);
  await page.locator('#targets [data-target="4"]').click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__viewportCommands
          .filter((command: any) => command.action?.type === "catch")
          .map((command: any) => command.action),
      ),
    )
    .toEqual([{ type: "catch", target: 4 }]);
  await page.locator("#catch").click();
  await expect(page.locator("#targets")).toBeVisible();
  await page.evaluate(() => {
    const w = window as any;
    w.__setViewportState({
      ...w.__viewportFixture,
      revision: 2,
      canCatch: false,
      catchTargets: [],
    });
  });
  await expect(page.locator("#targets")).not.toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as any).__viewportCommands.filter(
        (command: any) => command.action?.type === "catch",
      ),
    ),
  ).toHaveLength(1);
});
