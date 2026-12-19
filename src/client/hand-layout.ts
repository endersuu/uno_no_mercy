export interface HandLayout {
  pageSize: number;
  cardWidth: number;
  paginated: boolean;
}

function availableSpace(hand: HTMLElement) {
  const style = getComputedStyle(hand);
  const px = (value: string) => Number.parseFloat(value) || 0;
  const rect = hand.getBoundingClientRect();
  const width = Math.max(
    1,
    Math.floor(
      Math.min(
        rect.width - px(style.borderLeftWidth) - px(style.borderRightWidth),
        hand.clientWidth,
      ) -
        px(style.paddingLeft) -
        px(style.paddingRight),
    ),
  );
  const height = Math.max(
    1,
    Math.floor(
      rect.height -
        px(style.borderTopWidth) -
        px(style.borderBottomWidth) -
        px(style.paddingTop) -
        px(style.paddingBottom),
    ),
  );
  const columnGap = px(style.columnGap),
    rowGap = px(style.rowGap);
  return (cardWidth: number) =>
    Math.floor((width + columnGap) / (cardWidth + columnGap)) *
    Math.floor((height + rowGap) / (cardWidth * 1.5 + rowGap));
}

/** Prefer labelled faces. If the hand is dense, reclaim the gaps before
 * shrinking cards. Page only when even compact tap targets cannot fit. */
export function layoutHand(hand: HTMLElement, count: number): HandLayout {
  const phone = matchMedia(
    "(max-width: 650px) and (orientation: portrait)",
  ).matches;
  hand.classList.remove("compact-hand");
  let capacity = availableSpace(hand);
  if (capacity(phone ? 44 : 56) < count) {
    hand.classList.add("compact-hand");
    capacity = availableSpace(hand);
  }
  const minWidth = 24;
  const pages = Math.max(1, Math.ceil(count / Math.max(1, capacity(minWidth))));
  let cardWidth = phone ? 70 : 92;
  while (cardWidth > minWidth && capacity(cardWidth) * pages < count)
    cardWidth--;
  hand.style.setProperty("--hand-card-width", `${cardWidth}px`);
  return {
    pageSize: Math.max(1, capacity(cardWidth)),
    cardWidth,
    paginated: pages > 1,
  };
}
