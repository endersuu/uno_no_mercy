import { io } from "socket.io-client";
import {
  COLORS,
  RECONNECT_GRACE_MS,
  type Card,
  type View,
  type Reply,
  type Action,
  type RoomAction,
  type PlayerView,
} from "../shared/types";
import { getRules, getCardGuide } from "./rules";
import {
  t,
  getLocale,
  getLanguagePreference,
  setLanguagePreference,
  colorName,
  translateMessage,
  type LanguagePreference,
} from "./i18n";
import { gameAudio } from "./audio";
import { cardMarkup, cardLabel } from "./cards";
import { activityMarkup, describeActivity } from "./activity";
import { collectAnalytics } from "./analytics";
import "./style.css";
import "./feedback.css";
import "./viewport.css";
import { layoutHand } from "./hand-layout";
import {
  cancelMotion,
  describeEvent,
  settle,
  opening,
  transition,
  type Feedback,
} from "./motion";
declare const __APP_VERSION__: string;
declare const __BUILD_COMMIT__: string;
// Direct esbuild fixtures do not use Vite's build-time metadata.
const appVersion =
  typeof __APP_VERSION__ === "string" ? `v${__APP_VERSION__}` : null;
const buildCommit =
  typeof __BUILD_COMMIT__ === "string" ? __BUILD_COMMIT__ : "local";
const app = document.querySelector<HTMLDivElement>("#app")!;
const announcement = document.createElement("div");
announcement.id = "game-announcement";
announcement.className = "sr-only";
announcement.setAttribute("role", "status");
announcement.setAttribute("aria-live", "polite");
document.body.append(announcement);
const socket = io({
  autoConnect: false,
  auth: { analytics: collectAnalytics() },
});
let state: View | null = null,
  busy = false,
  online = false,
  joining = false;
let pending: Card | null = null;
let colorRevision: number | null = null;
let targetChoice: {
  action: Extract<Action, { type: "play" | "catch" }>;
  revision: number;
  targets: number[];
} | null = null;
let presenting = false;
let queue: { view: View; opening: boolean }[] = [];
let roundOpening = false;
let handPage = 0;
let handPageSize = 1;
let handRound: string | null = null;
let handObserver: ResizeObserver | null = null;
let restoringSeat = false;
let debugSelection: { room: string; roundId: string } | null = null;
let debugRequest: { room: string; roundId: string } | null = null;
interface Recovery {
  room: string;
  token: string;
  name: string;
  until: number;
  timer?: ReturnType<typeof setTimeout>;
}
let recovery: Recovery | null = null;
let stoppedRecoveryRoom: string | null = null;
function cancelRecovery() {
  if (recovery?.timer) clearTimeout(recovery.timer);
  recovery = null;
}
function retryRecovery(attempt: Recovery) {
  if (recovery !== attempt) return;
  if (attempt.timer) clearTimeout(attempt.timer);
  if (Date.now() >= attempt.until) {
    stoppedRecoveryRoom = attempt.room;
    cancelRecovery();
    applyImmediately(null);
    toast(t("ui.recoveryFailed"));
    return;
  }
  attempt.timer = setTimeout(() => {
    if (recovery !== attempt) return;
    if (
      roomFromUrl() !== attempt.room ||
      get(`uno-token-${attempt.room}`) !== attempt.token
    ) {
      cancelRecovery();
      render();
      return;
    }
    if (online && !joining) void enter("join", attempt.name, attempt.room);
    else retryRecovery(attempt);
  }, 1500);
}
let latest: View | null = null;
let generation = 0;
let motionAbort = new AbortController();
let resync = true;
let feedback: Feedback | null = null;
let freshCards = new Set<string>();
let pendingAction: Action | null = null;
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
let unoPressCount = 0;
let unoPressedAt = -Infinity;
let unoVisualTimer: ReturnType<typeof setTimeout>;
let toastTimer: ReturnType<typeof setTimeout>;
let renderedLanguage = "";
let renderedPreference = "";
function syncControls() {
  app.classList.toggle("is-pending", busy);
  app.dataset.animating = String(presenting);
  updateTurnUI();
  syncDebugControls();
  syncUnoButton();
  if (busy || presenting || recovery) {
    app
      .querySelectorAll<HTMLButtonElement>(
        ".hand button, .hand-actions button:not(#uno), .hand-navigation button, .play-controls button:not(#uno), #rematch, #ready, #start-game, #entry button",
      )
      .forEach((el) => (el.disabled = true));
  }
  const status = app.querySelector(".table-status");
  if (status && busy && pendingAction)
    status.textContent =
      pendingAction.type === "play"
        ? t("ui.actionPlaying")
        : pendingAction.type === "draw"
          ? t("ui.actionDrawing")
          : pendingAction.type === "challenge"
            ? t("ui.actionChallenge")
            : t("ui.actionPending");
  if (pendingAction?.type === "play")
    app
      .querySelector(`[data-card="${pendingAction.cardId}"]`)
      ?.classList.add("pending-card");
}
function announce(message: Feedback) {
  feedback = message;
  const box = app.querySelector<HTMLElement>(".action-receipt");
  if (box) {
    box.dataset.tone = message.tone;
    box.querySelector("b")!.textContent = message.title;
    box.querySelector("p")!.textContent = message.detail;
  }
  document.querySelector("#game-announcement")!.textContent =
    `${message.title} ${message.detail}`;
}
function applyImmediately(
  v: View | null,
  audio: "cancel" | "preserve" = "cancel",
) {
  if (
    !v ||
    !online ||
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
  closeChoices();
  state = v;
  latest = v;
  if (v) feedback = v.phase === "waiting" ? null : describeEvent(v);
  else feedback = null;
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
        state = next;
        feedback = {
          title: t("ui.openingTitle"),
          detail: t("ui.openingDescription"),
          tone: "normal",
        };
        render(true);
        gameAudio.play("deal");
        await opening(next, motionAbort.signal, {
          reveal: () => gameAudio.opening(),
        });
        if (run !== generation) return;
        roundOpening = false;
      }
      if (isEvent) {
        announce(describeEvent(next));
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
      state = next;
      if (
        !previous ||
        previous.phase === "waiting" ||
        (previous.phase === "finished" && next.phase === "playing")
      )
        feedback = describeEvent(next);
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
  syncUnoButton();
  if (
    (targetChoice && targetChoice.revision !== v.revision) ||
    (colorRevision !== null && colorRevision !== v.revision)
  )
    closeChoices();
  const freshOpening =
    v.phase === "playing" &&
    !v.event &&
    !restoringSeat &&
    v.pausedBy === null &&
    !v.disconnected &&
    !document.hidden &&
    (!state || state.roundId !== v.roundId || state.phase === "waiting");
  restoringSeat = false;
  if (v.phase !== "playing" || v.pausedBy !== null || v.disconnected)
    closeChoices();
  if (
    ((resync || !state || v.room !== state.room) && !freshOpening) ||
    v.phase === "waiting" ||
    v.pausedBy !== null ||
    v.disconnected ||
    v.closed ||
    document.hidden
  ) {
    resync = false;
    applyImmediately(v);
    return;
  }
  resync = false;
  queue.push({ view: v, opening: freshOpening });
  if (queue.length > 4) {
    applyImmediately(v);
    return;
  }
  void presentQueue();
}
const tx = (key: string, params?: Record<string, string | number>) =>
  esc(t(key, params));
const playerName = (player?: PlayerView) =>
  player
    ? translateMessage(player.nameMessage, player.name)
    : t("ui.otherPlayer");
const roomFromUrl = () => new URL(location.href).searchParams.get("room");
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const dialog = (id: string) =>
  document.querySelector<HTMLDialogElement>(`#${id}`)!;
const get = (k: string) => {
  try {
    return sessionStorage.getItem(k);
  } catch {
    return null;
  }
};
const set = (k: string, v: string) => {
  try {
    sessionStorage.setItem(k, v);
  } catch {
    toast(t("ui.storageFailure"));
  }
};
function toast(message: string) {
  const el = document.querySelector<HTMLElement>("#toast")!;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 4500);
}
async function command(data: object, recovering = false): Promise<Reply> {
  if (!socket.connected) {
    toast(t("ui.networkOffline"));
    return { ok: false, error: "offline" };
  }
  busy = true;
  syncControls();
  try {
    const r = (await socket
      .timeout(6000)
      .emitWithAck("command", data)) as Reply;
    if (!r.ok && !(recovering && r.message?.key === "server.error.seatInUse"))
      toast(
        translateMessage(
          r.message,
          getLocale() === "zh-CN" ? r.error : t("ui.requestFailed"),
        ),
      );
    return r;
  } catch {
    toast(t("ui.requestUnconfirmed"));
    socket.disconnect().connect();
    return { ok: false, error: "timeout" };
  } finally {
    busy = false;
    render();
  }
}
async function action(a: RoomAction) {
  if (
    !state ||
    busy ||
    recovery ||
    (presenting && !["pause", "resume"].includes(a.type))
  )
    return false;
  if (!["pause", "resume", "rematch", "ready", "start"].includes(a.type))
    pendingAction = a as Action;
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
    const r = await command({
      type: "action",
      revision: ["pause", "resume"].includes(a.type)
        ? (latest?.revision ?? state.revision)
        : state.revision,
      action: a,
    });
    accepted = r.ok;
    if (!r.ok) render();
    return r.ok;
  } finally {
    pendingAction = null;
    if (play) {
      if (pendingPlay === play) pendingPlay = null;
      play.resolve(accepted);
    }
  }
}
function canDeclareUno(v: View | null): boolean {
  return (
    !!v &&
    v.phase === "playing" &&
    v.hand.length === 1 &&
    v.unoNeeded &&
    !v.players[v.me].eliminated &&
    v.pausedBy === null &&
    !v.disconnected &&
    online &&
    socket.connected &&
    !recovery
  );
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
function syncUnoButton() {
  const button = app.querySelector<HTMLButtonElement>("#uno");
  if (!button) return;
  const needed = canDeclareUno(latest ?? state);
  button.disabled = false;
  button.dataset.needed = String(needed);
  button.dataset.pressCount = String(unoPressCount);
  button.title = t("ui.unoPressHint");
  const hint = app.querySelector("#uno-hint");
  if (hint)
    hint.textContent = t(needed ? "ui.unoNeededHint" : "ui.unoShortHint");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = reduced ? 120 : 380;
  const elapsed = performance.now() - unoPressedAt;
  button.classList.toggle("is-pressed", elapsed < duration);
  if (
    elapsed >= duration ||
    button.dataset.animatedPress === String(unoPressCount)
  )
    return;
  button.dataset.animatedPress = String(unoPressCount);
  const cap = button.querySelector<HTMLElement>(".uno-cap")!;
  cap.getAnimations().forEach((animation) => animation.cancel());
  const animation = cap.animate(
    reduced
      ? [{ transform: "translateY(6px)" }, { transform: "translateY(0)" }]
      : [
          { transform: "translateY(0) scale(1)", offset: 0 },
          { transform: "translateY(9px) scale(.97)", offset: 0.18 },
          { transform: "translateY(-4px) scale(1.035)", offset: 0.46 },
          { transform: "translateY(2px) scale(.995)", offset: 0.7 },
          { transform: "translateY(-1px) scale(1.01)", offset: 0.86 },
          { transform: "translateY(0) scale(1)", offset: 1 },
        ],
    { duration, easing: "ease-out" },
  );
  // A state update can replace this node while the cap is bouncing. Resume at
  // the same point instead of cutting off the press or starting it over.
  animation.currentTime = Math.max(0, elapsed);
  clearTimeout(unoVisualTimer);
  unoVisualTimer = setTimeout(syncUnoButton, duration - elapsed + 5);
}
function declareUno() {
  const v = latest ?? state;
  if (!v || !canDeclareUno(v) || unoRequest) return;
  const key = `${v.room}:${v.roundId}:${v.revision}`;
  if (submittedUno === key) return;
  submittedUno = key;
  // This is deliberately separate from command(): a manual UNO call must not
  // wait for card animation or disable the local sound button.
  const request = (async () => {
    try {
      const reply = (await socket.timeout(6000).emitWithAck("command", {
        type: "action",
        revision: v.revision,
        action: { type: "uno" },
      })) as Reply;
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
  unoPressCount++;
  unoPressedAt = performance.now();
  syncUnoButton();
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
function syncDebugControls() {
  const exporting = !!debugRequest && debugRequest.room === state?.room;
  const button = app.querySelector<HTMLButtonElement>("#export-debug");
  const select = app.querySelector<HTMLSelectElement>("#debug-round");
  if (button) {
    button.disabled = !online || exporting || !select?.value;
    button.textContent = exporting
      ? t("ui.debugExporting")
      : t("ui.debugExport");
    button.setAttribute("aria-busy", String(exporting));
  }
  if (select) select.disabled = exporting;
}
async function exportDebug() {
  const roundId = app.querySelector<HTMLSelectElement>("#debug-round")?.value;
  if (!state || !roundId || debugRequest) return;
  if (!socket.connected) {
    toast(t("ui.debugOffline"));
    return;
  }
  const request = { room: state.room, roundId };
  debugRequest = request;
  syncDebugControls();
  try {
    const reply = (await socket.timeout(20_000).emitWithAck("command", {
      type: "debug-export",
      roundId,
    })) as Reply;
    if (debugRequest !== request || state?.room !== request.room) return;
    if (!reply.ok) {
      toast(
        translateMessage(
          reply.message,
          getLocale() === "zh-CN" ? reply.error : t("ui.requestFailed"),
        ),
      );
      return;
    }
    const snapshot = reply.snapshot;
    if (
      !snapshot ||
      snapshot.room !== request.room ||
      snapshot.round.roundId !== request.roundId
    ) {
      toast(t("ui.debugMissing"));
      return;
    }
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(snapshot, null, 2)], {
        type: "application/json;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    const safeId = snapshot.round.roundId.replace(/[^a-zA-Z0-9_-]/g, "_");
    link.href = url;
    link.download = `uno-round-${snapshot.round.round}-${safeId}.json`;
    link.hidden = true;
    document.body.append(link);
    try {
      link.click();
    } finally {
      // Safari may consume the Blob URL after the click handler has finished.
      setTimeout(() => {
        link.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
    }
    toast(snapshot.complete ? t("ui.debugDone") : t("ui.debugPartial"));
  } catch {
    if (debugRequest === request && state?.room === request.room)
      toast(t("ui.debugFailed"));
  } finally {
    if (debugRequest === request) {
      debugRequest = null;
      syncDebugControls();
    }
  }
}
function card(c: Card, button = false, enabled = false) {
  return cardMarkup(c, button, enabled, freshCards.has(c.id));
}
function turnInfo(v: View) {
  if (recovery)
    return {
      mode: "paused",
      title: t("ui.turnReconnecting"),
      hint: t("ui.turnReconnectHint"),
      icon: "Ⅱ",
    };
  if (v.phase === "finished")
    return {
      mode: "finished",
      title: t("ui.roundFinished"),
      hint: t("ui.nextRoundHint"),
      icon: "✓",
    };
  if (!online || v.disconnected || v.pausedBy !== null)
    return {
      mode: "paused",
      title: t("ui.gamePaused"),
      hint: v.disconnected ? t("ui.disconnectedHint") : t("ui.pausedHint"),
      icon: "Ⅱ",
    };
  if (busy || presenting)
    return {
      mode: "resolving",
      title: roundOpening
        ? t("ui.openingPending")
        : busy
          ? t("ui.actionPending")
          : t("ui.resolvingMove"),
      hint: t("ui.resolvingHint"),
      icon: "⋯",
    };
  if (v.players[v.me].eliminated)
    return {
      mode: "spectating",
      title: t("ui.spectatingTitle"),
      hint: t("ui.spectatingHint", { name: playerName(v.players[v.turn]) }),
      icon: "◉",
    };
  if (v.turn !== v.me)
    return {
      mode: "opponent",
      title: t("ui.otherTurn", { name: playerName(v.players[v.turn]) }),
      hint: t("ui.otherTurnHint"),
      icon: "◷",
    };
  return {
    mode: "mine",
    title: t("ui.yourTurnTitle"),
    hint: v.roulette
      ? t("ui.rouletteHint")
      : v.penalty
        ? t(v.challenge ? "ui.penaltyChallengeHint" : "ui.penaltyHint", {
            penalty: v.penalty,
          })
        : v.playable.length
          ? t("ui.playableHint", { count: v.playable.length })
          : t("ui.noPlayableHint"),
    icon: "➜",
  };
}
function updateTurnUI() {
  if (!state) return;
  const info = turnInfo(state),
    game = app.querySelector<HTMLElement>(".game");
  if (game) game.dataset.turn = info.mode;
  const banner = app.querySelector(".turn-banner");
  if (banner) {
    banner.querySelector("b")!.textContent = info.title;
    banner.querySelector("b")!.title = info.title;
    banner.querySelector("p")!.textContent = info.hint;
    banner.querySelector(".turn-icon")!.textContent = info.icon;
  }
  const tag = app.querySelector(".hand-turn-tag");
  if (tag)
    tag.textContent =
      info.mode === "mine"
        ? t("ui.yourTurnShort")
        : info.mode === "opponent"
          ? t("ui.waitTurn")
          : info.mode === "spectating"
            ? t("ui.spectatingShort")
            : info.mode === "paused"
              ? t("ui.pausedShort")
              : info.mode === "finished"
                ? t("ui.finishedShort")
                : t("ui.resolvingShort");
}
function soundLabel() {
  return !gameAudio.enabled
    ? t("ui.soundOff")
    : gameAudio.ready
      ? t("ui.soundOn")
      : t("ui.soundEnable");
}
function soundButtonContent() {
  return `<span class="sound-label">${esc(soundLabel())}</span><span class="sound-symbol" aria-hidden="true" data-enabled="${gameAudio.enabled}"></span>`;
}
function updateSoundButton() {
  const b = document.querySelector<HTMLButtonElement>("#toggle-sound");
  if (b) {
    b.innerHTML = soundButtonContent();
    b.setAttribute("aria-pressed", String(gameAudio.enabled));
    b.title = gameAudio.enabled
      ? gameAudio.ready
        ? t("ui.soundMuteHint")
        : t("ui.soundActivateHint")
      : t("ui.soundUnmuteHint");
  }
}
gameAudio.subscribeState(updateSoundButton);

function languageSelect() {
  const preference = getLanguagePreference();
  return `<label class="language-control"><span class="sr-only">${tx("ui.language")}</span><select id="language-select" class="language-select" aria-label="${tx("ui.language")}">${[
    ["auto", t("ui.languageAuto")],
    ["zh-CN", "中文"],
    ["en", "English"],
    ["ja", "日本語"],
  ]
    .map(
      ([value, label]) =>
        `<option value="${value}" ${preference === value ? "selected" : ""}>${esc(label)}</option>`,
    )
    .join("")}</select></label>`;
}
function header() {
  const version = appVersion ?? t("ui.development");
  return `<header><a href="/" class="brand" id="brand"><span class="brand-mark">U<span>!</span></span><span class="brand-title">UNO<small>NO MERCY</small></span><span class="app-version" id="app-version" title="${tx("ui.version", { version, commit: buildCommit })}" aria-label="${tx("ui.versionLabel", { version, commit: buildCommit })}"><span>${esc(version)}</span><span>${esc(buildCommit)}</span></span></a><div class="header-actions"><span class="connection"><i class="${online ? "" : "off"}"></i>${tx(online ? "ui.connected" : "ui.connecting")}</span>${languageSelect()}<button class="ghost compact sound-toggle" id="toggle-sound" aria-label="${tx("ui.soundToggle")}" aria-pressed="${gameAudio.enabled}">${soundButtonContent()}</button><button class="ghost compact" id="open-rules">${tx("ui.rules")}</button>${state ? `<button class="ghost compact" id="leave-room">${tx("ui.leave")}</button>` : ""}</div></header>`;
}
function home() {
  const room = roomFromUrl();
  return `<main class="landing"><section class="intro"><span class="eyebrow"><i></i> ${tx("ui.homeEyebrow")}</span><h1>${tx("ui.homeTitle")}<br><span>${tx("ui.homeTitleAccent")}</span></h1><p class="intro-copy">${tx("ui.homeLead")}<br>${tx("ui.homeLeadSecond")}</p><div class="hero-cards" aria-hidden="true">${card({ id: "a", kind: "number", color: "green", value: 7 })}${card({ id: "b", kind: "wild10", color: null })}${card({ id: "c", kind: "draw4", color: "red" })}</div><div class="pills"><span>${tx("ui.playersBadge")}</span><span>${tx("ui.noLogin")}</span><span>${tx("ui.deckBadge")}</span></div></section><section class="entry-panel"><span class="eyebrow">${tx(room ? "ui.invitedEyebrow" : "ui.createEyebrow")}</span><h2>${tx(room ? "ui.joinTitle" : "ui.createTitle")}</h2><p class="muted" ${recovery ? 'id="reconnect-status" role="status"' : ""}>${tx(recovery ? "ui.recoveryDescription" : room ? "ui.joinDescription" : "ui.createDescription")}</p><form id="entry"><label for="name">${tx("ui.nickname")} <span>${tx("ui.optional")}</span></label><input id="name" name="name" maxlength="16" placeholder="${tx("ui.nicknamePlaceholder")}" value="${esc(get("uno-name") ?? "")}" autocomplete="nickname"><button class="primary wide" type="submit" ${!online || busy || recovery ? "disabled" : ""}>${tx(recovery ? "ui.restoringSeat" : busy ? "ui.entering" : room ? "ui.joinRoom" : "ui.createRoom")}</button></form><p class="small-note">${tx("ui.privacyNotice")}</p><div class="entry-divider"></div><div class="entry-detail"><span>01</span><div><b>${tx("ui.capacityTitle")}</b><p>${tx("ui.capacityDescription")}</p></div></div><div class="entry-detail"><span>02</span><div><b>${tx("ui.startTitle")}</b><p>${tx("ui.startDescription")}</p></div></div>${room ? `<button class="text-button" id="new-room">${tx("ui.createOwnRoom")}</button>` : `<p class="small-note">${tx("ui.homeFootnote")}</p>`}</section></main><section class="quick-rules">${["stack", "swap", "mercy"].map((kind) => `<div><span>${tx(`ui.${kind}Eyebrow`)}</span><h3>${tx(`ui.${kind}Title`)}</h3><p>${tx(`ui.${kind}Description`)}</p></div>`).join("")}</section>`;
}

function occupiedPlayers(v: View) {
  return v.players
    .map((player, seat) => ({ ...player, seat }))
    .filter((player) => player.occupied ?? player.name !== "等待玩家");
}
function readyControls(v: View, finished = false) {
  const players = occupiedPlayers(v),
    me = v.players[v.me];
  const ready = me.ready ?? me.rematch,
    host = v.host ?? 0;
  const readyCount = players.filter((p) => p.ready ?? p.rematch).length;
  const canStart =
    v.canStart ??
    (players.length >= 2 &&
      players.every((p) => p.connected && (p.ready ?? p.rematch)));
  const unavailable = busy || !online || presenting || !!recovery;
  const status =
    players.length < 2
      ? t("ui.needTwo")
      : !players.every((p) => p.connected)
        ? t("ui.waitReconnect")
        : readyCount < players.length
          ? t("ui.waitReady")
          : v.me === host
            ? t("ui.everyoneReady")
            : t("ui.waitHost", { name: playerName(v.players[host]) });
  return `<div class="lobby-actions"><div class="button-row"><button class="${ready ? "ghost" : "primary"}" id="${finished ? "rematch" : "ready"}" aria-pressed="${ready}" ${unavailable ? "disabled" : ""}>${tx(ready ? "ui.readyCancel" : finished ? "ui.readyNext" : "ui.ready")}</button>${v.me === host ? `<button class="primary" id="start-game" ${!canStart || unavailable ? "disabled" : ""}>${tx(finished ? "ui.startNext" : "ui.startGame")}</button>` : ""}</div><p class="lobby-status" role="status">${tx("ui.readyCount", { ready: readyCount, count: players.length, status })}</p></div>`;
}
function waiting(v: View) {
  const players = occupiedPlayers(v),
    capacity = v.capacity ?? 6;
  return `<main class="waiting"><span class="eyebrow">${tx("ui.roomCode", { room: v.room })}</span><h1>${tx("ui.lobbyTitle")}<br><span>${tx("ui.lobbyTitleAccent")}</span></h1><p class="muted">${tx("ui.lobbyDescription", { count: players.length, capacity })}</p>${v.disconnected ? '<p id="countdown" class="muted"></p>' : ""}<div class="waiting-seats" aria-label="${tx("ui.roomSeats")}">${Array.from(
    { length: capacity },
    (_, seat) => {
      const p = v.players[seat],
        occupied = p && (p.occupied ?? p.name !== "等待玩家");
      if (!occupied)
        return `<div class="waiting-seat empty-seat"><span class="avatar empty">＋</span><b>${tx("ui.emptySeat")}</b><span class="muted">${tx("ui.inviteSeat")}</span></div>`;
      const ready = p.ready ?? p.rematch,
        name = playerName(p);
      return `<div class="waiting-seat lobby-player ${ready ? "is-ready" : ""}" data-player="${seat}"><span class="avatar">${esc(name[0] ?? "?")}</span><b title="${esc(name)}">${esc(name)}${seat === v.me ? ` <small>${tx("ui.you")}</small>` : ""}</b><span class="seat-role">${seat === (v.host ?? 0) ? `${tx("ui.host")} · ` : ""}${tx(p.connected ? "ui.online" : "ui.offline")}</span><span class="ready-tag">${tx(ready ? "ui.readyDone" : "ui.notReady")}</span></div>`;
    },
  ).join(
    "",
  )}</div>${readyControls(v)}<div class="invite"><input aria-label="${tx("ui.inviteLink")}" readonly value="${esc(location.href)}"><button class="primary" id="copy-link">${tx("ui.copyInvite")}</button></div><p class="small-note">${tx("ui.roomFootnote")}</p></main>`;
}
function debugControls(v: View) {
  const rounds = v.debugRounds ?? [];
  if (!rounds.length) return "";
  const selected =
    debugSelection?.room === v.room &&
    rounds.some((r) => r.roundId === debugSelection?.roundId)
      ? debugSelection.roundId
      : (v.roundId ?? rounds.at(-1)!.roundId);
  return `<section class="debug-export" aria-label="${tx("ui.debugTitle")}"><div class="debug-export-controls"><label for="debug-round">${tx("ui.debugRounds")}</label><select id="debug-round">${rounds.map((r) => `<option value="${esc(r.roundId)}" ${r.roundId === selected ? "selected" : ""}>${tx("ui.debugRoundOption", { round: r.round, status: t(r.finishedAt ? "ui.debugFinished" : "ui.debugPlaying"), incomplete: r.complete ? "" : t("ui.debugIncomplete") })}</option>`).join("")}</select><button class="ghost" id="export-debug" type="button" aria-describedby="debug-export-note" ${!online || debugRequest?.room === v.room ? "disabled" : ""}>${tx(debugRequest?.room === v.room ? "ui.debugExporting" : "ui.debugExport")}</button></div><p id="debug-export-note">${tx("ui.debugExportNote")}</p></section>`;
}

function opponentSeats(v: View) {
  const ended = v.phase === "finished";
  const others = v.players
    .map((p, seat) => ({ ...p, seat }))
    .filter(
      (p) =>
        p.seat !== v.me &&
        ((p.occupied ?? p.name !== "等待玩家") || p.eliminated),
    );
  return `<div class="opponents" data-count="${others.length}" aria-label="${tx("ui.otherPlayers")}">${others
    .map((p) => {
      const current = !ended && !p.eliminated && v.turn === p.seat;
      const status = t(
          p.eliminated
            ? "ui.eliminated"
            : current
              ? "ui.playingNow"
              : "ui.waitTurn",
        ),
        name = playerName(p);
      return `<div class="opponent ${current ? "is-current" : ""} ${p.eliminated ? "is-eliminated" : ""}" data-player="${p.seat}" aria-label="${tx("ui.seatLabel", { name, count: p.count, status })}"><span class="avatar">${esc(name[0] ?? "?")}</span><div class="opponent-info"><b title="${esc(name)}">${esc(name)}${p.seat === v.host ? `<small class="host-mark"> ${tx("ui.host")}</small>` : ""}</b><span class="opponent-summary" title="${tx("ui.seatCount", { status: t(p.connected ? "ui.online" : "ui.offline"), count: p.count })}${p.eliminated ? ` · ${tx("ui.eliminated")}` : ""}"><span class="opponent-count">${tx("ui.cardCountShort", { count: p.count })}</span><span class="opponent-connection"> · ${tx(p.connected ? "ui.online" : "ui.offline")}${p.eliminated ? ` · ${tx("ui.eliminated")}` : ""}</span></span></div><div class="back-cards" aria-hidden="true">${Array.from({ length: p.eliminated ? 0 : Math.min(p.count, 7) }, () => "<i>U!</i>").join("")}</div><span class="turn-pill ${current ? "current" : ""}">${ended ? tx((p.ready ?? p.rematch) ? "ui.readyDoneShort" : "ui.notReady") : esc(status)}</span></div>`;
    })
    .join("")}</div>`;
}
function table(v: View) {
  const me = v.players[v.me],
    myTurn = v.turn === v.me && !me.eliminated,
    paused = v.pausedBy !== null || v.disconnected || !online,
    ended = v.phase === "finished",
    canAct =
      !paused && !ended && !me.eliminated && !busy && !presenting && !recovery,
    showChallenge = myTurn && v.challenge && !ended;
  const players = occupiedPlayers(v),
    playerCount = v.players.filter(
      (p) => (p.occupied ?? p.name !== "等待玩家") || p.eliminated,
    ).length;
  const latestActivity = v.activity?.at(-1),
    latestDescription = latestActivity
      ? describeActivity(latestActivity, v)
      : null,
    latestCard = latestActivity?.event?.card;
  const latestCardName = latestCard ? cardLabel(latestCard) : "";
  const activitySummary = latestDescription
    ? `${latestDescription.title}${latestCardName ? ` ${latestCardName}` : ""} · ${latestDescription.detail}`
    : translateMessage(
        v.logMessages?.at(-1),
        getLocale() === "zh-CN" ? (v.log.at(-1) ?? "") : "",
      );
  const winnerName = v.winner === null ? "" : playerName(v.players[v.winner]);
  const handHint = !canAct
    ? ""
    : myTurn
      ? v.roulette
        ? t("ui.handRouletteHint")
        : v.penalty
          ? t("ui.handPenaltyHint", { penalty: v.lastPenalty })
          : t("ui.handPlayableHint")
      : t("ui.handWaitingHint");
  const tableStatus = ended
    ? t("ui.finishedShort")
    : paused
      ? t("ui.tablePaused")
      : presenting
        ? t("ui.showingAction")
        : me.eliminated
          ? t("ui.spectatingNotice")
          : myTurn
            ? t("ui.yourTurnNotice")
            : t("ui.waitPlayer", { name: playerName(v.players[v.turn]) });
  return `<main class="game ${playerCount > 2 ? "multiplayer" : ""}" data-player-count="${playerCount}" data-opening="${roundOpening}" data-turn="${turnInfo(v).mode}">
  <div class="game-heading"><div><span class="eyebrow">${tx("ui.tableEyebrow")}</span><h2>${tx("ui.tableTitle")}</h2></div><button class="ghost" id="pause">${tx(ended || me.eliminated ? "ui.viewRules" : "ui.pauseRules")}</button></div>
  <section class="turn-banner" role="status" aria-live="polite"><span class="turn-icon">${turnInfo(v).icon}</span><div><b>${esc(turnInfo(v).title)}</b><p>${esc(turnInfo(v).hint)}</p></div></section>
  <section class="table">${opponentSeats(v)}<div class="table-center"><div class="draw-pile" aria-hidden="true"><span>UNO</span><small>NO MERCY</small></div><div class="discard">${v.top ? card(v.top) : ""}</div><div class="table-info"><span class="eyebrow">${tx("ui.currentColor")}</span><b class="color-indicator ${v.color}">${v.color ? esc(colorName(v.color)) : ""}</b><span class="play-direction" aria-label="${tx("ui.direction")}">${tx(v.direction === -1 ? "ui.counterclockwise" : "ui.clockwise")}</span><span>${v.penalty ? tx("ui.penaltyTotal", { penalty: v.penalty }) : tx("ui.matchHint")}</span></div></div><div class="action-receipt" data-tone="${feedback?.tone ?? "normal"}"><span>${tx("ui.justHappened")}</span><b>${esc(feedback?.title ?? t("ui.dealt"))}</b><p>${esc(feedback?.detail ?? t("ui.dealtHint"))}</p></div><div class="table-status ${myTurn && !paused && !ended ? "your-turn" : ""}" aria-live="polite">${esc(tableStatus)}</div></section>
  <div class="round-notice">${paused && !ended ? `<section class="pause-banner"><div><b>${tx(!online ? "ui.networkReconnecting" : v.disconnected ? "ui.someoneDisconnected" : "ui.rulesTime")}</b><p>${v.disconnected ? `<span id="countdown"></span> · ${tx("ui.reconnectTab")}` : v.pausedBy === v.me ? tx("ui.youPaused") : tx("ui.playerViewingRules", { name: playerName(v.players[v.pausedBy ?? -1]) })}</p></div>${v.pausedBy === v.me && !me.eliminated ? `<button class="primary" id="resume" ${!online || busy ? "disabled" : ""}>${tx("ui.resume")}</button>` : ""}</section>` : ""}
  ${ended ? `<section class="result"><div><span class="eyebrow">${tx("ui.resultEyebrow")}</span><h2>${v.winner === v.me ? tx("ui.youWon") : v.winner === null ? tx("ui.finishedShort") : tx("ui.playerWon", { name: winnerName })}</h2><p>${esc(translateMessage(v.reasonMessage, getLocale() === "zh-CN" ? v.reason : t("ui.reasonFallback")))}</p></div><div class="result-next">${v.closed ? `<button class="primary" id="back-home">${tx("ui.backHome")}</button>` : `${readyControls(v, true)}<ul class="round-ready-list" aria-label="${tx("ui.nextReadyStatus")}">${players.map((p) => `<li><span>${esc(playerName(p))}${p.seat === (v.host ?? 0) ? ` · ${tx("ui.host")}` : ""}</span><span>${tx(!p.connected ? "ui.offline" : (p.ready ?? p.rematch) ? "ui.readyDone" : "ui.notReady")}</span></li>`).join("")}</ul>`}</div></section>` : ""}</div>
  <section class="hand-section"><div class="hand-heading" data-player="${v.me}"><div><h3>${tx(me.eliminated ? "ui.spectating" : "ui.yourHand")} <span>${me.count}</span><strong class="hand-turn-tag"></strong></h3><p>${esc(handHint)}</p></div><div class="hand-actions">${canAct && v.canCatch ? `<button class="danger" id="catch">${tx("ui.catchUno")}</button>` : ""}</div><nav class="hand-navigation" hidden aria-label="${tx("ui.handPagination")}"><button class="ghost compact" id="hand-prev" aria-label="${tx("ui.handPrevious")}">‹</button><span class="hand-page-label" role="status" aria-live="polite"></span><button class="ghost compact" id="hand-next" aria-label="${tx("ui.handNext")}">›</button><button class="ghost compact" id="hand-playable" hidden>${tx("ui.handJump")}</button></nav></div><div class="hand" role="group" aria-label="${tx("ui.yourHand")}"></div>
  <div class="play-controls"><div class="uno-control"><button class="uno-button" id="uno" type="button" data-needed="${canDeclareUno(latest ?? v)}" data-press-count="${unoPressCount}" aria-label="${tx("ui.unoPressLabel")}" aria-describedby="uno-hint"><span class="uno-cap"><span class="uno-lettering">UNO!</span></span></button><span class="uno-hint" id="uno-hint">${tx(canDeclareUno(latest ?? v) ? "ui.unoNeededHint" : "ui.unoShortHint")}</span></div><div class="button-row">${showChallenge ? `<button class="ghost penalty-action" id="challenge" ${!canAct ? "disabled" : ""}><strong class="penalty-label">${tx("ui.challenge")}</strong><span class="penalty-outcome">${tx("ui.challengeSuccess", { count: v.penalty })}</span><span class="penalty-outcome">${tx("ui.challengeFailure", { count: v.penalty + 2 })}</span></button>` : ""}${myTurn && v.roulette ? `<button class="primary" id="roulette" ${!canAct ? "disabled" : ""}>${tx("ui.chooseRoulette")}</button>` : `<button class="primary${v.penalty ? " penalty-action" : ""}" id="draw" ${!canAct || !myTurn || (!v.penalty && v.playable.length > 0) ? "disabled" : ""}>${v.penalty ? `<strong class="penalty-label">${tx("ui.acceptPenalty")}</strong><span class="penalty-outcome">${tx("ui.youDraw", { count: v.penalty })}</span>` : tx("ui.drawUntilPlayable")}</button>`}</div></div></section>
  <details class="activity"><summary>${tx("ui.activity")} <span>${esc(activitySummary)}</span></summary>${activityMarkup(v)}${debugControls(v)}</details></main>`;
}

function on(id: string, event: string, fn: (e: Event) => void) {
  document.getElementById(id)?.addEventListener(event, fn);
}
function render(force = false) {
  if (presenting && !force) {
    syncControls();
    return;
  }
  const languageChanged = renderedLanguage !== getLocale();
  if (languageChanged || renderedPreference !== getLanguagePreference()) {
    renderedLanguage = getLocale();
    renderedPreference = getLanguagePreference();
    document.title = t("ui.appTitle");
    renderDialogs();
    if (state && state.phase !== "waiting") feedback = describeEvent(state);
    if (languageChanged)
      announcement.textContent =
        state && state.phase !== "waiting" && feedback
          ? `${feedback.title} ${feedback.detail}`
          : "";
    document.querySelector("#toast")?.classList.remove("show");
  }
  if (debugRequest && debugRequest.room !== state?.room) debugRequest = null;
  if (debugSelection && debugSelection.room !== state?.room)
    debugSelection = null;
  handObserver?.disconnect();
  const handScrollTop = app.querySelector<HTMLElement>(".hand")?.scrollTop ?? 0;
  const gameScreen = !!state && state.phase !== "waiting";
  document.body.classList.toggle("game-screen", gameScreen);
  const activityOpen =
    !!app.querySelector<HTMLDetailsElement>(".activity")?.open;
  const focused = document.activeElement as HTMLElement | null;
  const focusedId = focused?.id;
  const focusedCard = focused?.dataset.card;
  app.dataset.revision = String(state?.revision ?? 0);
  const input = document.querySelector<HTMLInputElement>("#name");
  const draft = input?.value;
  const focus = input === document.activeElement;
  app.innerHTML =
    header() +
    (state
      ? state.phase === "waiting"
        ? waiting(state)
        : table(state)
      : home()) +
    `<footer><span>UNO / NO MERCY</span><span>${tx("ui.footerTitle")}<small>${tx("ui.footerNote")}</small></span><span>${tx("ui.footerFriends")}</span></footer>`;
  if (draft !== undefined) {
    const el = document.querySelector<HTMLInputElement>("#name");
    if (el) {
      el.value = draft;
      if (focus) el.focus();
    }
  }
  on("brand", "click", (e) => {
    if (state) {
      e.preventDefault();
      dialog("leave").showModal();
    }
  });
  on("toggle-sound", "click", () => {
    if (gameAudio.enabled && !gameAudio.ready) {
      void gameAudio.preview().then(updateSoundButton);
      return;
    }
    gameAudio.setEnabled(!gameAudio.enabled);
    updateSoundButton();
    if (gameAudio.enabled) void gameAudio.preview().then(updateSoundButton);
  });
  on("open-rules", "click", () => openRules());
  on("pause", "click", () => openRules());
  on("leave-room", "click", () => dialog("leave").showModal());
  on("resume", "click", () => action({ type: "resume" }));
  const toggleReady = () => {
    if (state)
      void action({
        type: "ready",
        ready: !(
          state.players[state.me].ready ?? state.players[state.me].rematch
        ),
      });
  };
  on("ready", "click", toggleReady);
  on("rematch", "click", toggleReady);
  on("start-game", "click", () => action({ type: "start" }));
  on("draw", "click", () => action({ type: "draw" }));
  on("challenge", "click", () => action({ type: "challenge" }));
  on("debug-round", "change", (e) => {
    if (state)
      debugSelection = {
        room: state.room,
        roundId: (e.target as HTMLSelectElement).value,
      };
  });
  on("export-debug", "click", () => void exportDebug());
  on("uno", "click", pressUno);
  on("catch", "click", () => {
    if (!state) return;
    chooseTargets(
      { type: "catch" },
      state.catchTargets ?? (state.canCatch ? [1 - state.me] : []),
    );
  });
  on("roulette", "click", () => chooseColor(null));
  on("copy-link", "click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast(t("ui.inviteCopied"));
    } catch {
      document.querySelector<HTMLInputElement>(".invite input")?.select();
      toast(t("ui.inviteCopyManual"));
    }
  });
  on("new-room", "click", () => {
    if (busy || joining) return;
    cancelRecovery();
    history.replaceState(null, "", "/");
    render();
  });
  on("back-home", "click", () => leaveRoom());
  on("entry", "submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const name = document
      .querySelector<HTMLInputElement>("#name")!
      .value.trim();
    set("uno-name", name);
    const room = roomFromUrl();
    await enter(room ? "join" : "create", name, room);
  });
  if (gameScreen && state) {
    const sameHand = handRound === state.roundId;
    if (handRound !== state.roundId) {
      handPage = 0;
      handRound = state.roundId;
    }
    renderHand();
    on("hand-prev", "click", () => changeHandPage(handPage - 1));
    on("hand-next", "click", () => changeHandPage(handPage + 1));
    const hand = app.querySelector<HTMLElement>(".hand")!;
    if (sameHand) hand.scrollTop = handScrollTop;
    let lastWidth = hand.clientWidth;
    let lastHeight = hand.clientHeight;
    handObserver = new ResizeObserver(() => {
      // The initial observer delivery must not replace cards whose entrance
      // animation has just started. Only a real size change needs new paging.
      if (hand.clientWidth !== lastWidth || hand.clientHeight !== lastHeight) {
        lastWidth = hand.clientWidth;
        lastHeight = hand.clientHeight;
        if (!presenting) renderHand();
      }
    });
    handObserver.observe(hand);
  }
  const activity = app.querySelector<HTMLDetailsElement>(".activity");
  if (activity) activity.open = activityOpen;
  if (!focus && focusedId)
    document.getElementById(focusedId)?.focus({ preventScroll: true });
  else if (focusedCard)
    app
      .querySelector<HTMLElement>(`[data-card="${focusedCard}"]`)
      ?.focus({ preventScroll: true });
  syncControls();
  countdown();
}
function changeHandPage(page: number) {
  if (busy || presenting) return;
  handPage = page;
  renderHand();
}
function renderHand() {
  const hand = app.querySelector<HTMLElement>(".hand");
  if (!hand || !state) return;
  const v = state;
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
  const canAct =
    online &&
    !v.disconnected &&
    v.pausedBy === null &&
    v.phase === "playing" &&
    !v.players[v.me].eliminated &&
    !busy &&
    !presenting &&
    !recovery;
  hand.innerHTML = visible
    .map((c) => card(c, true, canAct && v.playable.includes(c.id)))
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
  hand.querySelectorAll<HTMLButtonElement>("[data-card]").forEach((el) =>
    el.addEventListener("click", async () => {
      const c = state?.hand.find((c) => c.id === el.dataset.card);
      if (!c) return;
      if (c.kind === "number" && c.value === 7 && state!.hand.length > 1) {
        chooseTargets(
          { type: "play", cardId: c.id },
          occupiedPlayers(state!)
            .filter((p) => p.seat !== state!.me && !p.eliminated)
            .map((p) => p.seat),
        );
        return;
      }
      if (!c.color && c.kind !== "roulette") {
        chooseColor(c);
        return;
      }
      if (await action({ type: "play", cardId: c.id })) {
        render();
      }
    }),
  );
  if (focusedCard)
    hand
      .querySelector<HTMLElement>(`[data-card="${focusedCard}"]`)
      ?.focus({ preventScroll: true });
}
async function enter(
  type: "join" | "create",
  name: string,
  room: string | null,
) {
  if (joining) return;
  stoppedRecoveryRoom = null;
  const token = room ? get(`uno-token-${room}`) : null;
  if (type === "join" && room && token) {
    if (recovery?.room !== room || recovery.token !== token) {
      cancelRecovery();
      recovery = {
        room,
        token,
        name,
        until: Date.now() + RECONNECT_GRACE_MS - 5_000,
      };
    }
    if (Date.now() >= recovery.until) {
      retryRecovery(recovery);
      return;
    }
  } else cancelRecovery();
  const attempt = recovery;
  joining = true;
  restoringSeat = !!token;
  try {
    const r = await command(
      {
        type,
        name,
        ...(room ? { room } : {}),
        ...(token ? { token } : {}),
      },
      !!attempt,
    );
    if (attempt && recovery !== attempt) return;
    if (r.ok && r.room && r.token) {
      cancelRecovery();
      set(`uno-token-${r.room}`, r.token);
      history.replaceState(null, "", `/?room=${encodeURIComponent(r.room)}`);
    } else if (!r.ok) {
      const retry =
        attempt &&
        (r.message?.key === "server.error.seatInUse" ||
          ["offline", "timeout"].includes(r.error));
      if (!retry) {
        if (attempt) stoppedRecoveryRoom = attempt.room;
        cancelRecovery();
      }
      applyImmediately(null);
      if (retry) retryRecovery(attempt);
    }
  } finally {
    joining = false;
    render();
  }
}
async function openRules() {
  cancelPendingUno();
  if (
    online &&
    state?.phase === "playing" &&
    !state.players[state.me].eliminated &&
    state.pausedBy === null
  ) {
    if (!(await action({ type: "pause" }))) return;
  }
  if (!dialog("rules").open) dialog("rules").showModal();
}
function chooseColor(c: Card | null) {
  if (!state || busy || presenting || state.players[state.me].eliminated)
    return;
  pending = c;
  colorRevision = state.revision;
  document.querySelector("#color-title")!.textContent = c
    ? t("ui.chooseColor")
    : t("ui.chooseRouletteColor");
  dialog("colors").showModal();
}
function closeChoices() {
  pending = null;
  colorRevision = null;
  targetChoice = null;
  dialog("colors").close();
  dialog("targets").close();
}
async function submitChosenAction(
  a: Extract<Action, { type: "play" | "catch" }>,
) {
  if (await action(a)) {
    render();
  }
}
function chooseTargets(
  a: Extract<Action, { type: "play" | "catch" }>,
  targets: number[],
) {
  if (
    !state ||
    busy ||
    presenting ||
    state.players[state.me].eliminated ||
    !targets.length
  )
    return;
  if (targets.length === 1) {
    void submitChosenAction({ ...a, target: targets[0] });
    return;
  }
  targetChoice = { action: a, revision: state.revision, targets };
  renderTargetOptions();
  dialog("targets").showModal();
}
function renderTargetOptions() {
  if (!targetChoice || !state) return;
  document.querySelector("#target-title")!.textContent = t(
    targetChoice.action.type === "play" ? "ui.chooseSwap" : "ui.chooseCatch",
  );
  document.querySelector("#target-options")!.innerHTML = targetChoice.targets
    .map((target) => {
      const player = state!.players[target],
        name = playerName(player);
      return `<button class="target-option" data-target="${target}"><span class="avatar">${esc(name[0] ?? "?")}</span><span><b>${esc(name)}</b><small>${tx("ui.handCount", { count: player.count })}</small></span><span aria-hidden="true">→</span></button>`;
    })
    .join("");
}
on("target-options", "click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>(
    "[data-target]",
  );
  if (!button) return;
  const choice = targetChoice,
    target = Number(button.dataset.target);
  if (
    !choice ||
    !state ||
    choice.revision !== state.revision ||
    !choice.targets.includes(target)
  )
    return;
  closeChoices();
  void submitChosenAction({ ...choice.action, target });
});
async function leaveRoom() {
  cancelPendingUno();
  if (busy) return;
  cancelRecovery();
  const r = await command({ type: "leave" });
  if (!r.ok) return;
  if (state) sessionStorage.removeItem(`uno-token-${state.room}`);
  applyImmediately(null);
  history.replaceState(null, "", "/");
  dialog("leave").close();
  render();
}
function countdown() {
  const el = document.querySelector("#countdown");
  if (!el || !state) return;
  const deadlines = state.players
    .filter(
      (p) =>
        (p.occupied ?? p.name !== "等待玩家") &&
        !p.connected &&
        (state!.phase !== "playing" || !p.eliminated),
    )
    .map((p) => p.deadline)
    .filter((d): d is number => d !== null);
  if (!deadlines.length) {
    el.textContent = t("ui.waitConnection");
    return;
  }
  const seconds = Math.max(
    0,
    Math.ceil((Math.min(...deadlines) - Date.now()) / 1000),
  );
  const remaining =
    seconds >= 60
      ? t("ui.countdownMinutes", {
          minutes: Math.floor(seconds / 60),
          seconds: seconds % 60,
        })
      : t("ui.countdownSeconds", { seconds });
  el.textContent = t("ui.reconnectCountdown", { time: remaining });
}
setInterval(countdown, 500);
const ruleTabs = ["cards", "match"] as const;
let selectedRulesTab: (typeof ruleTabs)[number] = "cards";
function selectRulesTab(selected: (typeof ruleTabs)[number], focus = false) {
  selectedRulesTab = selected;
  for (const name of ruleTabs) {
    const tab = document.getElementById(`${name}-tab`)!;
    tab.setAttribute("aria-selected", String(name === selected));
    tab.tabIndex = name === selected ? 0 : -1;
    document.getElementById(`${name}-panel`)!.hidden = name !== selected;
    if (name === selected && focus) tab.focus();
  }
}
function renderDialogs() {
  const focus = document.activeElement as HTMLElement | null;
  const focusedId = focus?.id,
    focusedTarget = focus?.dataset.target;
  const rulesScroll = dialog("rules").scrollTop;
  document
    .querySelectorAll<HTMLElement>("[data-i18n]")
    .forEach((el) => (el.textContent = t(el.dataset.i18n!)));
  document
    .querySelectorAll<HTMLElement>("[data-i18n-aria]")
    .forEach((el) => el.setAttribute("aria-label", t(el.dataset.i18nAria!)));
  document.querySelector("#rules-content")!.innerHTML = `
    <div class="rules-tabs" role="tablist" aria-label="${tx("ui.rulesTabs")}">
      <button id="cards-tab" role="tab" aria-selected="true" aria-controls="cards-panel">${tx("ui.cardGuideTab")}</button>
      <button id="match-tab" role="tab" aria-selected="false" aria-controls="match-panel" tabindex="-1">${tx("ui.matchRulesTab")}</button>
    </div>
    <div id="cards-panel" role="tabpanel" aria-labelledby="cards-tab" tabindex="0">
      <p class="guide-intro">${tx("ui.cardGuideIntro")}</p>
      <div class="card-guide-list">${getCardGuide()
        .map(
          (entry) =>
            `<article class="card-guide-entry">${cardMarkup(entry.example)}<div><h3>${esc(entry.title)}</h3><p>${esc(entry.effect)}</p><p class="card-guide-note">${esc(entry.note)}</p></div></article>`,
        )
        .join("")}</div>
      <aside class="guide-reminders"><h3>${tx("ui.remindersTitle")}</h3><p>${tx("ui.remindersPlay")}</p><p>${tx("ui.remindersChallenge")}</p></aside>
    </div><div id="match-panel" role="tabpanel" aria-labelledby="match-tab" tabindex="0" hidden>${getRules()
      .map(
        ([title, body]) =>
          `<section><h3>${esc(title)}</h3><p>${esc(body)}</p></section>`,
      )
      .join("")}</div>`;
  selectRulesTab(selectedRulesTab);
  for (const name of ruleTabs) {
    on(`${name}-tab`, "click", () => selectRulesTab(name));
    on(`${name}-tab`, "keydown", (event) => {
      const key = (event as KeyboardEvent).key;
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
      event.preventDefault();
      selectRulesTab(
        key === "Home"
          ? "cards"
          : key === "End"
            ? "match"
            : name === "cards"
              ? "match"
              : "cards",
        true,
      );
    });
  }
  document.querySelector("#color-title")!.textContent = t(
    pending ? "ui.chooseColor" : "ui.chooseRouletteColor",
  );
  document.querySelector("#color-options")!.innerHTML = COLORS.map(
    (color) =>
      `<button class="${color}" data-color="${color}">${esc(colorName(color))}</button>`,
  ).join("");
  renderTargetOptions();
  dialog("rules").scrollTop = rulesScroll;
  if (focusedId)
    document.getElementById(focusedId)?.focus({ preventScroll: true });
  else if (focusedTarget)
    document
      .querySelector<HTMLElement>(`#targets [data-target="${focusedTarget}"]`)
      ?.focus({ preventScroll: true });
}
document.addEventListener("change", (event) => {
  const select = event.target;
  if (!(select instanceof HTMLSelectElement) || select.id !== "language-select")
    return;
  const preference = select.value as LanguagePreference;
  if (!["auto", "zh-CN", "en", "ja"].includes(preference)) return;
  void setLanguagePreference(preference).then(() => render());
});
on("preview-sound", "click", async () => {
  gameAudio.setEnabled(true);
  await gameAudio.repairAndPreview();
  updateSoundButton();
  toast(gameAudio.ready ? t("ui.soundPreviewDone") : t("ui.soundUnavailable"));
});
on("close-rules", "click", () => dialog("rules").close());
on("rules-done", "click", () => dialog("rules").close());
on("cancel-color", "click", closeChoices);
on("cancel-target", "click", closeChoices);
on("colors", "cancel", closeChoices);
on("targets", "cancel", closeChoices);
on("stay", "click", () => dialog("leave").close());
on("confirm-leave", "click", () => leaveRoom());
on("color-options", "click", async (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>(
    "[data-color]",
  );
  if (!button || !state || colorRevision !== state.revision) return;
  const color = button.dataset.color as (typeof COLORS)[number],
    chosenCard = pending;
  closeChoices();
  if (chosenCard) {
    if (await action({ type: "play", cardId: chosenCard.id, color })) {
      render();
    }
  } else await action({ type: "roulette", color });
});
socket.on("connect", () => {
  resync = true;
  online = true;
  render();
  const room = roomFromUrl();
  if (room && room !== stoppedRecoveryRoom && get(`uno-token-${room}`))
    void enter("join", get("uno-name") ?? "", room);
});
socket.on("disconnect", () => {
  online = false;
  resync = true;
  applyImmediately(latest);
});
socket.on("state", receive);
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
  else renderHand();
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
socket.connect();
