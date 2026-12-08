import { type ActivityEntry, type GameEvent, type View } from "../shared/types";
import { cardLabel, cardMarkup } from "./cards";
import { colorName, getLocale, t, translateMessage } from "./i18n";

type Viewer = Pick<View, "me" | "players">;
export interface ActivityDescription {
  title: string;
  detail: string;
  glyph: string;
}
const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );

/** Names and effect targets refer to stable seat indices, including spectators. */
export function playerName(viewer: Viewer, seat: number): string {
  if (seat === viewer.me) return t("activity.you");
  const player = viewer.players[seat];
  if (!player || player.occupied === false)
    return t("activity.player", { number: seat + 1 });
  return (
    translateMessage(player.nameMessage, player.name) ||
    t("activity.player", { number: seat + 1 })
  );
}

export function joinPlayerNames(names: string[]): string {
  return names.join(t("activity.listSeparator"));
}
export function joinSentences(parts: string[]): string {
  return parts.filter(Boolean).join(getLocale() === "en" ? " " : "");
}

export function affectedTarget(
  event: GameEvent,
  viewer: Viewer,
): number | undefined {
  if (event.target !== undefined) return event.target;
  const drawn = event.drawn.findIndex(
    (count, seat) => seat !== event.actor && count > 0,
  );
  if (drawn >= 0) return drawn;
  // Old two-player snapshots did not include the affected seat.
  if (viewer.players.length === 2)
    return viewer.players.findIndex((_, seat) => seat !== event.actor);
  return undefined;
}

export function swapTransfers(event: GameEvent, viewer: Viewer) {
  if (event.swaps) return event.swaps;
  const target = affectedTarget(event, viewer);
  return target === undefined
    ? []
    : [
        { from: event.actor, to: target },
        { from: target, to: event.actor },
      ];
}

export function skippedPlayers(event: GameEvent, viewer: Viewer): number[] {
  if (event.skipped) return event.skipped;
  if (viewer.players.length === 2)
    return viewer.players.flatMap((_, seat) =>
      seat === event.actor ? [] : [seat],
    );
  return [];
}

/** Describe the state captured with this action, never the current board state. */
export function describeActivity(
  entry: ActivityEntry,
  viewer: Viewer,
): ActivityDescription {
  const name = (seat: number) => playerName(viewer, seat);
  const event = entry.event;
  if (!event)
    return {
      title: t("activity.startTitle"),
      detail: t("activity.startDetail", { color: colorName(entry.color) }),
      glyph: "▶",
    };
  const actor = name(event.actor);
  const affected = affectedTarget(event, viewer);
  const other =
    affected === undefined ? t("activity.penalizedPlayer") : name(affected);
  const target = name(entry.turn);
  const finished = entry.winner !== null;
  const eliminated =
    event.eliminated ??
    (finished && !event.card
      ? event.drawn.flatMap((count, seat) =>
          count > 0 && seat !== entry.winner ? [seat] : [],
        )
      : []);
  const actorEliminated = eliminated.includes(event.actor);
  const nextTurn =
    entry.turn === event.actor
      ? t("activity.playAgain", { actor })
      : t("activity.nextTurn", { target });
  const parts: string[] = [];
  let title: string;
  let glyph = "•";
  if (event.card) {
    title = t("activity.playTitle", { actor });
    if (!event.card.color && event.card.kind !== "roulette")
      parts.push(t("activity.chooseColor", { color: colorName(entry.color) }));
    if (event.card.kind === "discardAll")
      parts.push(t("activity.discardAll", { count: event.discarded }));
    if (finished) {
      parts.push(
        t("activity.emptyHandWinner", { winner: name(entry.winner!) }),
      );
    } else if (event.swapped) {
      const transfers = swapTransfers(event, viewer);
      if (event.card.value === 0 && transfers.length > 2)
        parts.push(t("activity.passHands", { target }));
      else if (viewer.players.length === 2)
        parts.push(t("activity.swapBoth", { target }));
      else {
        const partner = transfers.find(
          (transfer) => transfer.from === event.actor,
        )?.to;
        parts.push(
          partner === undefined
            ? t("activity.swapComplete", { target })
            : t("activity.swapPair", { actor, partner: name(partner), target }),
        );
      }
    } else if (entry.penalty > 0) {
      if (event.card.kind === "wild4" && event.direction !== undefined)
        parts.push(t("activity.reverse"));
      const challenge =
        event.card.kind === "draw4" || event.card.kind === "wild4";
      parts.push(
        t(challenge ? "activity.challengePenalty" : "activity.penalty", {
          count: entry.penalty,
          target,
        }),
      );
    } else if (event.card.kind === "roulette") {
      parts.push(t("activity.rouletteWaiting", { target }));
    } else if (event.card.kind === "reverse" && entry.turn !== event.actor) {
      parts.push(t("activity.reverse"), nextTurn);
    } else if (["skip", "reverse", "skipAll"].includes(event.card.kind)) {
      const skipped = skippedPlayers(event, viewer);
      const skippedNames = joinPlayerNames(skipped.map(name));
      parts.push(
        t("activity.skip", {
          players:
            skippedNames ||
            t(
              event.card.kind === "skipAll"
                ? "activity.everyoneElse"
                : "activity.nextPlayer",
            ),
          next: nextTurn,
        }),
      );
    } else {
      parts.push(
        t("activity.colorTurn", { color: colorName(entry.color), target }),
      );
    }
    if (event.declaredUno) parts.push(t("activity.declaredUno"));
  } else if (event.action === "challenge") {
    title = t(
      event.challengeWon
        ? "activity.challengeWonTitle"
        : "activity.challengeLostTitle",
      { actor },
    );
    glyph = event.challengeWon ? "✓" : "!";
    if (event.challengeWon) {
      parts.push(
        t("activity.challengeWonDetail", {
          other,
          actor,
          count: affected === undefined ? 0 : (event.drawn[affected] ?? 0),
        }),
      );
      if (!finished) parts.push(t("activity.continue", { actor }));
    } else {
      parts.push(
        t("activity.challengeLostDetail", {
          actor,
          count: event.drawn[event.actor] ?? 0,
        }),
      );
      if (!finished && !actorEliminated)
        parts.push(t("activity.skipTurn", { actor, target }));
    }
  } else if (event.action === "uno") {
    title = t("activity.unoTitle", { actor });
    parts.push(t("activity.oneCard"));
    glyph = "UNO";
  } else if (event.action === "catch") {
    title = t("activity.catchTitle", { actor });
    parts.push(
      t("activity.catchDetail", {
        other,
        count: affected === undefined ? 0 : (event.drawn[affected] ?? 0),
      }),
    );
    glyph = "!";
  } else if (event.action === "roulette") {
    title = t("activity.rouletteTitle", { actor });
    parts.push(
      t("activity.rouletteDetail", {
        color: colorName(entry.color),
        count: event.drawn[event.actor] ?? 0,
      }),
    );
    if (!finished && !actorEliminated)
      parts.push(t("activity.skipTurn", { actor, target }));
    glyph = "◉";
  } else {
    const count = event.drawn[event.actor] ?? 0;
    glyph = `+${count}`;
    if ((entry.previousPenalty ?? 0) > 0) {
      title = t("activity.acceptPenaltyTitle", { actor });
      parts.push(
        t("activity.acceptPenaltyDetail", {
          total: entry.previousPenalty ?? 0,
          count,
        }),
      );
      if (!finished)
        parts.push(
          actorEliminated
            ? t("activity.penaltyCleared")
            : t("activity.penaltySkipped", { actor, target }),
        );
    } else {
      title = t("activity.drawTitle", { actor, count });
      if (!finished && !actorEliminated)
        parts.push(
          entry.turn === event.actor
            ? t("activity.drawPlayable")
            : t("activity.emptyDeck", { target }),
        );
    }
  }
  if (eliminated.length) {
    const players = joinPlayerNames(eliminated.map(name));
    parts.push(
      finished
        ? t("activity.eliminatedWinner", {
            players,
            winner: name(entry.winner!),
          })
        : t("activity.eliminatedContinue", { players, target }),
    );
  } else if (finished && !event.card) {
    parts.push(
      t("activity.winnerReason", {
        winner: name(entry.winner!),
        reason: translateMessage(
          entry.reasonMessage,
          getLocale() === "zh-CN" ? entry.reason : "",
        ),
      }),
    );
  }
  return { title, detail: joinSentences(parts), glyph };
}

export function activityMarkup(view: View): string {
  if (!view.activity?.length)
    return `<ol class="activity-list activity-list-legacy">${view.log
      .map((message, index) =>
        translateMessage(
          view.logMessages?.[index],
          getLocale() === "zh-CN" ? message : t("activity.legacyEntry"),
        ),
      )
      .reverse()
      .map((message) => `<li>${escape(message)}</li>`)
      .join("")}</ol>`;
  return `<ol class="activity-list">${view.activity
    .slice()
    .reverse()
    .map((entry) => {
      const description = describeActivity(entry, view);
      const icon = entry.event?.card
        ? `<div class="activity-card" role="img" aria-label="${escape(cardLabel(entry.event.card))}">${cardMarkup(entry.event.card)}</div>`
        : `<span class="activity-glyph" aria-hidden="true">${escape(description.glyph)}</span>`;
      // Roulette cards are public server facts, unlike ordinary private draws.
      const publicReveal =
        entry.event?.action === "roulette" && entry.event.rouletteCards?.length
          ? t("activity.rouletteRevealed", {
              cards: entry.event.rouletteCards.map(cardLabel).join(" → "),
            })
          : null;
      return `<li class="activity-entry" data-activity-id="${entry.id}">${icon}<div class="activity-copy"><b class="activity-title">${escape(description.title)}</b><p class="activity-effect">${escape(description.detail)}</p>${publicReveal ? `<p class="activity-public-note">${escape(publicReveal)}</p>` : ""}</div></li>`;
    })
    .join("")}</ol>`;
}
