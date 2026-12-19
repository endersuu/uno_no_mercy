import type { View } from "../shared/types";
import { t, translateMessage } from "./i18n";
import { canDeclareUno } from "./selectors";
import type { Transport } from "./transport";

interface UnoOptions {
  transport: Pick<Transport, "connected" | "request">;
  session: { readonly online: boolean; readonly recovering: boolean };
  current(): View | null;
  hidden(): boolean;
  onPress(): void;
  toast(message: string): void;
}

interface PendingPlay {
  room: string;
  roundId: string | null;
  actor: number;
  cardId: string;
  beforeEventId: number;
  acceptedEventId: number | null;
  acceptedHandId: string | null;
  done: Promise<boolean>;
  pressed: boolean;
  canceled: boolean;
}

export function createUno({
  transport,
  session,
  current,
  hidden,
  onPress,
  toast,
}: UnoOptions) {
  let pendingPlay: PendingPlay | null = null;
  let unoRequest: Promise<void> | null = null;
  let submittedUno: string | null = null;

  // Register before sending the play. A matching state can arrive before its
  // ACK. Only this play's completion may release a press made in that gap.
  function beginPlay(displayed: View, cardId: string) {
    cancel();
    let finish!: (accepted: boolean) => void;
    const done = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    const play: PendingPlay = {
      room: displayed.room,
      roundId: displayed.roundId,
      actor: displayed.me,
      cardId,
      beforeEventId: current()?.event?.id ?? displayed.event?.id ?? 0,
      acceptedEventId: null,
      acceptedHandId: null,
      done,
      pressed: false,
      canceled: false,
    };
    pendingPlay = play;
    return (accepted: boolean) => {
      if (pendingPlay === play) pendingPlay = null;
      finish(accepted);
    };
  }

  function eligible(view: View | null) {
    return canDeclareUno(view, {
      online: session.online,
      connected: transport.connected,
      recovering: session.recovering,
    });
  }

  function cancel() {
    if (pendingPlay) pendingPlay.canceled = true;
  }

  // A viewport change alone must not discard a physical press.
  function align(view: View | null) {
    if (!pendingPlay) return;
    if (
      !view ||
      !session.online ||
      hidden() ||
      view.pausedBy !== null ||
      view.disconnected ||
      view.room !== pendingPlay.room ||
      view.roundId !== pendingPlay.roundId ||
      view.me !== pendingPlay.actor ||
      view.spectator
    )
      cancel();
  }

  function observe(v: View) {
    const play = pendingPlay;
    if (!play || play.canceled) return;
    if (
      v.room !== play.room ||
      v.roundId !== play.roundId ||
      v.me !== play.actor ||
      v.spectator ||
      v.phase !== "playing" ||
      v.pausedBy !== null ||
      v.disconnected ||
      v.closed ||
      hidden()
    ) {
      play.canceled = true;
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
      if (!play.acceptedHandId) play.canceled = true;
    } else if (
      event &&
      event.id !== play.beforeEventId &&
      event.id !== play.acceptedEventId &&
      ["play", "draw", "challenge", "roulette"].includes(event.action)
    ) {
      // A later turn action closes this play's declaration window, even if a
      // subsequent 0 or 7 happens to give this player a different single card.
      play.canceled = true;
    }
    if (
      play.acceptedEventId !== null &&
      (!v.unoNeeded ||
        v.hand.length !== 1 ||
        v.hand[0].id !== play.acceptedHandId)
    )
      play.canceled = true;
  }

  function sameRound(view: View) {
    const now = current();
    return now?.room === view.room && now.roundId === view.roundId;
  }

  function declare(v: View) {
    if (unoRequest) return;
    const key = `${v.room}:${v.roundId}:${v.revision}`;
    if (submittedUno === key) return;
    submittedUno = key;
    // A direct declaration consumes any earlier press for this play. A late
    // play ACK must never retry a declaration that has since been rejected.
    if (pendingPlay?.pressed) cancel();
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
            "server.error.spectatorReadOnly",
            "server.error.roomClosed",
            "server.error.notSeated",
          ].includes(reply.message?.key ?? "");
          if (!invalidated && sameRound(v))
            toast(translateMessage(reply.message, t("ui.unoUnconfirmed")));
        }
        // Accepted state/events are the only confirmation. A catch or another
        // accepted move may have closed the window, so stale rejections are quiet.
      } catch {
        if (submittedUno === key) submittedUno = null;
        if (sameRound(v)) toast(t("ui.unoUnconfirmed"));
      }
    })();
    unoRequest = request;
    void request.finally(() => {
      if (unoRequest === request) unoRequest = null;
    });
  }

  function press() {
    const v = current();
    if (v?.spectator) return;
    onPress();
    if (!v) return;
    if (eligible(v)) {
      declare(v);
      return;
    }
    const play = pendingPlay;
    if (
      !play ||
      play.pressed ||
      play.canceled ||
      v.room !== play.room ||
      v.roundId !== play.roundId
    )
      return;
    play.pressed = true;
    // The same player may have just one card again after a swap. The old
    // press is valid only for the original accepted play and remaining card.
    void play.done.then((accepted) => {
      const now = current();
      if (
        accepted &&
        !play.canceled &&
        play.acceptedEventId !== null &&
        play.acceptedHandId &&
        now?.room === play.room &&
        now.roundId === play.roundId &&
        now.hand.length === 1 &&
        now.hand[0].id === play.acceptedHandId &&
        eligible(now)
      )
        declare(now);
    });
  }

  return {
    beginPlay,
    observe,
    press,
    cancel,
    align,
    get needed() {
      return eligible(current());
    },
  };
}
