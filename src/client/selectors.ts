import type { RoomAction, View } from "../shared/types";

// UNO has its own submission path, even while a normal action is pending.
export type OrdinaryAction = RoomAction & {
  type: Exclude<RoomAction["type"], "uno">;
};

interface ActionLocks {
  busy: boolean;
  presenting: boolean;
  recovering: boolean;
}

export function actionRevision(
  kind: OrdinaryAction["type"],
  displayed: Pick<View, "revision">,
  latest: Pick<View, "revision"> | null,
  locks: ActionLocks,
): number | null {
  if (locks.busy || locks.recovering) return null;
  // Pause/resume and perspective changes can interrupt an animation.
  if (kind === "pause" || kind === "resume" || kind === "watch")
    return latest?.revision ?? displayed.revision;
  return locks.presenting ? null : displayed.revision;
}

type TableView = Pick<
  View,
  "phase" | "disconnected" | "pausedBy" | "players" | "me" | "spectator"
>;

function activePlayer(view: TableView) {
  return (
    view.phase === "playing" &&
    !view.spectator &&
    !!view.players[view.me] &&
    !view.disconnected &&
    view.pausedBy === null &&
    !view.players[view.me].eliminated
  );
}

// Individual controls still check turn, playable cards or catch targets.
export function canUsePlayControls(
  view: TableView,
  flags: ActionLocks & { online: boolean },
): boolean {
  return (
    flags.online &&
    !flags.busy &&
    !flags.presenting &&
    !flags.recovering &&
    activePlayer(view)
  );
}

export function canDeclareUno(
  view: (TableView & Pick<View, "hand" | "unoNeeded">) | null,
  connection: { online: boolean; connected: boolean; recovering: boolean },
): boolean {
  return (
    !!view &&
    activePlayer(view) &&
    view.hand.length === 1 &&
    view.unoNeeded &&
    connection.online &&
    connection.connected &&
    !connection.recovering
  );
}
