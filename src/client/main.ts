import { createTransport } from "./transport";
import { createRecovery } from "./recovery";
import { createCommands } from "./commands";
import { createDebugExport } from "./debug-export";
import type { View, Reply } from "../shared/types";
import * as selectors from "./selectors";
import { t, getLocale, translateMessage } from "./i18n";
import { createRenderer, type RenderState } from "./renderer";
import { gameAudio } from "./audio";
import { collectAnalytics } from "./analytics";
import "./style.css";
import "./feedback.css";
import "./viewport.css";
import {
  cancelMotion,
  describeEvent,
  settle,
  opening,
  transition,
} from "./motion";

const app = document.querySelector<HTMLDivElement>("#app")!;

function readScreen(): RenderState {
  return {
    view: state,
    ...controlFlags(),
    pendingAction: commands.pendingAction,
    roundOpening,
    freshCards,
    unoNeeded: canDeclareUno(latest ?? state),
    exporting: debugExport.exporting,
    get selectedRound() {
      return state ? debugExport.selectedRound(state) : undefined;
    },
    get invitedRoom() {
      return session.room;
    },
    get nickname() {
      return session.name;
    },
    sound: { enabled: gameAudio.enabled, ready: gameAudio.ready },
  };
}

const ui = createRenderer(app, readScreen, {
  action,
  pressUno,
  cancelPendingUno,
  enter: (name) => session.enter(name),
  newRoom: () => session.newRoom(),
  leave: (room) => session.leave(room),
  selectRound: (roundId) => debugExport.select(roundId),
  download: (roundId) => debugExport.download(roundId),
  toggleSound() {
    if (gameAudio.enabled && !gameAudio.ready) {
      void gameAudio.preview().then(updateSoundButton);
      return;
    }
    gameAudio.setEnabled(!gameAudio.enabled);
    updateSoundButton();
    if (gameAudio.enabled) void gameAudio.preview().then(updateSoundButton);
  },
  async previewSound() {
    gameAudio.setEnabled(true);
    await gameAudio.repairAndPreview();
    updateSoundButton();
    toast(
      gameAudio.ready ? t("ui.soundPreviewDone") : t("ui.soundUnavailable"),
    );
  },
});

const { render, toast, syncControls, syncDebugControls, updateSoundButton } =
  ui;
const transport = createTransport(collectAnalytics(), {
  connect: () => session.connect(),
  disconnect: () => session.disconnect(),
  state: receive,
});
const commands = createCommands(transport, {
  syncControls,
  render,
  toast,
  requestFailed,
});
const debugExport = createDebugExport(transport, {
  syncControls: syncDebugControls,
  toast,
  requestFailed,
});
const session = createRecovery({
  commands,
  now: Date.now,
  schedule(run, delayMs) {
    const timer = setTimeout(run, delayMs);
    return () => clearTimeout(timer);
  },
  roomFromUrl: () => new URL(location.href).searchParams.get("room"),
  replaceRoom(room) {
    history.replaceState(
      null,
      "",
      room ? "/?room=" + encodeURIComponent(room) : "/",
    );
  },
  get(key) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      toast(t("ui.storageFailure"));
    }
  },
  remove(key) {
    try {
      sessionStorage.removeItem(key);
    } catch {
      toast(t("ui.storageFailure"));
    }
  },
  render,
  clearView: () => applyImmediately(null),
  disconnected: () => applyImmediately(latest),
  recoveryFailed: () => toast(t("ui.recoveryFailed")),
});
let state: View | null = null;
function setDisplayed(view: View | null) {
  state = view;
  debugExport.setRoom(view?.room ?? null);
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
  let lastPrevious: View | null = state;
  syncControls();
  try {
    while (queue.length && run === generation) {
      const item = queue.shift()!;
      const next = item.view;
      const previous = state;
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
      if (state) {
        settle(lastPrevious, state);
        gameAudio.settled(lastPrevious, state);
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
    (!state || state.roundId !== v.roundId || state.phase === "waiting");
  if (
    ((resync || !state || v.room !== state.room) && !freshOpening) ||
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

function requestFailed(reply: Extract<Reply, { ok: false }>) {
  toast(
    translateMessage(
      reply.message,
      getLocale() === "zh-CN" ? reply.error : t("ui.requestFailed"),
    ),
  );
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
  if (!state) return false;
  const revision = selectors.actionRevision(
    a.type,
    state,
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
      room: state.room,
      roundId: state.roundId,
      revision: state.revision,
      actor: state.me,
      cardId: a.cardId,
      beforeEventId: latest?.event?.id ?? state.event?.id ?? 0,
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
  const v = latest ?? state;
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
  gameAudio.pressUno();
  ui.showUnoPress();
  const v = latest ?? state;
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
    const current = latest ?? state;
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

gameAudio.subscribeState(updateSoundButton);
setInterval(ui.countdown, 500);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && latest) applyImmediately(latest);
  if (!document.hidden) updateSoundButton();
});
let viewportFrame = 0;
let viewportWidth = window.innerWidth;
let viewportHeight = 0;
function syncViewport() {
  const visual = window.visualViewport;
  // Preserve pinch zoom. On Safari, the visible height also follows the address
  // bar and keyboard, which can be smaller than the layout viewport.
  if (visual && Math.abs(visual.scale - 1) > 0.01) return;
  const height = Math.floor(visual?.height ?? window.innerHeight);
  const width = window.innerWidth;
  const changed = height !== viewportHeight || width !== viewportWidth;
  viewportHeight = height;
  viewportWidth = width;
  document.documentElement.style.setProperty(
    "--game-viewport-height",
    `${height}px`,
  );
  if (!changed) return;
  // A keyboard/address-bar resize invalidates animation coordinates, not the
  // accepted game event. Let its scheduled deal/landing sound finish normally.
  if (presenting && latest) applyImmediately(latest, "preserve");
  else ui.renderHand();
}
function queueViewportSync() {
  cancelAnimationFrame(viewportFrame);
  viewportFrame = requestAnimationFrame(syncViewport);
}
window.addEventListener("resize", queueViewportSync);
window.visualViewport?.addEventListener("resize", queueViewportSync);
syncViewport();

function unlockSound(event: Event) {
  // These controls own activation: a capture listener must not turn "enable"
  // into "mute" by changing ready before their click handler runs.
  if (
    event.target instanceof Element &&
    event.target.closest("#toggle-sound, #preview-sound")
  )
    return;
  void gameAudio.unlock(true).then(updateSoundButton);
}
document.addEventListener(
  "pointerdown",
  (event) => {
    if (event.pointerType === "mouse") unlockSound(event);
  },
  { capture: true },
);
document.addEventListener(
  "pointerup",
  (event) => {
    if (event.pointerType !== "mouse") unlockSound(event);
  },
  { capture: true },
);
// Touch activation is granted on release; click also covers accessible controls.
for (const event of ["touchend", "click", "keydown"])
  document.addEventListener(event, unlockSound, { capture: true });
window.addEventListener("storage", (e) => {
  if (e.key === "uno-audio") {
    gameAudio.setEnabled(e.newValue !== "off");
    updateSoundButton();
  }
});
render();
transport.connect();
