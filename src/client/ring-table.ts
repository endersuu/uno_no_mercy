import type { View } from "../shared/types";
import { t, getLocale } from "./i18n";
import { esc, tx, playerName } from "./ui";
import { tableOrder } from "./table-order";

// Percent coordinates, clockwise from the bottom. Optional control points
// round the corners. The two largest rooms use the full top and bottom rows.
type Stop = [x: number, y: number, cx?: number, cy?: number];
const routes: Record<number, Stop[]> = {
  3: [
    [50, 100, 14, 100],
    [14, 20, 50, -13],
    [86, 20, 86, 100],
  ],
  4: [
    [50, 100, 14, 100],
    [14, 50, 14, 0],
    [50, 0, 86, 0],
    [86, 50, 86, 100],
  ],
  5: [
    [50, 100, 22, 100],
    [14, 59, 14, 24],
    [26, 0],
    [74, 0, 86, 24],
    [86, 59, 78, 100],
  ],
  6: [
    [50, 100, 32, 102],
    [14, 76],
    [14, 24, 32, -2],
    [50, 0, 68, -2],
    [86, 24],
    [86, 76, 68, 102],
  ],
  7: [
    [50, 100],
    [16, 96],
    [14, 50],
    [16, 4, 50, -4],
    [84, 4],
    [86, 50],
    [84, 96],
  ],
  8: [
    [50, 100],
    [16, 96],
    [14, 50],
    [16, 4],
    [50, 0],
    [84, 4],
    [86, 50],
    [84, 96],
  ],
};

function routeMarkup(route: Stop[], direction: number) {
  const path: string[] = [];
  const arrows = route.map(([x, y, cx, cy], i) => {
    const [endX, endY] = route[(i + 1) % route.length];
    const midX = (x + endX) / 2,
      midY = (y + endY) / 2;
    const qx = cx ?? midX,
      qy = cy ?? midY;
    path.push(`M${x} ${y} Q${qx} ${qy} ${endX} ${endY}`);
    // At t=1/2 the tangent of a quadratic is parallel to its chord.
    const dx = (endX - x) * direction,
      dy = (endY - y) * direction;
    return `<i class="seat-arrow" aria-hidden="true" style="left:${(midX + qx) / 2}%;top:${(midY + qy) / 2}%;--bearing:atan2(${dy}cqh,${dx}cqw)"></i>`;
  });
  return `<svg class="seat-route" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${path.join(" ")}" vector-effect="non-scaling-stroke"/></svg>${arrows.join("")}`;
}

function seatMarkup(
  v: View,
  seat: number,
  [x, y]: Stop,
  current: number | null,
  next: number | null,
) {
  const player = v.players[seat];
  const anchor = seat === v.me;
  const self = anchor && !v.spectator;
  const away = player.occupied === false;
  const out = away || player.eliminated;
  const offline = !out && !player.connected;
  const state = away
    ? "ui.seatLeft"
    : out
      ? "ui.eliminated"
      : offline
        ? "ui.offline"
        : seat === current
          ? "ui.seatCurrent"
          : seat === next
            ? "ui.seatNext"
            : null;
  const name = playerName(player);
  const title = [name, self && t("ui.you"), seat === v.host && t("ui.host")]
    .filter(Boolean)
    .join(" · ");
  const label = tx("ui.seatLabel", {
    name: title,
    count: player.count,
    status: t(state ?? "ui.online"),
  });
  const badge = state === "ui.eliminated" ? "ui.seatOut" : state;
  const style = [
    "ring-seat",
    self ? "is-self" : anchor ? "is-watched" : "opponent",
    seat === current && "is-current",
    seat === next && "is-next",
    offline && "is-offline",
    out && "is-eliminated",
  ]
    .filter(Boolean)
    .join(" ");
  // Only opponents get data-player. The hand heading is the animation
  // destination for the current point of view.
  return `<div role="listitem" class="${style}" data-seat="${seat}" ${anchor ? "" : `data-player="${seat}"`} style="left:${x}%;top:${y}%" aria-label="${label}" title="${esc(title)}">
    <b dir="auto">${self ? tx("ui.you") : esc(name)}</b>
    <span class="seat-meta"><span class="opponent-count">${getLocale() === "en" ? `<i class="count-icon" aria-hidden="true"></i>${player.count}` : tx("ui.cardCountShort", { count: player.count })}</span>${badge ? `<strong>${tx(badge)}</strong>` : ""}</span>
  </div>`;
}

export function ringTable(
  v: View,
  piles: string,
  count: string,
  color: string,
) {
  const { clockwise, current, next } = tableOrder(v);
  const route = routes[clockwise.length];
  const direction = v.direction ?? 1;
  return `<div class="table-info ring-info">
    <span class="play-direction" aria-live="polite">${tx(direction === 1 ? "ui.clockwise" : "ui.counterclockwise")}</span>
    ${count}
    ${v.penalty ? `<strong class="ring-penalty" aria-label="${tx("ui.penaltyTotal", { penalty: v.penalty })}">+${v.penalty}</strong>` : ""}
    ${color}
  </div>
  <div class="ring-field">
    <div class="opponents seat-loop" role="list" aria-label="${tx("ui.roomSeats")}">
      <div class="seat-track">
        ${routeMarkup(route, direction)}
        ${clockwise.map((seat, slot) => seatMarkup(v, seat, route[slot], current, next)).join("")}
      </div>
    </div>
    <div class="table-center">${piles}</div>
  </div>`;
}
