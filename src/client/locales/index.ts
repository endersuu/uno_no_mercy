import { uiCatalog } from "./ui";
import { cardsCatalog } from "./cards";
import { activityCatalog } from "./activity";
import { rulesCatalog } from "./rules";
import { serverCatalog } from "./server";

export const locales = ["zh-CN", "en", "ja"] as const;
export type Locale = (typeof locales)[number];
export type Catalog = Record<Locale, Record<string, string>>;

// Keep features separate so each phrase and its translations stay together.
// These resources are bundled with the client; no translation service is called.
export const catalogs: Catalog[] = [
  uiCatalog,
  cardsCatalog,
  activityCatalog,
  rulesCatalog,
  serverCatalog,
];
export const resources = Object.fromEntries(
  locales.map((locale) => [
    locale,
    {
      translation: Object.assign(
        {} as Record<string, string>,
        ...catalogs.map((catalog) => catalog[locale]),
      ),
    },
  ]),
) as Record<Locale, { translation: Record<string, string> }>;
