import { GameError } from "./messages.js";
import { randomInt, randomUUID } from "node:crypto";
import {
  COLORS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  colorNames,
  kindNames,
  type Action,
  type ActivityEntry,
  type Card,
  type Color,
  type GameEvent,
  type LocalizedMessage,
} from "../shared/types.js";
const CHALLENGEABLE_KINDS: ReadonlySet<Card["kind"]> = new Set([
  "draw4",
  "wild4",
]);
export interface Game {
  roundId: string;
  event: GameEvent | null;
  hands: Card[][];
  deck: Card[];
  discard: Card[];
  color: Color;
  turn: number;
  direction: 1 | -1;
  eliminated: boolean[];
  penalty: number;
  lastPenalty: number;
  challenge: null | {
    offender: number;
    illegal: boolean;
  };
  roulette: boolean;
  winner: number | null;
  reason: string;
  reasonMessage?: LocalizedMessage;
  log: string[];
  logMessages?: LocalizedMessage[];
  activity: ActivityEntry[];
  vulnerable: boolean[];
}
export function shuffle<T>(cards: T[]): T[] {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
export function deck(): Card[] {
  const cards: Card[] = [];
  const add = (
    color: Color | null,
    kind: Card["kind"],
    n: number,
    value?: number,
  ) => {
    for (let i = 0; i < n; i++)
      cards.push({
        id: randomUUID(),
        color,
        kind,
        ...(value === undefined ? {} : { value }),
      });
  };
  for (const color of COLORS) {
    for (let v = 0; v < 10; v++) add(color, "number", 2, v);
    for (const k of ["skip", "reverse", "draw2", "discardAll"] as const)
      add(color, k, 3);
    add(color, "draw4", 2);
    add(color, "skipAll", 2);
  }
  add(null, "wild4", 8);
  add(null, "wild6", 4);
  add(null, "wild10", 4);
  add(null, "roulette", 8);
  return cards;
}
export function newGame(
  turn = 0,
  captureInitialDeck?: (cards: Card[]) => void,
  playerCount = 2,
): Game {
  if (
    !Number.isInteger(playerCount) ||
    playerCount < MIN_PLAYERS ||
    playerCount > MAX_PLAYERS
  )
    throw new GameError(
      "server.error.playerCount",
      `对局人数必须为 ${MIN_PLAYERS}–${MAX_PLAYERS} 人。`,
      { min: MIN_PLAYERS, max: MAX_PLAYERS },
    );
  if (!Number.isInteger(turn) || turn < 0 || turn >= playerCount)
    throw new GameError("server.error.startingPlayer", "无效的起始玩家。");
  const pile = shuffle(deck()),
    hands = Array.from({ length: playerCount }, () => [] as Card[]);
  captureInitialDeck?.([...pile]);
  for (let i = 0; i < 7; i++) for (const hand of hands) hand.push(pile.pop()!);
  const discard: Card[] = [];
  do {
    discard.push(pile.pop()!);
  } while (discard.at(-1)!.kind !== "number");
  const g: Game = {
    roundId: randomUUID(),
    event: null,
    hands,
    deck: pile,
    discard,
    color: discard.at(-1)!.color!,
    turn,
    direction: 1,
    eliminated: Array<boolean>(playerCount).fill(false),
    penalty: 0,
    lastPenalty: 0,
    challenge: null,
    roulette: false,
    winner: null,
    reason: "",
    log: ["新一局开始，每人 7 张牌。"],
    logMessages: [{ key: "server.log.newRound" }],
    activity: [],
    vulnerable: Array<boolean>(playerCount).fill(false),
  };
  g.activity.push(activityEntry(g, [...g.log], 0, g.logMessages));
  return g;
}
export function amount(c: Card): number {
  return (
    (
      { draw2: 2, draw4: 4, wild4: 4, wild6: 6, wild10: 10 } as Partial<
        Record<Card["kind"], number>
      >
    )[c.kind] ?? 0
  );
}
export function stackable(
  g: Pick<Game, "roulette" | "winner" | "penalty" | "lastPenalty">,
  c: Card,
): boolean {
  return (
    !g.roulette &&
    g.winner === null &&
    g.penalty > 0 &&
    amount(c) >= g.lastPenalty
  );
}
export function playable(
  g: Pick<
    Game,
    "roulette" | "winner" | "penalty" | "lastPenalty" | "discard" | "color"
  >,
  c: Card,
): boolean {
  if (g.roulette || g.winner !== null) return false;
  if (g.penalty) return amount(c) >= g.lastPenalty;
  const top = g.discard.at(-1)!;
  return (
    !c.color ||
    c.color === g.color ||
    (c.kind === top.kind && (c.kind !== "number" || c.value === top.value))
  );
}
const actionNotes = new WeakMap<Game, string[]>();
const localizedNotes = new WeakMap<Game, LocalizedMessage[]>();
interface ActionEffects {
  drawn: number[];
  target?: number;
  swaps: { from: number; to: number }[];
  skipped: number[];
  eliminated: number[];
  rouletteCards: Card[];
}
const actionEffects = new WeakMap<Game, ActionEffects>();
function activePlayers(g: Game): number[] {
  return g.hands.flatMap((_, p) => (g.eliminated[p] ? [] : [p]));
}
/** Seat indices remain stable throughout a round, including after elimination. */
export function nextActivePlayer(g: Game, from: number, steps = 1): number {
  if (!activePlayers(g).length) return from;
  let p = from;
  for (let i = 0; i < steps; i++) {
    do {
      p = (p + g.direction + g.hands.length) % g.hands.length;
    } while (g.eliminated[p]);
  }
  return p;
}
/** Keep eliminated hands until the draw pile needs their cards to continue. */
export function eliminatePlayer(
  g: Game,
  p: number,
  reason: string,
  message?: LocalizedMessage,
): void {
  if (g.winner !== null || g.eliminated[p]) return;
  if (!Number.isInteger(p) || p < 0 || p >= g.hands.length)
    throw new GameError("server.error.invalidPlayer", "无效玩家。");
  g.eliminated[p] = true;
  g.vulnerable[p] = false;
  actionEffects.get(g)?.eliminated.push(p);
  note(
    g,
    `玩家 ${p + 1} 淘汰：${reason}`,
    message ?? { key: "server.log.eliminated", params: { player: p + 1 } },
  );
  if (g.challenge?.offender === p) g.challenge = null;
  if (g.turn === p) {
    g.penalty = 0;
    g.lastPenalty = 0;
    g.challenge = null;
    g.roulette = false;
    g.turn = nextActivePlayer(g, p);
  }
  const remaining = activePlayers(g);
  if (remaining.length === 1) {
    const key =
      message?.key === "server.log.left"
        ? "server.reason.lastStandingLeft"
        : message?.key === "server.log.expired"
          ? "server.reason.lastStandingExpired"
          : message?.key === "server.log.mercyEliminated"
            ? "server.reason.lastStandingMercy"
            : "server.reason.lastStanding";
    win(g, remaining[0], `其余玩家均已淘汰，成为最后的存活玩家。${reason}`, {
      key,
      ...(key === "server.reason.lastStanding"
        ? {}
        : { params: { player: p + 1 } }),
    });
  }
}
function closeUnoWindow(g: Game): void {
  g.vulnerable.fill(false);
}
function note(g: Game, text: string, message: LocalizedMessage) {
  actionNotes.get(g)?.push(text);
  localizedNotes.get(g)?.push(message);
  g.logMessages = [...(g.logMessages ?? []), message].slice(-12);
  g.log.push(text);
  g.log = g.log.slice(-12);
}
function activityEntry(
  g: Game,
  messages: string[],
  previousPenalty = 0,
  logMessages: LocalizedMessage[] = [],
): ActivityEntry {
  // Record only public facts and the result at this moment, never private hands.
  return structuredClone({
    id: g.event?.id ?? 0,
    event: g.event,
    color: g.color,
    turn: g.turn,
    penalty: g.penalty,
    previousPenalty,
    roulette: g.roulette,
    winner: g.winner,
    reason: g.reason,
    ...(g.reasonMessage ? { reasonMessage: g.reasonMessage } : {}),
    messages,
    logMessages,
  });
}
function win(
  g: Game,
  p: number,
  reason: string,
  reasonMessage: LocalizedMessage,
) {
  g.winner = p;
  g.reason = reason;
  g.reasonMessage = reasonMessage;
  g.challenge = null;
  g.roulette = false;
  g.penalty = 0;
  g.lastPenalty = 0;
}
function take(g: Game, p: number): Card | undefined {
  if (g.eliminated[p] || g.winner !== null) return;
  if (!g.deck.length) {
    const top = g.discard.pop()!;
    g.deck = shuffle(g.discard);
    g.discard = [top];
    // With eight players, eliminated hands can otherwise strand 150 of the
    // 168 cards. Reclaim them only after ordinary discard recycling runs out,
    // keeping the current top card and every surviving hand untouched.
    if (!g.deck.length) {
      const reclaimed = g.hands.flatMap((hand, seat) => {
        if (!g.eliminated[seat]) return [];
        g.hands[seat] = [];
        return hand;
      });
      g.deck = shuffle(reclaimed);
    }
  }
  const c = g.deck.pop();
  if (!c) return;
  g.hands[p].push(c);
  const effects = actionEffects.get(g);
  if (effects) effects.drawn[p]++;
  g.vulnerable[p] = false;
  if (g.hands[p].length >= 25)
    eliminatePlayer(g, p, "达到 25 张手牌，触发 Mercy 淘汰。", {
      key: "server.log.mercyEliminated",
      params: { player: p + 1 },
    });
  return c;
}
function takeMany(g: Game, p: number, n: number) {
  for (let i = 0; i < n && g.winner === null && !g.eliminated[p]; i++)
    if (!take(g, p)) break;
}
export function act(g: Game, p: number, a: Action): void {
  if (!Number.isInteger(p) || p < 0 || p >= g.hands.length)
    throw new GameError("server.error.invalidPlayer", "无效玩家。");
  const card =
    a.type === "play" ? g.hands[p].find((c) => c.id === a.cardId) : undefined;
  const previousCount = g.hands[p].length;
  const challengeWon = g.challenge?.illegal;
  const previousPenalty = g.penalty;
  const messages: string[] = [];
  const logMessages: LocalizedMessage[] = [];
  const effects: ActionEffects = {
    drawn: g.hands.map(() => 0),
    swaps: [],
    skipped: [],
    eliminated: [],
    rouletteCards: [],
  };
  actionNotes.set(g, messages);
  localizedNotes.set(g, logMessages);
  actionEffects.set(g, effects);
  try {
    applyAction(g, p, a);
  } finally {
    actionNotes.delete(g);
    localizedNotes.delete(g);
    actionEffects.delete(g);
  }
  const swapped = effects.swaps.length > 0;
  g.event = {
    id: (g.event?.id ?? 0) + 1,
    action: a.type,
    actor: p,
    ...(card ? { card } : {}),
    drawn: effects.drawn,
    swapped,
    discarded:
      a.type === "play" && !swapped ? previousCount - g.hands[p].length : 0,
    ...(a.type === "challenge" ? { challengeWon } : {}),
    declaredUno: a.type === "uno",
    ...(effects.target === undefined ? {} : { target: effects.target }),
    ...(effects.swaps.length ? { swaps: effects.swaps } : {}),
    ...(effects.skipped.length ? { skipped: effects.skipped } : {}),
    ...(effects.eliminated.length ? { eliminated: effects.eliminated } : {}),
    direction: g.direction,
    ...(a.type === "roulette" ? { rouletteCards: effects.rouletteCards } : {}),
  };
  g.activity.push(activityEntry(g, messages, previousPenalty, logMessages));
  g.activity = g.activity.slice(-12);
}
function applyAction(g: Game, p: number, a: Action): void {
  if (g.winner !== null)
    throw new GameError("server.error.roundFinished", "本局已经结束。");
  if (g.eliminated[p])
    throw new GameError(
      "server.error.eliminated",
      "你已淘汰，请等待本局结束。",
    );
  const effects = actionEffects.get(g)!;
  const requiresTurn = a.type !== "uno" && a.type !== "catch";
  if (requiresTurn) {
    if (g.turn !== p)
      throw new GameError("server.error.notYourTurn", "还没轮到你。");
    if (g.roulette && a.type !== "challenge" && a.type !== "roulette")
      throw new GameError("server.error.rouletteColor", "请先选择轮盘颜色。");
  }
  switch (a.type) {
    case "uno": {
      if (g.hands[p].length !== 1)
        throw new GameError(
          "server.error.unoOneCard",
          "只剩一张牌时才能喊 UNO。",
        );
      g.vulnerable[p] = false;
      note(g, `玩家 ${p + 1} 喊了 UNO！`, {
        key: "server.log.uno",
        params: { player: p + 1 },
      });
      return;
    }
    case "catch": {
      const targets = activePlayers(g).filter(
        (q) => q !== p && g.vulnerable[q],
      );
      if (a.target === undefined && targets.length > 1)
        throw new GameError(
          "server.error.chooseCatchTarget",
          "请选择要抓漏喊的玩家。",
        );
      const target = a.target ?? targets[0];
      if (!Number.isInteger(target) || !targets.includes(target))
        throw new GameError("server.error.noMissedUno", "该玩家没有漏喊 UNO。");
      effects.target = target;
      takeMany(g, target, 2);
      g.vulnerable[target] = false;
      note(g, `抓到漏喊 UNO！玩家 ${target + 1} 罚抽 2 张。`, {
        key: "server.log.caught",
        params: { player: target + 1 },
      });
      return;
    }
    case "challenge": {
      const c = g.challenge;
      if (!c)
        throw new GameError(
          "server.error.challengeUnavailable",
          "当前不能质疑。",
        );
      effects.target = c.offender;
      closeUnoWindow(g);
      const total = g.penalty;
      g.challenge = null;
      // A challenge settles the entire stack, regardless of its outcome.
      g.penalty = 0;
      g.lastPenalty = 0;
      if (c.illegal) {
        takeMany(g, c.offender, total);
        note(
          g,
          `质疑成功：出牌者仍有原颜色且当时可出的牌，承担全部累计罚抽 ${total} 张。你无需抽牌，罚抽已清零。${g.winner === null ? "你的回合继续。" : "本局结束。"}`,
          { key: "server.log.challengeWon", params: { count: total } },
        );
      } else {
        const n = total + 2;
        takeMany(g, p, n);
        g.turn = nextActivePlayer(g, p);
        effects.skipped.push(p);
        note(g, `质疑失败：罚抽 ${n} 张，跳过回合。`, {
          key: "server.log.challengeLost",
          params: { count: n },
        });
      }
      return;
    }
    case "roulette": {
      if (!g.roulette)
        throw new GameError("server.error.invalidAction", "无效操作。");
      if (!COLORS.includes(a.color))
        throw new GameError("server.error.rouletteColor", "请先选择轮盘颜色。");
      closeUnoWindow(g);
      g.color = a.color;
      const revealed: string[] = [];
      let n = 0;
      while (g.winner === null && !g.eliminated[p]) {
        const c = take(g, p);
        if (!c) break;
        n++;
        effects.rouletteCards.push(c);
        revealed.push(
          `${c.color ? colorNames[c.color] : "万能"} ${c.kind === "number" ? c.value : kindNames[c.kind]}`,
        );
        if (c.color === a.color) break;
      }
      if (revealed.length)
        note(g, `轮盘公开翻牌：${revealed.join(" → ")}`, {
          key: "server.log.rouletteReveal",
          params: { count: revealed.length },
        });
      g.roulette = false;
      g.turn = nextActivePlayer(g, p);
      effects.skipped.push(p);
      note(
        g,
        `玩家 ${p + 1} 选择${colorNames[a.color]}，轮盘抽取 ${n} 张，跳过回合。`,
        { key: "server.log.roulette", params: { player: p + 1, count: n } },
      );
      return;
    }
    case "draw": {
      if (!g.penalty && g.hands[p].some((c) => playable(g, c)))
        throw new GameError(
          "server.error.playBeforeDraw",
          "有可出的牌，请先出牌。",
        );
      closeUnoWindow(g);
      g.challenge = null;
      if (g.penalty) {
        const n = g.penalty;
        takeMany(g, p, n);
        g.penalty = 0;
        g.lastPenalty = 0;
        g.turn = nextActivePlayer(g, p);
        effects.skipped.push(p);
        note(g, `玩家 ${p + 1} 接受罚抽 ${n} 张，跳过回合。`, {
          key: "server.log.penalty",
          params: { player: p + 1, count: n },
        });
        return;
      }
      let n = 0;
      while (g.winner === null && !g.eliminated[p]) {
        const c = take(g, p);
        if (!c) {
          g.turn = nextActivePlayer(g, p);
          break;
        }
        n++;
        if (playable(g, c)) break;
      }
      note(g, `玩家 ${p + 1} 抽了 ${n} 张牌。`, {
        key: "server.log.draw",
        params: { player: p + 1, count: n },
      });
      return;
    }
    case "play": {
      const card = g.hands[p].find((c) => c.id === a.cardId);
      if (!card || !playable(g, card))
        throw new GameError(
          "server.error.cardUnplayable",
          "这张牌现在不能出。",
        );
      if (
        !card.color &&
        card.kind !== "roulette" &&
        (!a.color || !COLORS.includes(a.color))
      )
        throw new GameError("server.error.invalidColor", "请选择有效的颜色。");
      const active = activePlayers(g);
      let swapTarget: number | undefined;
      if (card.kind === "number" && card.value === 7 && g.hands[p].length > 1) {
        swapTarget =
          a.target ??
          (active.length === 2 ? nextActivePlayer(g, p) : undefined);
        if (
          swapTarget === undefined ||
          !Number.isInteger(swapTarget) ||
          swapTarget === p ||
          !active.includes(swapTarget)
        )
          throw new GameError(
            "server.error.chooseSwapTarget",
            "请选择一位尚未淘汰的其他玩家交换手牌。",
          );
      }
      const previous = g.penalty;
      closeUnoWindow(g);
      g.challenge = null;
      if (CHALLENGEABLE_KINDS.has(card.kind)) {
        // Check alternatives before this play changes the active color or penalty.
        const illegal = g.hands[p].some(
          (c) =>
            c.id !== card.id &&
            c.color === g.color &&
            (g.penalty ? stackable(g, c) : playable(g, c)),
        );
        g.challenge = { offender: p, illegal };
      }
      g.hands[p] = g.hands[p].filter((c) => c.id !== card.id);
      if (card.kind === "discardAll") {
        const extra = g.hands[p].filter((c) => c.color === card.color);
        g.hands[p] = g.hands[p].filter((c) => c.color !== card.color);
        g.discard.push(...extra);
      }
      g.discard.push(card);
      if (card.color) g.color = card.color;
      else if (card.kind !== "roulette" && a.color) g.color = a.color;
      note(
        g,
        `玩家 ${p + 1} 打出${card.color ? colorNames[card.color] : ""}${card.kind === "number" ? card.value : kindNames[card.kind]}。`,
        { key: "server.log.play", params: { player: p + 1 } },
      );
      if (!g.hands[p].length) {
        win(g, p, "率先出完所有手牌。", { key: "server.reason.emptyHand" });
        return;
      }
      if (card.kind === "reverse" || card.kind === "wild4")
        g.direction = g.direction === 1 ? -1 : 1;
      g.turn = nextActivePlayer(g, p);
      if (swapTarget !== undefined) {
        [g.hands[p], g.hands[swapTarget]] = [g.hands[swapTarget], g.hands[p]];
        effects.target = swapTarget;
        effects.swaps.push(
          { from: p, to: swapTarget },
          { from: swapTarget, to: p },
        );
        for (const q of [p, swapTarget])
          g.vulnerable[q] = g.hands[q].length === 1;
        note(g, `玩家 ${p + 1} 与玩家 ${swapTarget + 1} 交换了全部手牌。`, {
          key: "server.log.swap",
          params: { player: p + 1, target: swapTarget + 1 },
        });
      } else if (card.kind === "number" && card.value === 0) {
        const previousHands = [...g.hands];
        for (const from of active) {
          const to = nextActivePlayer(g, from);
          g.hands[to] = previousHands[from];
          effects.swaps.push({ from, to });
          g.vulnerable[to] = g.hands[to].length === 1;
        }
        note(
          g,
          `所有尚未淘汰的玩家按${g.direction === 1 ? "顺时针" : "逆时针"}方向传递手牌。`,
          {
            key:
              g.direction === 1
                ? "server.log.passClockwise"
                : "server.log.passCounterclockwise",
          },
        );
      } else {
        // Legacy play.uno never declares UNO; the player must act after playing.
        g.vulnerable[p] = g.hands[p].length === 1;
      }
      if (card.kind === "skip") {
        effects.skipped.push(g.turn);
        g.turn = nextActivePlayer(g, p, 2);
      } else if (card.kind === "reverse" && active.length === 2) {
        effects.skipped.push(g.turn);
        g.turn = p;
      } else if (card.kind === "skipAll") {
        effects.skipped.push(...active.filter((q) => q !== p));
        g.turn = p;
      }
      if (amount(card)) {
        g.penalty = previous + amount(card);
        g.lastPenalty = amount(card);
      }
      if (card.kind === "roulette") g.roulette = true;
      return;
    }
    default:
      throw new GameError("server.error.invalidAction", "无效操作。");
  }
}
