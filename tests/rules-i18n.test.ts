import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getLanguagePreference,
  setLanguagePreference,
} from "../src/client/i18n.js";
import { getCardGuide, getRules } from "../src/client/rules.js";

test("rules and every card guide refresh their text on language changes without changing the example cards", async () => {
  const originalLanguage = getLanguagePreference();
  try {
    await setLanguagePreference("zh-CN");
    const chineseRules = getRules();
    const chineseGuide = getCardGuide();
    const examples = chineseGuide.map((entry) => entry.example);
    assert.equal(chineseRules.length, 9);
    assert.equal(chineseGuide.length, 13);
    assert.equal(chineseRules[0][0], "01 / 赢下这一局");

    for (const [locale, heading, guideHeading] of [
      ["en", "01 / Winning the round", "Number cards · 1–6, 8, 9"],
      ["ja", "01 / ラウンドの勝ち方", "数字カード · 1–6、8、9"],
    ] as const) {
      await setLanguagePreference(locale);
      const rules = getRules();
      const guide = getCardGuide();
      assert.equal(rules.length, 9);
      assert.equal(guide.length, 13);
      assert.equal(rules[0][0], heading);
      assert.equal(guide[0].title, guideHeading);
      assert.deepEqual(
        guide.map((entry) => entry.example),
        examples,
      );
      for (let i = 0; i < rules.length; i++) {
        for (let field = 0; field < 2; field++) {
          assert.notEqual(rules[i][field], chineseRules[i][field]);
          assert.doesNotMatch(rules[i][field], /^rules\./);
        }
      }
      for (let i = 0; i < guide.length; i++) {
        for (const field of ["title", "effect", "note"] as const) {
          assert.notEqual(guide[i][field], chineseGuide[i][field]);
          assert.doesNotMatch(guide[i][field], /^rules\./);
        }
      }
    }

    await setLanguagePreference("zh-CN");
    assert.deepEqual(getRules(), chineseRules);
    assert.deepEqual(getCardGuide(), chineseGuide);
  } finally {
    await setLanguagePreference(originalLanguage);
  }
});
