import type { View } from "../shared/types";
import type { GameAudio } from "./audio";
import { t } from "./i18n";
import { describeEvent } from "./motion";
import type { createRenderer } from "./renderer";

export type PresentationUI = Pick<
  ReturnType<typeof createRenderer>,
  | "render"
  | "renderHand"
  | "syncControls"
  | "closeChoices"
  | "setFeedback"
  | "announce"
>;

interface PresentationOptions {
  ui: PresentationUI;
  motion: Pick<
    typeof import("./motion"),
    "cancelMotion" | "opening" | "transition" | "settle"
  >;
  audio: Pick<
    GameAudio,
    "play" | "opening" | "event" | "effect" | "settled" | "cancelPending"
  >;
  setRoom(room: string | null): void;
  latest(): View | null;
  hidden(): boolean;
  onAlign(view: View | null): void;
}

interface SyncFlags {
  resync: boolean;
  restoringSeat: boolean;
}

// The running animation has already left the queue.
const MAX_WAITING = 4;

export function createPresentation({
  ui,
  motion,
  audio,
  setRoom,
  latest,
  hidden,
  onAlign,
}: PresentationOptions) {
  let displayed: View | null = null;
  let presenting = false;
  const queue: { view: View; opening: boolean }[] = [];
  let roundOpening = false;
  let generation = 0;
  let motionAbort = new AbortController();
  let freshCards = new Set<string>();

  function setDisplayed(view: View | null) {
    displayed = view;
    setRoom(view?.room ?? null);
  }

  function align(v: View | null, sound: "cancel" | "preserve" = "cancel") {
    onAlign(v);
    // Invalidate the run before abort can wake an outstanding await.
    generation++;
    motionAbort.abort();
    motionAbort = new AbortController();
    motion.cancelMotion();
    if (sound === "cancel") audio.cancelPending();
    roundOpening = false;
    queue.length = 0;
    presenting = false;
    freshCards.clear();
    ui.closeChoices();
    setDisplayed(v);
    ui.setFeedback(v && v.phase !== "waiting" ? describeEvent(v) : null);
    ui.render();
  }
  async function presentQueue() {
    if (presenting) return;
    presenting = true;
    const run = generation;
    let lastPrevious: View | null = displayed;
    ui.syncControls();
    try {
      while (queue.length && run === generation) {
        const item = queue.shift()!;
        const next = item.view;
        const previous = displayed;
        const { event } = next;
        const isEvent =
          !!event &&
          previous?.phase === "playing" &&
          event.id !== previous.event?.id;
        if (item.opening) {
          roundOpening = true;
          setDisplayed(next);
          ui.setFeedback({
            title: t("ui.openingTitle"),
            detail: t("ui.openingDescription"),
            tone: "normal",
          });
          ui.render(true);
          audio.play("deal");
          await motion.opening(next, motionAbort.signal, {
            reveal: () => {
              if (run === generation) audio.opening();
            },
          });
          if (run !== generation) return;
          roundOpening = false;
        }
        if (isEvent) {
          ui.announce(describeEvent(next));
          audio.event(next);
          await motion.transition(previous, next, motionAbort.signal, {
            effect: () => {
              if (run === generation) audio.effect(next);
            },
          });
          if (run !== generation) return;
        }
        freshCards = new Set(
          isEvent && (event.drawn[next.me] > 0 || event.swapped)
            ? next.hand
                .filter((c) => !previous.hand.some((old) => old.id === c.id))
                .map((c) => c.id)
            : [],
        );
        lastPrevious = previous;
        setDisplayed(next);
        if (
          !previous ||
          previous.phase === "waiting" ||
          (previous.phase === "finished" && next.phase === "playing")
        )
          ui.setFeedback(describeEvent(next));
        ui.render(true);
      }
    } catch {
      if (run === generation) align(latest());
    } finally {
      if (run === generation) {
        presenting = false;
        ui.render();
        if (displayed) {
          motion.settle(lastPrevious, displayed);
          audio.settled(lastPrevious, displayed);
        }
      }
    }
  }

  function receive(v: View, { restoringSeat, resync }: SyncFlags) {
    const background = hidden();
    const freshOpening =
      v.phase === "playing" &&
      !v.event &&
      !restoringSeat &&
      v.pausedBy === null &&
      !v.disconnected &&
      !background &&
      (!displayed ||
        displayed.roundId !== v.roundId ||
        displayed.phase === "waiting");
    if (
      ((resync || !displayed || v.room !== displayed.room) && !freshOpening) ||
      (!!displayed &&
        (v.me !== displayed.me || v.spectator !== displayed.spectator)) ||
      v.phase === "waiting" ||
      v.pausedBy !== null ||
      v.disconnected ||
      v.closed ||
      background
    ) {
      align(v);
      return;
    }
    queue.push({ view: v, opening: freshOpening });
    if (queue.length > MAX_WAITING) {
      align(v);
      return;
    }
    void presentQueue();
  }

  function resize() {
    // A change to the viewport invalidates coordinates, but the landing sound can finish.
    const view = latest();
    if (presenting && view) align(view, "preserve");
    else ui.renderHand();
  }
  return {
    receive,
    align,
    resize,
    get displayed() {
      return displayed;
    },
    get presenting() {
      return presenting;
    },
    get roundOpening() {
      return roundOpening;
    },
    get freshCards(): ReadonlySet<string> {
      return freshCards;
    },
  };
}
