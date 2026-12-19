import type { View } from "../shared/types";
import { gameAudio } from "./audio";
import type { createCommands } from "./commands";
import * as motion from "./motion";
import { createPresentation, type PresentationUI } from "./presentation";
import { createUno } from "./uno";
import type { createRecovery } from "./recovery";
import type { createRenderer } from "./renderer";
import * as selectors from "./selectors";
import type { Transport } from "./transport";

interface ControllerOptions {
  session: Pick<
    ReturnType<typeof createRecovery>,
    "online" | "recovering" | "consumeSync"
  >;
  commands: Pick<ReturnType<typeof createCommands>, "busy" | "send">;
  transport: Pick<Transport, "connected" | "request">;
  ui: PresentationUI &
    Pick<
      ReturnType<typeof createRenderer>,
      "toast" | "observe" | "syncUnoButton" | "showUnoPress"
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
  let latest: View | null = null;
  const hidden = () => document.hidden;
  const uno = createUno({
    session,
    transport,
    current: () => latest,
    hidden,
    onPress() {
      gameAudio.pressUno();
      ui.showUnoPress();
    },
    toast: ui.toast,
  });

  const presentation = createPresentation({
    ui,
    motion,
    audio: gameAudio,
    setRoom,
    latest: () => latest,
    hidden,
    onAlign: uno.align,
  });

  function receive(v: View) {
    uno.observe(v);
    latest = v;
    ui.syncUnoButton();
    ui.observe(v);
    presentation.receive(v, session.consumeSync());
  }

  function controlFlags() {
    return {
      online: session.online,
      busy: commands.busy,
      presenting: presentation.presenting,
      recovering: session.recovering,
    };
  }
  async function action(a: selectors.OrdinaryAction) {
    const { displayed } = presentation;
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
      if (!r.ok) ui.render();
      return r.ok;
    } finally {
      finishPlay?.(accepted);
    }
  }

  function readBoard() {
    return {
      view: presentation.displayed,
      ...controlFlags(),
      roundOpening: presentation.roundOpening,
      freshCards: presentation.freshCards,
      unoNeeded: uno.needed,
    };
  }
  return {
    readBoard,
    receive,
    action,
    pressUno: uno.press,
    cancelPendingUno: uno.cancel,
    clearView() {
      latest = null;
      presentation.align(null);
    },
    disconnected: () => presentation.align(latest),
    hidden() {
      if (latest) presentation.align(latest);
    },
    resize: presentation.resize,
  };
}
