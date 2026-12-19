import type { Card } from "../shared/types";
import { DECK_COMPOSITION } from "../shared/deck";
import { t } from "./i18n";

const ruleIds = [
  "win",
  "turn",
  "stack",
  "actions",
  "wild",
  "challenge",
  "uno",
  "connection",
  "privacy",
] as const;

export function getRules(): [string, string][] {
  return ruleIds.map((id) => [t(`rules.${id}.title`), t(`rules.${id}.body`)]);
}

interface CardGuideEntry {
  title: string;
  example: Card;
  effect: string;
  note: string;
  count: number;
  countDetail: string;
}

const cardExamples: { key: string; example: Card }[] = [
  {
    key: "number",
    example: { id: "guide-number", kind: "number", color: "red", value: 5 },
  },
  {
    key: "seven",
    example: { id: "guide-seven", kind: "number", color: "green", value: 7 },
  },
  {
    key: "zero",
    example: { id: "guide-zero", kind: "number", color: "blue", value: 0 },
  },
  { key: "skip", example: { id: "guide-skip", kind: "skip", color: "red" } },
  {
    key: "reverse",
    example: { id: "guide-reverse", kind: "reverse", color: "yellow" },
  },
  {
    key: "skipAll",
    example: { id: "guide-skip-all", kind: "skipAll", color: "blue" },
  },
  {
    key: "discardAll",
    example: { id: "guide-discard-all", kind: "discardAll", color: "green" },
  },
  {
    key: "draw2",
    example: { id: "guide-draw-two", kind: "draw2", color: "yellow" },
  },
  {
    key: "draw4",
    example: { id: "guide-draw-four", kind: "draw4", color: "red" },
  },
  {
    key: "wild4",
    example: { id: "guide-wild-four", kind: "wild4", color: null },
  },
  {
    key: "wild6",
    example: { id: "guide-wild-six", kind: "wild6", color: null },
  },
  {
    key: "wild10",
    example: { id: "guide-wild-ten", kind: "wild10", color: null },
  },
  {
    key: "roulette",
    example: { id: "guide-roulette", kind: "roulette", color: null },
  },
];

export function getCardGuide(): CardGuideEntry[] {
  return cardExamples.map(({ key, example }) => {
    const matching = DECK_COMPOSITION.filter(
      (card) =>
        card.kind === example.kind &&
        (card.kind !== "number" ||
          (key === "number"
            ? card.value !== 0 && card.value !== 7
            : card.value === example.value)),
    );
    const count = matching.reduce((sum, card) => sum + card.count, 0);
    const perColor = matching.find(
      (card) => card.color === example.color && card.value === example.value,
    )!.count;
    const perValue = matching
      .filter((card) => card.value === example.value)
      .reduce((sum, card) => sum + card.count, 0);
    return {
      title: t(`rules.card.${key}.title`),
      example: { ...example },
      effect: t(`rules.card.${key}.effect`),
      note: t(`rules.card.${key}.note`),
      count,
      countDetail:
        key === "number"
          ? t("ui.cardCountNumbers", { perValue, perColor })
          : example.color
            ? t("ui.cardCountColors", { perColor })
            : "",
    };
  });
}
