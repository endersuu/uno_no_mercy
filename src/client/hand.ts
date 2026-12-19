import type { View } from "../shared/types";
import { cardMarkup } from "./cards";
import { layoutHand } from "./hand-layout";
import { t } from "./i18n";
import { canUsePlayControls } from "./selectors";

interface HandState {
  readonly view: View | null;
  readonly freshCards: ReadonlySet<string>;
  readonly busy: boolean;
  readonly presenting: boolean;
  readonly online: boolean;
  readonly recovering: boolean;
}

export function createHand(
  app: HTMLElement,
  read: () => HandState,
  playCard: (cardId: string) => void,
) {
  let handPage = 0;
  let handPageSize = 1;
  let handRound: string | null = null;
  let handObserver: ResizeObserver | null = null;

  // Only the scroll offset belongs to the old DOM. The page survives a
  // re-render of the same round, including a change of language.
  function beforeReplace() {
    handObserver?.disconnect();
    handObserver = null;
    return app.querySelector<HTMLElement>(".hand")?.scrollTop ?? 0;
  }

  function mount(handScrollTop: number) {
    const { view: state } = read();
    if (!state || state.phase === "waiting") return;
    const handIdentity = `${state.roundId}:${state.me}:${!!state.spectator}`;
    const sameHand = handRound === handIdentity;
    if (!sameHand) {
      handPage = 0;
      handRound = handIdentity;
    }
    renderHand();
    app
      .querySelector("#hand-prev")!
      .addEventListener("click", () => changeHandPage(handPage - 1));
    app
      .querySelector("#hand-next")!
      .addEventListener("click", () => changeHandPage(handPage + 1));
    const hand = app.querySelector<HTMLElement>(".hand")!;
    if (sameHand) hand.scrollTop = handScrollTop;
    let lastWidth = hand.clientWidth;
    let lastHeight = hand.clientHeight;
    handObserver = new ResizeObserver((_, observer) => {
      if (observer !== handObserver) return;
      // The initial observer delivery must not replace cards whose entrance
      // animation has just started. Only a real size change needs new paging.
      if (hand.clientWidth !== lastWidth || hand.clientHeight !== lastHeight) {
        lastWidth = hand.clientWidth;
        lastHeight = hand.clientHeight;
        if (!read().presenting) renderHand();
      }
    });

    handObserver.observe(hand);
  }
  function changeHandPage(page: number) {
    const { busy, presenting } = read();
    if (busy || presenting) return;
    handPage = page;
    renderHand();
  }
  function renderHand() {
    const snapshot = read();
    const { view: v, busy, presenting, freshCards } = snapshot;
    const hand = app.querySelector<HTMLElement>(".hand");
    if (!hand || !v) return;
    const scrollTop = hand.scrollTop;
    const focusedCard = (document.activeElement as HTMLElement | null)?.dataset
      .card;
    const previousFirst = handPage * handPageSize;
    const navigation = app.querySelector<HTMLElement>(".hand-navigation")!;
    // Measure the full hand area first so the pager cannot create its own need
    // for a second page. Reserve its height only when cards really overflow.
    navigation.hidden = true;
    let layout = layoutHand(hand, v.hand.length);
    if (layout.paginated && v.hand.length > layout.pageSize) {
      navigation.hidden = false;
      layout = layoutHand(hand, v.hand.length);
    }
    if (layout.pageSize !== handPageSize)
      handPage = Math.floor(previousFirst / layout.pageSize);
    handPageSize = layout.pageSize;
    const pages = Math.max(1, Math.ceil(v.hand.length / handPageSize));
    handPage = Math.max(0, Math.min(pages - 1, handPage));
    const start = handPage * handPageSize;
    const visible = v.hand.slice(start, start + handPageSize);
    const canAct = canUsePlayControls(v, snapshot);
    hand.innerHTML = visible
      .map((c) =>
        cardMarkup(
          c,
          true,
          canAct && v.playable.includes(c.id),
          freshCards.has(c.id),
        ),
      )
      .join("");
    hand.scrollTop = layout.paginated ? 0 : scrollTop;
    const label = app.querySelector<HTMLElement>(".hand-page-label")!;
    label.textContent = v.hand.length
      ? t("ui.handRange", {
          start: start + 1,
          end: start + visible.length,
          count: v.hand.length,
        })
      : t("ui.handEmpty");
    label.setAttribute(
      "aria-label",
      t("ui.handPage", { page: handPage + 1, pages }),
    );
    const previous = app.querySelector<HTMLButtonElement>("#hand-prev")!;
    const next = app.querySelector<HTMLButtonElement>("#hand-next")!;
    previous.disabled = busy || presenting || handPage === 0;
    next.disabled = busy || presenting || handPage === pages - 1;
    const jump = app.querySelector<HTMLButtonElement>("#hand-playable")!;
    const elsewhere = v.playable.filter(
      (id) => !visible.some((c) => c.id === id),
    ).length;
    jump.hidden = !elsewhere || v.turn !== v.me || v.phase !== "playing";
    jump.disabled = !canAct;
    jump.textContent = t("ui.handElsewhere", { count: elsewhere });
    // Choose a different group even if the current one already has playable cards.
    jump.onclick = () => {
      const index = v.hand.findIndex(
        (c) =>
          v.playable.includes(c.id) &&
          !visible.some((shown) => shown.id === c.id),
      );
      if (index >= 0) changeHandPage(Math.floor(index / handPageSize));
    };
    hand
      .querySelectorAll<HTMLButtonElement>("[data-card]")
      .forEach((el) =>
        el.addEventListener("click", () => playCard(el.dataset.card!)),
      );
    if (focusedCard)
      hand
        .querySelector<HTMLElement>(`[data-card="${focusedCard}"]`)
        ?.focus({ preventScroll: true });
  }

  return { beforeReplace, mount, render: renderHand };
}
