import { COLORS, type Card } from "./types.js";

export interface DeckCompositionEntry extends Omit<Card, "id"> {
  count: number;
}

export const DECK_COMPOSITION: readonly DeckCompositionEntry[] = [
  ...COLORS.flatMap<DeckCompositionEntry>((color) => [
    ...Array.from({ length: 10 }, (_, value): DeckCompositionEntry => ({
      color,
      kind: "number",
      value,
      count: 2,
    })),
    ...(["skip", "reverse", "draw2", "discardAll"] as const).map((kind) => ({
      color,
      kind,
      count: 3,
    })),
    { color, kind: "draw4", count: 2 },
    { color, kind: "skipAll", count: 2 },
  ]),
  { color: null, kind: "wild4", count: 8 },
  { color: null, kind: "wild6", count: 4 },
  { color: null, kind: "wild10", count: 4 },
  { color: null, kind: "roulette", count: 8 },
];

export const DECK_SIZE = DECK_COMPOSITION.reduce(
  (total, entry) => total + entry.count,
  0,
);
