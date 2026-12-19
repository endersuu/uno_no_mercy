import type { PlayerView, View } from "../shared/types";

// A player who leaves mid-round still has a seat. Older views can omit
// occupied on the waiting placeholder.
export function hasTableSeat(player: PlayerView) {
  return player.eliminated || (player.occupied ?? player.name !== "等待玩家");
}

// The viewing seat is an anchor, not necessarily the user. Reverse changes
// the successor, never the order of the seats around the table.
export function tableOrder(
  view: Pick<View, "players" | "me" | "turn" | "direction" | "phase">,
) {
  const { players, me, turn, direction = 1 } = view;
  const seats = players.flatMap((player, index) =>
    hasTableSeat(player) ? [index] : [],
  );
  const pivot = Math.max(0, seats.indexOf(me));
  const clockwise = seats.slice(pivot).concat(seats.slice(0, pivot));
  // A disconnect pauses the round but does not remove the seat from rotation.
  const active = seats.filter((i) => !players[i].eliminated);
  const index = active.indexOf(turn);
  const current = view.phase === "playing" && index >= 0 ? turn : null;
  const next =
    current !== null && active.length > 1
      ? active[(index + direction + active.length) % active.length]
      : null;
  return { clockwise, current, next };
}
