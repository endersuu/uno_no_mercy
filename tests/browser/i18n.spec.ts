import { test, expect, type Page } from "@playwright/test";
import type { Card, View } from "../../src/shared/types";
import { assertOpponentsFit, readyAndStart } from "./lobby";
import { mountView } from "./view-fixture";

const copy = {
  "zh-CN": { create: /创建房间/, rules: /规则/, done: /知道了/ },
  en: {
    create: /create.*room/i,
    rules: /rules/i,
    done: /got it|understood|done/i,
  },
  ja: {
    create: /ルーム.*作成|部屋.*作成/,
    rules: /ルール/,
    done: /わかりました|了解|閉じる|確認/,
  },
};
type Language = keyof typeof copy;

async function expectLanguage(page: Page, language: Language) {
  await expect(page.locator("#language-select")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  await expect(page.locator("#open-rules")).toHaveText(copy[language].rules);
}

async function expectInheritedDialog(page: Page, id: string) {
  await expect(page.locator(`#${id}`)).toBeVisible();
  await expect(page.locator("dialog select")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const focused = document.activeElement;
        return {
          inDialog:
            !!focused && !!document.getElementById(id)?.contains(focused),
          isLanguageControl: !!focused?.matches("select, .language-select"),
        };
      }, id),
    )
    .toEqual({ inDialog: true, isLanguageControl: false });
}

for (const [languages, expected] of [
  [["zh-TW", "en-US"], "zh-CN"],
  [["en-GB", "ja-JP"], "en"],
  [["fr-FR", "ja-JP", "en-US"], "ja"],
  [["de-DE", "fr-FR"], "en"],
] as const) {
  test(`i18n detects the first supported browser language in ${languages.join(", ")}`, async ({
    page,
  }) => {
    await page.addInitScript(
      (languages) => {
        Object.defineProperty(navigator, "languages", {
          configurable: true,
          get: () => languages,
        });
        Object.defineProperty(navigator, "language", {
          configurable: true,
          get: () => languages[0],
        });
      },
      [...languages],
    );
    await page.goto("/");
    await expectLanguage(page, expected);
    await expect(page.locator("#language-select")).toHaveValue("auto");
    await expect(page.locator('#entry button[type="submit"]')).toHaveText(
      copy[expected].create,
    );
    expect(
      await page.evaluate(() => localStorage.getItem("uno-language")),
    ).toBeNull();
  });
}

test("i18n saves a manual preference, keeps a draft nickname, and auto returns to browser detection", async ({
  browser,
}) => {
  const context = await browser.newContext({ locale: "ja-JP" });
  const page = await context.newPage();
  try {
    await page.goto("/");
    await expectLanguage(page, "ja");
    await page.locator("#name").fill("Alicia 日本語");
    await page.locator("#language-select").selectOption("en");
    await expectLanguage(page, "en");
    await expect(page.locator("#name")).toHaveValue("Alicia 日本語");
    expect(
      await page.evaluate(() => localStorage.getItem("uno-language")),
    ).toBe("en");
    await page.reload();
    await expectLanguage(page, "en");
    await expect(page.locator("#language-select")).toHaveValue("en");
    await page.locator("#language-select").selectOption("auto");
    await expectLanguage(page, "ja");
    expect(
      await page.evaluate(() => localStorage.getItem("uno-language")),
    ).toBeNull();
    await page.reload();
    await expectLanguage(page, "ja");
    await expect(page.locator("#language-select")).toHaveValue("auto");
  } finally {
    await context.close();
  }
});

for (const language of ["en", "ja"] as const) {
  test(`i18n ${language} renders the home page, all card rules, and a translated room error`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      locale: language === "en" ? "en-US" : "ja-JP",
    });
    const page = await context.newPage();
    try {
      await page.goto("/");
      await expectLanguage(page, language);
      await expect(page.locator('#entry button[type="submit"]')).toHaveText(
        copy[language].create,
      );
      await page.locator("#open-rules").click();
      await expectInheritedDialog(page, "rules");
      await expect(page.locator("#rules-done")).toHaveText(copy[language].done);
      await expect(page.locator("#rules-content")).toContainText("25");
      await expect(page.locator("#rules-content")).toContainText(
        language === "en" ? /stack/i : /重ね|スタック|累積/,
      );
      await expect(page.locator("#rules-content")).not.toContainText("罚抽");
      await expect(page.locator("#rules-content")).not.toContainText(
        "双人万能反转",
      );
      const rulesText = await page.locator("#rules-content").innerText();
      expect(rulesText).not.toMatch(/\b(?:ui|rules|cards|errors)\.[a-zA-Z]/);
      await page.locator("#rules-done").click();
      await page.goto("/?room=missing-room");
      await page.locator('#entry button[type="submit"]').click();
      await expect(page.locator("#toast.show")).toBeVisible();
      await expect(page.locator("#toast")).toContainText(
        language === "en"
          ? /room.*(?:exist|found|closed|available)|not found/i
          : /ルーム|部屋/,
      );
      await expect(page.locator("#toast")).not.toContainText("房间不存在");
      expect(await page.locator("#toast").innerText()).not.toMatch(
        /\b(?:ui|rules|cards|errors|room)\.[a-zA-Z]/,
      );
    } finally {
      await context.close();
    }
  });
}

test("i18n three languages share a room and switching preserves readiness, hand, and room identity", async ({
  browser,
}) => {
  const languages = ["zh-CN", "en", "ja"] as const;
  const contexts = await Promise.all(
    ["zh-CN", "en-US", "ja-JP"].map((locale) =>
      browser.newContext({ locale, reducedMotion: "reduce" }),
    ),
  );
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const names = ["小明", "Alice", "さくら"];
  const host = pages[0];
  try {
    await host.goto("/");
    await host.locator("#name").fill(names[0]);
    await host.locator('#entry button[type="submit"]').click();
    await expect(host).toHaveURL(/room=/);
    for (let seat = 1; seat < pages.length; seat++) {
      await pages[seat].goto(host.url());
      await pages[seat].locator("#name").fill(names[seat]);
      await pages[seat].locator('#entry button[type="submit"]').click();
    }
    for (const [seat, page] of pages.entries()) {
      await expectLanguage(page, languages[seat]);
      await expect(page.locator(".lobby-player[data-player]")).toHaveCount(3);
      for (const name of names)
        await expect(page.locator(".waiting-seats")).toContainText(name);
    }
    await host.locator("#ready").click();
    for (const page of pages)
      await expect(page.locator('.lobby-player[data-player="0"]')).toHaveClass(
        /is-ready/,
      );
    const readyRevision = await host
      .locator("#app")
      .getAttribute("data-revision");
    await host.locator("#language-select").selectOption("en");
    await expectLanguage(host, "en");
    await expect(host.locator("#ready")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(host.locator("#app")).toHaveAttribute(
      "data-revision",
      readyRevision!,
    );
    await readyAndStart(pages);
    for (const page of pages) {
      await expect(page.locator(".hand .card")).toHaveCount(7);
      await expect(page.locator("#app")).toHaveAttribute(
        "data-animating",
        "false",
      );
      await expect(page.locator(".opponent[data-player]")).toHaveCount(2);
    }
    await expectLanguage(pages[1], "en");
    await expectLanguage(pages[2], "ja");
    const before = await host.evaluate(() => ({
      revision: document.querySelector("#app")!.getAttribute("data-revision"),
      cards: [...document.querySelectorAll(".hand [data-card]")].map((card) =>
        card.getAttribute("data-card"),
      ),
      url: location.href,
      token: sessionStorage.getItem(
        `uno-token-${new URL(location.href).searchParams.get("room")}`,
      ),
    }));
    await host.locator("#language-select").selectOption("ja");
    await expectLanguage(host, "ja");
    const after = await host.evaluate(() => ({
      revision: document.querySelector("#app")!.getAttribute("data-revision"),
      cards: [...document.querySelectorAll(".hand [data-card]")].map((card) =>
        card.getAttribute("data-card"),
      ),
      url: location.href,
      token: sessionStorage.getItem(
        `uno-token-${new URL(location.href).searchParams.get("room")}`,
      ),
    }));
    expect(after).toEqual(before);
    await expect(host.locator('.opponent[data-player="1"]')).toContainText(
      "Alice",
    );
    await expect(host.locator('.opponent[data-player="2"]')).toContainText(
      "さくら",
    );
    await expectLanguage(pages[1], "en");
    await host.reload();
    await expectLanguage(host, "ja");
    await expect(host.locator(".hand .card")).toHaveCount(7);
    expect(
      await host
        .locator(".hand [data-card]")
        .evaluateAll((cards) =>
          cards.map((card) => card.getAttribute("data-card")),
        ),
    ).toEqual(before.cards);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

function multilingualView(handCount = 24): View {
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
  const hand: Card[] = Array.from({ length: handCount }, (_, index) => ({
    id: `language-hand-${index}`,
    kind: kinds[index % kinds.length],
    color: ["wild4", "wild6", "wild10", "roulette"].includes(
      kinds[index % kinds.length],
    )
      ? null
      : "red",
    ...(kinds[index % kinds.length] === "number" ? { value: 7 } : {}),
  }));
  const event = {
    id: 1,
    action: "play" as const,
    actor: 4,
    card: {
      id: "historical-skip",
      kind: "skip" as const,
      color: "red" as const,
    },
    drawn: [0, 0, 0, 0, 0, 0],
    swapped: false,
    discarded: 1,
    declaredUno: false,
    skipped: [5],
    direction: 1 as const,
  };
  return {
    room: "language-room",
    roundId: "language-round",
    revision: 1,
    me: 0,
    host: 0,
    capacity: 6,
    canStart: false,
    direction: 1,
    players: Array.from({ length: 6 }, (_, seat) => ({
      name: `Guest ${seat}`,
      connected: true,
      occupied: true,
      eliminated: false,
      ready: false,
      count: seat === 0 ? handCount : 10 + seat,
      deadline: null,
      rematch: false,
    })),
    phase: "playing",
    hand,
    top: { id: "language-top", kind: "draw4", color: "red" },
    drawPileCount: 70,
    color: "red",
    turn: 0,
    playable: hand
      .filter((card) =>
        ["draw4", "wild4", "wild6", "wild10"].includes(card.kind),
      )
      .map((card) => card.id),
    penalty: 12,
    lastPenalty: 4,
    challenge: true,
    roulette: false,
    winner: null,
    reason: "",
    pausedBy: null,
    disconnected: false,
    log: [],
    canCatch: false,
    catchTargets: [],
    unoNeeded: false,
    closed: false,
    event,
    activity: [
      {
        id: 1,
        event,
        color: "red",
        turn: 0,
        penalty: 0,
        previousPenalty: 0,
        roulette: false,
        winner: null,
        reason: "",
      },
    ],
  };
}

for (const language of ["en", "ja"] as const) {
  test(`i18n six-player ${language} table and penalty controls fit a 375px phone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.addInitScript(
      (language) => localStorage.setItem("uno-language", language),
      language,
    );
    await mountView(page, multilingualView());
    await expectLanguage(page, language);
    await expect(page.locator(".opponent[data-player]")).toHaveCount(5);
    await assertOpponentsFit(page);
    // Text can still exist in the DOM after an ellipsis hides the card count.
    // Verify the number's actual glyph rectangle against every seat container.
    for (let seat = 1; seat < 6; seat++) {
      const count = page.locator(
        `.opponent[data-player="${seat}"] .opponent-count`,
      );
      await expect(count).toBeVisible();
      await expect(count).toContainText(String(10 + seat));
      const visible = await count.evaluate(
        (node, expected) => {
          const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
          let text: Node | null;
          while ((text = walker.nextNode())) {
            const start = text.textContent!.indexOf(expected);
            if (start < 0) continue;
            const range = document.createRange();
            range.setStart(text, start);
            range.setEnd(text, start + expected.length);
            const glyph = range.getBoundingClientRect();
            if (glyph.width <= 0 || glyph.height <= 0)
              return { visible: false, reason: "empty glyph" };
            for (
              let parent: Element | null = node;
              parent;
              parent = parent.parentElement
            ) {
              const box = parent.getBoundingClientRect();
              const style = getComputedStyle(parent);
              const clipsX = /hidden|clip|scroll|auto/.test(style.overflowX);
              const clipsY = /hidden|clip|scroll|auto/.test(style.overflowY);
              if (
                ((clipsX || parent === node || parent.matches(".opponent")) &&
                  (glyph.left < box.left - 1 || glyph.right > box.right + 1)) ||
                (clipsY &&
                  (glyph.top < box.top - 1 || glyph.bottom > box.bottom + 1))
              )
                return {
                  visible: false,
                  reason: "boundary",
                  parent: parent.className,
                  glyph: glyph.toJSON(),
                  box: box.toJSON(),
                };
              if (parent.matches(".opponent")) break;
            }
            // The empty transparent round-notice layer may receive pointer
            // hits here. Counts are readable text, not interactive controls.
            return { visible: true };
          }
          return { visible: false, reason: "missing number" };
        },
        String(10 + seat),
      );
      expect(
        visible,
        `seat ${seat}'s hand count must remain visibly readable`,
      ).toEqual(expect.objectContaining({ visible: true }));
    }
    await expect(page.locator("#challenge")).toContainText("12");
    await expect(page.locator("#challenge")).toContainText("14");
    await expect(page.locator(".hand .card")).toHaveCount(24);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const clipping = await page.evaluate(() => {
      const selectors = [
        "#language-select",
        ".play-controls",
        ".penalty-label",
        ".penalty-outcome",
      ];
      return selectors.flatMap((selector) =>
        [...document.querySelectorAll<HTMLElement>(selector)].flatMap(
          (node) => {
            const rect = node.getBoundingClientRect();
            return rect.left < -1 ||
              rect.right > innerWidth + 1 ||
              rect.top < -1 ||
              rect.bottom > innerHeight + 1 ||
              node.scrollWidth > node.clientWidth + 1
              ? [selector]
              : [];
          },
        ),
      );
    });
    expect(clipping).toEqual([]);
    await expect(page.locator(".hand")).not.toContainText("跳过所有人");
    await expect(page.locator('[data-card="language-hand-1"]')).toHaveAttribute(
      "aria-label",
      language === "en" ? /skip/i : /スキップ/,
    );
    await page.screenshot({ path: `/tmp/uno-i18n-mobile-${language}.png` });
  });
}

test("i18n dialogs inherit the main language without language controls or picker focus", async ({
  page,
}) => {
  const view = multilingualView(2);
  view.penalty = 0;
  view.lastPenalty = 0;
  view.challenge = false;
  view.hand[1] = { id: view.hand[1].id, kind: "wild6", color: null };
  view.playable = view.hand.map((card) => card.id);
  await page.setViewportSize({ width: 390, height: 844 });
  await mountView(page, view);
  await page.locator("#language-select").selectOption("en");
  await expectLanguage(page, "en");
  await page.locator(".activity summary").click();
  await expect(page.locator(".activity ol")).toContainText(/skip/i);
  await page.locator("#language-select").selectOption("ja");
  await expectLanguage(page, "ja");
  await expect(page.locator(".activity ol")).toBeVisible();
  await expect(page.locator(".activity ol")).toContainText("スキップ");
  await expect(page.locator(".activity ol")).toContainText("Guest 4");
  await page.locator(".activity summary").click();

  for (const language of ["zh-CN", "en", "ja"] as const) {
    await page.locator("#language-select").selectOption(language);
    await expectLanguage(page, language);
    await page.locator("#pause").click();
    await expectInheritedDialog(page, "rules");
    await expect(page.locator("#rules-done")).toHaveText(copy[language].done);
    await expect(page.locator("#rules-content")).toContainText(
      language === "zh-CN"
        ? /叠加/
        : language === "en"
          ? /stack/i
          : /重ね|スタック|累積/,
    );
    if (language === "zh-CN")
      await page.screenshot({ path: "/tmp/uno-dialog-rules.png" });
    await page.locator("#rules-done").click();
    await page.locator("#resume").click();
    await expect(page.locator(".pause-banner")).toHaveCount(0);

    await page.locator(`[data-card="${view.hand[1].id}"]`).click();
    await expectInheritedDialog(page, "colors");
    await expect(page.locator("#color-title")).toContainText(
      language === "en" ? /color/i : /色/,
    );
    await expect(page.locator('#colors [data-color="red"]')).toContainText(
      language === "zh-CN" ? /红/ : language === "en" ? /red/i : /赤/,
    );
    if (language === "zh-CN")
      await page.screenshot({ path: "/tmp/uno-dialog-colors.png" });
    await page.locator("#cancel-color").click();

    await page.locator(`[data-card="${view.hand[0].id}"]`).click();
    await expectInheritedDialog(page, "targets");
    await expect(page.locator("#targets [data-target]")).toHaveCount(5);
    await expect(page.locator("#target-title")).toContainText(
      language === "zh-CN"
        ? /交换|玩家/
        : language === "en"
          ? /swap|player/i
          : /交換|プレイヤー/,
    );
    await page.locator("#cancel-target").click();

    await page.locator("#leave-room").click();
    await expectInheritedDialog(page, "leave");
    await expect(page.locator("#leave h2")).toContainText(
      language === "zh-CN"
        ? /离开/
        : language === "en"
          ? /leave.*round/i
          : /ラウンド.*退出/,
    );
    await page.locator("#stay").click();
    await expectLanguage(page, language);
    await expect(page.locator("#language-select")).toHaveValue(language);
    expect(
      await page.evaluate(() => localStorage.getItem("uno-language")),
    ).toBe(language);
  }

  await page.locator(`[data-card="${view.hand[0].id}"]`).click();
  await expectInheritedDialog(page, "targets");
  await page.locator('#targets [data-target="3"]').click();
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
        cardId: view.hand[0].id,
        target: 3,
      }),
    ]);
});
