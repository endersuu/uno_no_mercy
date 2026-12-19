import type { Action } from "../shared/types";
import { createDialogs } from "./dialogs";
import { createHand } from "./hand";
import {
  t,
  getLocale,
  getLanguagePreference,
  setLanguagePreference,
  type LanguagePreference,
} from "./i18n";
import { describeEvent, type Feedback } from "./motion";
import type { OrdinaryAction } from "./selectors";
import {
  pageMarkup,
  soundButtonContent,
  turnInfo,
  type PageState,
} from "./templates";
import { on } from "./ui";

export interface RenderState extends PageState {
  readonly pendingAction: Action | null;
  readonly freshCards: ReadonlySet<string>;
}

interface Intents {
  action(a: OrdinaryAction): Promise<boolean>;
  pressUno(): void;
  cancelPendingUno(): void;
  newRoom(): void;
  enter(name: string): void;
  leave(room: string | null): Promise<boolean>;
  selectRound(roundId: string): void;
  download(roundId: string | undefined): void;
  toggleSound(): void;
  previewSound(): void;
}

export function createRenderer(
  app: HTMLElement,
  read: () => RenderState,
  intents: Intents,
) {
  const { action } = intents;
  const dialogs = createDialogs(read, {
    action,
    render,
    cancelPendingUno: intents.cancelPendingUno,
    leave: intents.leave,
    previewSound: intents.previewSound,
  });
  const hand = createHand(app, read, dialogs.playCard);
  const announcement = document.createElement("div");
  announcement.id = "game-announcement";
  announcement.className = "sr-only";
  announcement.setAttribute("role", "status");
  announcement.setAttribute("aria-live", "polite");
  document.body.append(announcement);

  let feedback: Feedback | null = null;
  let unoPressCount = 0;
  let unoPressedAt = -Infinity;
  let unoVisualTimer: ReturnType<typeof setTimeout>;
  let toastTimer: ReturnType<typeof setTimeout>;
  let renderedLanguage = "";
  let renderedPreference = "";

  function syncControls(snapshot = read()) {
    const { busy, pendingAction, presenting, recovering } = snapshot;
    app.classList.toggle("is-pending", busy);
    app.dataset.animating = String(presenting);
    updateTurnUI(snapshot);
    syncDebugControls(snapshot);
    syncUnoButton(snapshot);
    if (busy || presenting || recovering) {
      app
        .querySelectorAll<HTMLButtonElement>(
          ".hand button, .hand-actions button:not(#uno), .hand-navigation button, .play-controls button:not(#uno), #rematch, #ready, #start-game, #switch-seat, #transfer-host, #host-target, #entry button",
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
    announcement.textContent = `${message.title} ${message.detail}`;
  }

  function toast(message: string) {
    const el = document.querySelector<HTMLElement>("#toast")!;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 4500);
  }

  function showUnoPress() {
    unoPressCount++;
    unoPressedAt = performance.now();
    syncUnoButton();
  }

  function syncUnoButton(snapshot = read()) {
    const button = app.querySelector<HTMLButtonElement>("#uno");
    if (!button) return;
    const needed = snapshot.unoNeeded;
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

  function syncDebugControls(snapshot = read()) {
    const { exporting, online } = snapshot;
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

  function updateTurnUI(snapshot: RenderState) {
    const { view: state } = snapshot;
    if (!state) return;
    const info = turnInfo(state, snapshot),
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

  function updateSoundButton() {
    const b = document.querySelector<HTMLButtonElement>("#toggle-sound");
    if (b) {
      const { sound } = read();
      b.innerHTML = soundButtonContent(sound);
      b.setAttribute("aria-pressed", String(sound.enabled));
      b.title = sound.enabled
        ? sound.ready
          ? t("ui.soundMuteHint")
          : t("ui.soundActivateHint")
        : t("ui.soundUnmuteHint");
    }
  }

  // Bind only controls that have just been created under #app. Static dialogs
  // and document listeners are installed once for the lifetime of the page.
  function bindControls() {
    on("brand", "click", (e) => {
      if (read().view) {
        e.preventDefault();
        dialogs.confirmLeave();
      }
    });

    on("toggle-sound", "click", intents.toggleSound);
    on("open-rules", "click", dialogs.openRules);
    on("pause", "click", dialogs.openRules);
    on("leave-room", "click", dialogs.confirmLeave);
    on("resume", "click", () => action({ type: "resume" }));
    const toggleReady = () => {
      const { view: state } = read();
      if (state && !state.spectator && state.players[state.me])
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
    on("switch-seat", "click", () => {
      const { view } = read();
      if (view)
        void action({
          type: "seat",
          role: view.spectator ? "player" : "spectator",
        });
    });
    on("watch-player", "change", (event) => {
      void action({
        type: "watch",
        target: Number((event.target as HTMLSelectElement).value),
      });
    });
    on("transfer-host", "click", () => {
      const target =
        app.querySelector<HTMLSelectElement>("#host-target")?.value;
      if (target?.startsWith("player:"))
        void action({ type: "transferHost", target: Number(target.slice(7)) });
      else if (target?.startsWith("spectator:"))
        void action({ type: "transferHost", spectatorId: target.slice(10) });
    });
    on("draw", "click", () => action({ type: "draw" }));
    on("challenge", "click", () => action({ type: "challenge" }));
    on("debug-round", "change", (e) => {
      intents.selectRound((e.target as HTMLSelectElement).value);
    });
    on("export-debug", "click", () => {
      const roundId =
        app.querySelector<HTMLSelectElement>("#debug-round")?.value;
      intents.download(roundId);
    });
    on("uno", "click", intents.pressUno);
    on("catch", "click", dialogs.catchUno);
    on("roulette", "click", dialogs.chooseRoulette);
    on("copy-link", "click", async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        toast(t("ui.inviteCopied"));
      } catch {
        document.querySelector<HTMLInputElement>(".invite input")?.select();
        toast(t("ui.inviteCopyManual"));
      }
    });
    on("new-room", "click", intents.newRoom);
    on("back-home", "click", dialogs.leaveRoom);
    on("entry", "submit", (e) => {
      e.preventDefault();
      const name = document
        .querySelector<HTMLInputElement>("#name")!
        .value.trim();
      intents.enter(name);
    });
  }

  function render(force = false) {
    const snapshot = read();
    const { view: state, presenting } = snapshot;
    // A flight still needs its source and destination nodes until it settles.
    if (presenting && !force) {
      syncControls(snapshot);
      return;
    }
    const languageChanged = renderedLanguage !== getLocale();
    if (languageChanged || renderedPreference !== getLanguagePreference()) {
      renderedLanguage = getLocale();
      renderedPreference = getLanguagePreference();
      document.title = t("ui.appTitle");
      dialogs.render();
      if (state && state.phase !== "waiting") feedback = describeEvent(state);
      if (languageChanged)
        announcement.textContent =
          state && state.phase !== "waiting" && feedback
            ? `${feedback.title} ${feedback.detail}`
            : "";
      document.querySelector("#toast")?.classList.remove("show");
    }
    const handScrollTop = hand.beforeReplace();
    const gameScreen = !!state && state.phase !== "waiting";
    document.body.classList.toggle("game-screen", gameScreen);
    const activityOpen =
      !!app.querySelector<HTMLDetailsElement>(".activity")?.open;
    const membersOpen = !!app.querySelector<HTMLDetailsElement>(
      "details.room-members",
    )?.open;
    const hostTarget =
      app.querySelector<HTMLSelectElement>("#host-target")?.value;
    const focused = document.activeElement as HTMLElement | null;
    const focusedId = focused?.id;
    const focusedCard = focused?.dataset.card;
    app.dataset.revision = String(state?.revision ?? 0);
    const input = document.querySelector<HTMLInputElement>("#name");
    const draft = input?.value;
    const focus = input === document.activeElement;

    app.innerHTML = pageMarkup(snapshot, feedback, unoPressCount);
    if (draft !== undefined) {
      const el = document.querySelector<HTMLInputElement>("#name");
      if (el) {
        el.value = draft;
        if (focus) el.focus();
      }
    }

    bindControls();
    hand.mount(handScrollTop);
    const activity = app.querySelector<HTMLDetailsElement>(".activity");
    if (activity) activity.open = activityOpen;
    const members = app.querySelector<HTMLDetailsElement>(
      "details.room-members",
    );
    if (members) members.open = membersOpen;
    const hostSelect = app.querySelector<HTMLSelectElement>("#host-target");
    if (
      hostSelect &&
      hostTarget &&
      [...hostSelect.options].some((option) => option.value === hostTarget)
    )
      hostSelect.value = hostTarget;
    if (!focus && focusedId)
      document.getElementById(focusedId)?.focus({ preventScroll: true });
    else if (focusedCard)
      app
        .querySelector<HTMLElement>(`[data-card="${focusedCard}"]`)
        ?.focus({ preventScroll: true });
    syncControls(snapshot);
    countdown();
  }

  function countdown() {
    const el = document.querySelector("#countdown");
    if (!el) return;
    const { view: state } = read();
    if (!state) return;
    const deadlines = state.players
      .filter(
        (p) =>
          (p.occupied ?? p.name !== "等待玩家") &&
          !p.connected &&
          (state.phase !== "playing" || !p.eliminated),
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

  document.addEventListener("change", (event) => {
    const select = event.target;
    if (
      !(select instanceof HTMLSelectElement) ||
      select.id !== "language-select"
    )
      return;
    const preference = select.value as LanguagePreference;
    if (!["auto", "zh-CN", "en", "ja"].includes(preference)) return;
    void setLanguagePreference(preference).then(() => render());
  });

  return {
    render,
    syncControls,
    syncDebugControls,
    syncUnoButton,
    showUnoPress,
    updateSoundButton,
    countdown,
    toast,
    announce,
    setFeedback(message: Feedback | null) {
      feedback = message;
    },
    observe: dialogs.observe,
    closeChoices: dialogs.closeChoices,
    renderHand: hand.render,
  };
}
