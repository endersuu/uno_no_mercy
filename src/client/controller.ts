import type { View } from "../shared/types";
import { gameAudio } from "./audio";
import type { createCommands } from "./commands";
import { t, translateMessage } from "./i18n";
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
  const { render, syncControls, toast } = ui;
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
  interface PendingPlay {
    room: string;
    roundId: string | null;
    revision: number;
    actor: number;
    cardId: string;
    beforeEventId: number;
    acceptedEventId: number | null;
    acceptedHandId: string | null;
    done: Promise<boolean>;
    resolve: (accepted: boolean) => void;
    unoPressed: boolean;
    unoCanceled: boolean;
  }
  let pendingPlay: PendingPlay | null = null;
  let unoRequest: Promise<void> | null = null;
  let submittedUno: string | null = null;

  function applyImmediately(
    v: View | null,
    audio: "cancel" | "preserve" = "cancel",
  ) {
    if (
      !v ||
      !session.online ||
      document.hidden ||
      v.pausedBy !== null ||
      v.disconnected ||
      (pendingPlay &&
        (v.room !== pendingPlay.room || v.roundId !== pendingPlay.roundId))
    )
      cancelPendingUno();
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
    observePendingPlay(v);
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
      (!!displayed &&
        (v.me !== displayed.me || v.spectator !== displayed.spectator)) ||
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
    if (
      displayed.spectator &&
      !["watch", "seat", "transferHost", "start"].includes(a.type)
    )
      return false;
    const revision = selectors.actionRevision(
      a.type,
      displayed,
      latest,
      controlFlags(),
    );
    if (revision === null) return false;
    let play: PendingPlay | null = null;
    if (a.type === "play") {
      let resolve!: PendingPlay["resolve"];
      const done = new Promise<boolean>((complete) => {
        resolve = complete;
      });
      if (pendingPlay) pendingPlay.unoCanceled = true;
      play = {
        room: displayed.room,
        roundId: displayed.roundId,
        revision: displayed.revision,
        actor: displayed.me,
        cardId: a.cardId,
        beforeEventId: latest?.event?.id ?? displayed.event?.id ?? 0,
        acceptedEventId: null,
        acceptedHandId: null,
        done,
        resolve,
        unoPressed: false,
        unoCanceled: false,
      };
      pendingPlay = play;
    }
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
      if (play) {
        if (pendingPlay === play) pendingPlay = null;
        play.resolve(accepted);
      }
    }
  }
  function canDeclareUno(v: View | null): boolean {
    return selectors.canDeclareUno(v, {
      online: session.online,
      connected: transport.connected,
      recovering: session.recovering,
    });
  }
  function cancelPendingUno() {
    if (pendingPlay) pendingPlay.unoCanceled = true;
  }
  function observePendingPlay(v: View) {
    const play = pendingPlay;
    if (!play || play.unoCanceled) return;
    if (
      v.room !== play.room ||
      v.roundId !== play.roundId ||
      v.phase !== "playing" ||
      v.pausedBy !== null ||
      v.disconnected ||
      v.closed ||
      document.hidden
    ) {
      play.unoCanceled = true;
      return;
    }
    const event = v.event;
    if (
      event?.action === "play" &&
      event.actor === play.actor &&
      event.card?.id === play.cardId
    ) {
      play.acceptedEventId = event.id;
      play.acceptedHandId =
        v.hand.length === 1 && v.unoNeeded ? v.hand[0].id : null;
      if (!play.acceptedHandId) play.unoCanceled = true;
    } else if (
      event &&
      event.id !== play.beforeEventId &&
      event.id !== play.acceptedEventId &&
      ["play", "draw", "challenge", "roulette"].includes(event.action)
    ) {
      // A later turn action closes this play's declaration window, even if a
      // subsequent 0 or 7 happens to give this player a different single card.
      play.unoCanceled = true;
    }
    if (
      play.acceptedEventId !== null &&
      (!v.unoNeeded ||
        v.hand.length !== 1 ||
        v.hand[0].id !== play.acceptedHandId)
    )
      play.unoCanceled = true;
  }

  function declareUno() {
    const v = latest ?? displayed;
    if (!v || !canDeclareUno(v) || unoRequest) return;
    const key = `${v.room}:${v.roundId}:${v.revision}`;
    if (submittedUno === key) return;
    submittedUno = key;
    // This is deliberately separate from commands.send(): a manual UNO call must not
    // wait for card animation or disable the local sound button.
    const request = (async () => {
      try {
        const reply = await transport.request(
          { type: "action", revision: v.revision, action: { type: "uno" } },
          6000,
        );
        if (!reply.ok) {
          if (submittedUno === key) submittedUno = null;
          const invalidated = [
            "server.error.staleState",
            "server.error.unoOneCard",
            "server.error.roundFinished",
            "server.error.notPlaying",
            "server.error.eliminated",
            "server.error.paused",
            "server.error.spectator",
            "server.error.roomClosed",
            "server.error.notSeated",
          ].includes(reply.message?.key ?? "");
          if (
            !invalidated &&
            latest?.room === v.room &&
            latest.roundId === v.roundId
          )
            toast(translateMessage(reply.message, t("ui.unoUnconfirmed")));
        }
        // Accepted state/events are the only confirmation. A catch or another
        // accepted move may have closed the window, so stale rejections are quiet.
      } catch {
        if (submittedUno === key) submittedUno = null;
        if (latest?.room === v.room && latest.roundId === v.roundId)
          toast(t("ui.unoUnconfirmed"));
      }
    })();
    unoRequest = request;
    void request.finally(() => {
      if (unoRequest === request) unoRequest = null;
    });
  }
  function pressUno() {
    if ((latest ?? displayed)?.spectator) return;
    gameAudio.pressUno();
    ui.showUnoPress();
    const v = latest ?? displayed;
    if (canDeclareUno(v)) {
      declareUno();
      return;
    }
    const play = pendingPlay;
    if (
      !play ||
      play.unoPressed ||
      play.unoCanceled ||
      !v ||
      v.room !== play.room ||
      v.roundId !== play.roundId
    )
      return;
    play.unoPressed = true;
    // Only this already-sent play can fulfill this physical press. Never carry
    // a tap over to a later play, a failed play, or the next round.
    void play.done.then((accepted) => {
      const current = latest ?? displayed;
      if (
        accepted &&
        !play.unoCanceled &&
        play.acceptedEventId !== null &&
        play.acceptedHandId &&
        current?.room === play.room &&
        current.roundId === play.roundId &&
        current.hand.length === 1 &&
        current.hand[0].id === play.acceptedHandId
      )
        declareUno();
    });
  }

  function readBoard() {
    return {
      view: displayed,
      ...controlFlags(),
      roundOpening,
      freshCards: freshCards as ReadonlySet<string>,
      unoNeeded: canDeclareUno(latest ?? displayed),
    };
  }
  return {
    readBoard,
    receive,
    action,
    pressUno,
    cancelPendingUno,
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
