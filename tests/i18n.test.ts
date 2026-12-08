import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import {
  colorName,
  getLanguagePreference,
  getLocale,
  LANGUAGE_STORAGE_KEY,
  normalizeLocale,
  resolveLocale,
  setLanguagePreference,
  t,
  translateMessage,
} from "../src/client/i18n.js";
import { catalogs, locales, resources } from "../src/client/locales/index.js";

const baseKey = (key: string) =>
  key.replace(/_(zero|one|two|few|many|other)$/, "");
const normalizedKeys = (values: Record<string, string>) =>
  [...new Set(Object.keys(values).map(baseKey))].sort();

test("all three catalogs cover the same messages and interpolation parameters", () => {
  for (const catalog of catalogs) {
    const reference = normalizedKeys(catalog["zh-CN"]);
    assert.ok(reference.length > 0, "catalog is populated");
    for (const locale of locales) {
      assert.deepEqual(normalizedKeys(catalog[locale]), reference, locale);
      for (const key of reference) {
        const placeholders = (language: typeof locale) =>
          [
            ...new Set(
              Object.entries(catalog[language])
                .filter(([candidate]) => baseKey(candidate) === key)
                .flatMap(([, value]) =>
                  [...value.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]),
                ),
            ),
          ].sort();
        assert.deepEqual(
          placeholders(locale),
          placeholders("zh-CN"),
          `${locale}:${key}`,
        );
      }
      for (const [key, value] of Object.entries(catalog[locale])) {
        assert.ok(value.length, `${locale}:${key} is nonempty`);
        if (locale === "en")
          assert.doesNotMatch(
            value,
            /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
            key,
          );
      }
    }
  }
  for (const locale of locales) {
    const keys = catalogs.flatMap((catalog) => Object.keys(catalog[locale]));
    assert.equal(
      new Set(keys).size,
      keys.length,
      `no overlapping keys: ${locale}`,
    );
  }
});

test("every literal translation call has a catalog entry", () => {
  const client = new URL("../src/client/", import.meta.url);
  const index = readFileSync(new URL("index.html", client), "utf8");
  for (const [, key] of index.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)) {
    for (const locale of locales)
      assert.ok(
        resources[locale].translation[key],
        `index.html: ${locale}:${key}`,
      );
  }
  for (const filename of readdirSync(client).filter((name) =>
    name.endsWith(".ts"),
  )) {
    const source = ts.createSourceFile(
      filename,
      readFileSync(new URL(filename, client), "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    function visit(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        ["t", "tx"].includes(node.expression.text) &&
        node.arguments[0] &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const key = node.arguments[0].text;
        for (const locale of locales)
          assert.ok(
            normalizedKeys(resources[locale].translation).includes(key),
            `${filename}: ${locale}:${key}`,
          );
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
});

test("region variants and unsupported browser languages preserve preference order", () => {
  assert.equal(normalizeLocale("zh-Hant-TW"), "zh-CN");
  assert.equal(normalizeLocale("EN-gb"), "en");
  assert.equal(normalizeLocale("ja_JP"), "ja");
  assert.equal(normalizeLocale("de-DE"), undefined);
  assert.equal(resolveLocale(["fr-FR", "ja-JP", "en-US"]), "ja");
  assert.equal(resolveLocale(["zh-TW", "en-US"]), "zh-CN");
  assert.equal(resolveLocale(["de-DE"]), "en");
  assert.equal(resolveLocale([]), "en");
});

test("a readable saved preference wins at startup even when storage writes fail", async () => {
  const properties = ["localStorage", "window", "navigator"] as const;
  const descriptors = properties.map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  );
  const storage = {
    getItem: (key: string) => (key === LANGUAGE_STORAGE_KEY ? "ja" : null),
    setItem() {
      throw new Error("quota exceeded");
    },
    removeItem() {
      throw new Error("storage writes denied");
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: storage },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { languages: ["en-US"], language: "en-US" },
  });
  try {
    const fresh = await import(
      new URL("../src/client/i18n.ts?readonly-storage", import.meta.url).href
    );
    assert.equal(fresh.getLanguagePreference(), "ja");
    assert.equal(fresh.getLocale(), "ja");
    await fresh.setLanguagePreference("auto");
    assert.equal(fresh.getLocale(), "en");
    assert.equal(fresh.getLanguagePreference(), "auto");
  } finally {
    properties.forEach((name, index) => {
      const descriptor = descriptors[index];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
});

test("manual choice persists, automatic mode rechecks browser preferences, and blocked storage still works", async () => {
  const storageDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "navigator",
  );
  const stored = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { languages: ["fr", "ja-JP", "en"], language: "fr" },
  });
  try {
    await setLanguagePreference("zh-CN");
    assert.equal(getLocale(), "zh-CN");
    assert.equal(getLanguagePreference(), "zh-CN");
    assert.equal(stored.get(LANGUAGE_STORAGE_KEY), "zh-CN");
    assert.equal(
      colorName("red"),
      resources["zh-CN"].translation["cards.color.red"],
    );
    await setLanguagePreference("auto");
    assert.equal(getLocale(), "ja");
    assert.equal(getLanguagePreference(), "auto");
    assert.equal(stored.has(LANGUAGE_STORAGE_KEY), false);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("storage disabled");
      },
    });
    await setLanguagePreference("en");
    assert.equal(getLocale(), "en");
    assert.equal(getLanguagePreference(), "en");
    assert.equal(
      translateMessage({ key: "cards.color.red" }, "fallback"),
      colorName("red"),
    );
    assert.equal(
      translateMessage({ key: "unknown.message" }, "fallback"),
      "fallback",
    );
    assert.equal(translateMessage(undefined), "");
    assert.equal(
      translateMessage({
        key: "activity.drawTitle",
        params: { actor: "Alice", count: 1 },
      }),
      "Alice drew 1 card",
    );
    assert.equal(
      translateMessage({
        key: "activity.drawTitle",
        params: { actor: "Alice", count: 2 },
      }),
      "Alice drew 2 cards",
    );
    const paramKey = Object.entries(resources.en.translation).find(
      ([, value]) => value.includes("{{name}}"),
    );
    assert.ok(paramKey, "a player-name message exists");
    assert.ok(
      t(paramKey[0], { name: "<player>" }).includes("<player>"),
      "renderers own HTML escaping",
    );
    await setLanguagePreference("auto");
    assert.equal(getLocale(), "ja");
  } finally {
    if (storageDescriptor)
      Object.defineProperty(globalThis, "localStorage", storageDescriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
    if (navigatorDescriptor)
      Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
    else Reflect.deleteProperty(globalThis, "navigator");
    await setLanguagePreference("auto");
  }
});
