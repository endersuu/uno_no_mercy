import type { PlayerView, View } from "../shared/types";
import { t, translateMessage } from "./i18n";

export const tx = (key: string, params?: Record<string, string | number>) =>
  esc(t(key, params));
export const playerName = (player?: PlayerView) =>
  player
    ? translateMessage(player.nameMessage, player.name)
    : t("ui.otherPlayer");
export const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export function occupiedPlayers(v: View) {
  return v.players
    .map((player, seat) => ({ ...player, seat }))
    .filter((player) => player.occupied ?? player.name !== "等待玩家");
}

export function on(id: string, event: string, fn: (e: Event) => void) {
  document.getElementById(id)?.addEventListener(event, fn);
}
