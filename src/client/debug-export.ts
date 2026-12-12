import type { DebugSnapshot, Reply, View } from "../shared/types";
import type { Transport } from "./transport";
import { t } from "./i18n";

interface Callbacks {
  syncControls(): void;
  toast(message: string): void;
  requestFailed(reply: Extract<Reply, { ok: false }>): void;
}

export function createDebugExport(
  transport: Pick<Transport, "connected" | "request">,
  ui: Callbacks,
) {
  let room: string | null = null;
  let selection: string | null = null;
  let pending: { room: string; roundId: string } | null = null;

  function setRoom(next: string | null) {
    if (room === next) return;
    room = next;
    selection = null;
    pending = null;
  }

  function selectedRound(view: View) {
    const rounds = view.debugRounds ?? [];
    return selection && rounds.some((r) => r.roundId === selection)
      ? selection
      : (view.roundId ?? rounds.at(-1)?.roundId);
  }

  async function download(roundId: string | undefined) {
    if (!room || !roundId || pending) return;
    if (!transport.connected) {
      ui.toast(t("ui.debugOffline"));
      return;
    }
    const request = { room, roundId };
    pending = request;
    ui.syncControls();
    try {
      const reply = await transport.request(
        { type: "debug-export", roundId },
        20_000,
      );
      // Leaving and rejoining the same room still invalidates the old request.
      if (pending !== request || room !== request.room) return;
      if (!reply.ok) {
        ui.requestFailed(reply);
        return;
      }
      const snapshot = reply.snapshot;
      if (
        !snapshot ||
        snapshot.room !== request.room ||
        snapshot.round.roundId !== request.roundId
      ) {
        ui.toast(t("ui.debugMissing"));
        return;
      }
      saveSnapshot(snapshot);
      ui.toast(snapshot.complete ? t("ui.debugDone") : t("ui.debugPartial"));
    } catch {
      if (pending === request && room === request.room)
        ui.toast(t("ui.debugFailed"));
    } finally {
      if (pending === request) {
        pending = null;
        ui.syncControls();
      }
    }
  }

  return {
    setRoom,
    selectedRound,
    select(roundId: string) {
      selection = roundId;
    },
    get exporting() {
      return pending !== null;
    },
    download,
  };
}

function saveSnapshot(snapshot: DebugSnapshot) {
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
}
