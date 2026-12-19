import { createTransport } from "./transport";
import { createRecovery } from "./recovery";
import { createCommands } from "./commands";
import { createDebugExport } from "./debug-export";
import type { Reply } from "../shared/types";
import { createController } from "./controller";
import { t, getLocale, translateMessage } from "./i18n";
import { createRenderer, type RenderState } from "./renderer";
import { gameAudio } from "./audio";
import { collectAnalytics } from "./analytics";
import "./style.css";
import "./feedback.css";
import "./viewport.css";
import "./ring-table.css";

const app = document.querySelector<HTMLDivElement>("#app")!;

function readScreen(): RenderState {
  const board = controller.readBoard();
  return {
    ...board,
    pendingAction: commands.pendingAction,
    exporting: debugExport.exporting,
    get selectedRound() {
      return board.view ? debugExport.selectedRound(board.view) : undefined;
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

// Callbacks run after assembly. Socket.IO stays disconnected until startup.
const ui = createRenderer(app, readScreen, {
  action: (intent) => controller.action(intent),
  pressUno: () => controller.pressUno(),
  cancelPendingUno: () => controller.cancelPendingUno(),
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
  state: (view) => {
    session.observe(view);
    controller.receive(view);
  },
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
  clearView: () => controller.clearView(),
  disconnected: () => controller.disconnected(),
  recoveryFailed: () => toast(t("ui.recoveryFailed")),
});
const controller = createController({
  session,
  commands,
  transport,
  ui,
  setRoom: debugExport.setRoom,
});

function requestFailed(reply: Extract<Reply, { ok: false }>) {
  toast(
    translateMessage(
      reply.message,
      getLocale() === "zh-CN" ? reply.error : t("ui.requestFailed"),
    ),
  );
}

gameAudio.subscribeState(updateSoundButton);
setInterval(ui.countdown, 500);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) controller.hidden();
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
  controller.resize();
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
