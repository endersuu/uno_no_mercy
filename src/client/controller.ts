import type { View } from "../shared/types";
import { gameAudio } from "./audio";
import type { createCommands } from "./commands";
import { t } from "./i18n";
import { createUno } from "./uno";
import type { createRecovery } from "./recovery";
import type { createRenderer } from "./renderer";
import * as selectors from "./selectors";
import type { Transport } from "./transport";
import {
  cancelMotion,
  describeEvent,
  settle,
  opening,
  transition,
} from "./motion";

interface ControllerOptions {
  session: Pick<
    ReturnType<typeof createRecovery>,
    "online" | "recovering" | "consumeSync"
  >;
  commands: Pick<ReturnType<typeof createCommands>, "busy" | "send">;
  transport: Pick<Transport, "connected" | "request">;
  ui: Pick<
    ReturnType<typeof createRenderer>,
    | "render"
    | "syncControls"
    | "toast"
    | "observe"
    | "closeChoices"
    | "setFeedback"
    | "announce"
    | "syncUnoButton"
    | "showUnoPress"
    | "renderHand"
  >;
  setRoom(room: string | null): void;
}

// Keep the original ordering of play ACKs, UNO presses and presentation.
// The hand reads the displayed view. UNO eligibility and stale choices follow
// the latest push, which may already be a few moves ahead.
export function createController({
  session,
  commands,
  transport,
  ui,
  setRoom,
}: ControllerOptions) {
  const { render, syncControls } = ui;
  let displayed: View | null = null;
  function setDisplayed(view: View | null) {
    displayed = view;
    setRoom(view?.room ?? null);
  }
  let presenting = false;
  let queue: { view: View; opening: boolean }[] = [];
  let roundOpening = false;

  let latest: View | null = null;
  let generation = 0;
  let motionAbort = new AbortController();
  let freshCards = new Set<string>();
  const uno = createUno({
    session,
    transport,
    current: () => latest ?? displayed,
    hidden: () => document.hidden,
    onPress() {
      gameAudio.pressUno();
      ui.showUnoPress();
    },
    toast: ui.toast,
  });

  function applyImmediately(
    v: View | null,
    audio: "cancel" | "preserve" = "cancel",
  ) {
    uno.align(v);
    generation++;
    motionAbort.abort();
    motionAbort = new AbortController();
    cancelMotion();
    if (audio === "cancel") gameAudio.cancelPending();
    roundOpening = false;
    queue = [];
    presenting = false;
    freshCards.clear();
    ui.closeChoices();
    setDisplayed(v);
    latest = v;
    ui.setFeedback(v && v.phase !== "waiting" ? describeEvent(v) : null);
    render();
  }
  async function presentQueue() {
    if (presenting) return;
    presenting = true;
    const run = generation;
    let lastPrevious: View | null = displayed;
    syncControls();
    try {
      while (queue.length && run === generation) {
        const item = queue.shift()!;
        const next = item.view;
        const previous = displayed;
        const isEvent =
          !!next.event &&
          previous?.phase === "playing" &&
          next.event.id !== previous.event?.id;
        if (item.opening) {
          roundOpening = true;
          setDisplayed(next);
          ui.setFeedback({
            title: t("ui.openingTitle"),
            detail: t("ui.openingDescription"),
            tone: "normal",
          });
          render(true);
          gameAudio.play("deal");
          await opening(next, motionAbort.signal, {
            reveal: () => gameAudio.opening(),
          });
          if (run !== generation) return;
          roundOpening = false;
        }
        if (isEvent) {
          ui.announce(describeEvent(next));
          gameAudio.event(next);
          await transition(previous!, next, motionAbort.signal, {
            effect: () => gameAudio.effect(next),
          });
          if (run !== generation) return;
        }
        freshCards = new Set(
          isEvent && (next.event!.drawn[next.me] > 0 || next.event!.swapped)
            ? next.hand
                .filter((c) => !previous!.hand.some((old) => old.id === c.id))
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
        render(true);
      }
    } catch {
      if (run === generation) applyImmediately(latest);
    } finally {
      if (run === generation) {
        presenting = false;
        render();
        if (displayed) {
          settle(lastPrevious, displayed);
          gameAudio.settled(lastPrevious, displayed);
        }
      }
    }
  }
  function receive(v: View) {
    uno.observe(v);
    latest = v;
    ui.syncUnoButton();
    ui.observe(v);
    const { restoringSeat, resync } = session.consumeSync();
    const freshOpening =
      v.phase === "playing" &&
      !v.event &&
      !restoringSeat &&
      v.pausedBy === null &&
      !v.disconnected &&
      !document.hidden &&
      (!displayed ||
        displayed.roundId !== v.roundId ||
        displayed.phase === "waiting");
    if (
      ((resync || !displayed || v.room !== displayed.room) && !freshOpening) ||
      v.phase === "waiting" ||
      v.pausedBy !== null ||
      v.disconnected ||
      v.closed ||
      document.hidden
    ) {
      applyImmediately(v);
      return;
    }
    queue.push({ view: v, opening: freshOpening });
    if (queue.length > 4) {
      applyImmediately(v);
      return;
    }
    void presentQueue();
  }

  function controlFlags() {
    return {
      online: session.online,
      busy: commands.busy,
      presenting,
      recovering: session.recovering,
    };
  }
  async function action(a: selectors.OrdinaryAction) {
    if (!displayed) return false;
    const revision = selectors.actionRevision(
      a.type,
      displayed,
      latest,
      controlFlags(),
    );
    if (revision === null) return false;
    const finishPlay =
      a.type === "play" ? uno.beginPlay(displayed, a.cardId) : undefined;
    let accepted = false;
    try {
      const r = await commands.send({
        type: "action",
        revision,
        action: a,
      });
      accepted = r.ok;
      if (!r.ok) render();
      return r.ok;
    } finally {
      finishPlay?.(accepted);
    }
  }

  function readBoard() {
    return {
      view: displayed,
      ...controlFlags(),
      roundOpening,
      freshCards: freshCards as ReadonlySet<string>,
      unoNeeded: uno.needed,
    };
  }
  return {
    readBoard,
    receive,
    action,
    pressUno: uno.press,
    cancelPendingUno: uno.cancel,
    clearView: () => applyImmediately(null),
    disconnected: () => applyImmediately(latest),
    hidden() {
      if (latest) applyImmediately(latest);
    },
    resize() {
      // The new coordinates invalidate the flight, but its landing sound can finish.
      if (presenting && latest) applyImmediately(latest, "preserve");
      else ui.renderHand();
    },
  };
}
