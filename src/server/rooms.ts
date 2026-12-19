import { GameError } from "./messages.js";
import { randomBytes } from "node:crypto";
import { act, eliminatePlayer, newGame, playable, type Game } from "./game.js";
import { DebugRecords } from "./debug-records.js";
import {
  COLORS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  RECONNECT_GRACE_MS,
} from "../shared/types.js";
import type {
  Card,
  DebugEntry,
  DebugState,
  RoomAction,
  View,
  LocalizedMessage,
} from "../shared/types.js";
interface Seat {
  token: string;
  socket: string | null;
  name: string;
  nameMessage?: LocalizedMessage;
  deadline: number | null;
  rematch: boolean;
  ready: boolean;
}
interface Room {
  id: string;
  seats: (Seat | null)[];
  game: Game | null;
  pausedBy: number | null;
  revision: number;
  closed: boolean;
  round: number;
  host: number;
  roundNames: string[];
  roundNameMessages: (LocalizedMessage | undefined)[];
}
type Audit = Pick<
  DebugEntry,
  "kind" | "actor" | "action" | "before" | "requestedRevision"
>;
export class Rooms {
  rooms = new Map<string, Room>();
  constructor(
    private emit: (socket: string, v: View) => void,
    private grace = RECONNECT_GRACE_MS,
    private now = () => Date.now(),
    private debug = new DebugRecords(),
  ) {}
  create(socket: string, name: string) {
    if (this.rooms.size >= 1000)
      throw new GameError(
        "server.error.serverRoomsFull",
        "房间已满，请稍后再试。",
      );
    const id = randomBytes(9).toString("base64url");
    const r: Room = {
      id,
      seats: [],
      game: null,
      pausedBy: null,
      revision: 0,
      closed: false,
      round: 0,
      host: 0,
      roundNames: [],
      roundNameMessages: [],
    };
    this.rooms.set(id, r);
    return this.join(id, socket, name);
  }
  join(id: string, socket: string, name: string, token?: string) {
    const r = this.rooms.get(id);
    if (!r)
      throw new GameError(
        "server.error.roomMissing",
        "房间不存在或已销毁，请创建新房间。",
      );
    const old = r.seats.findIndex((s) => !!s && !!token && s.token === token);
    if (old >= 0) {
      const s = r.seats[old]!;
      if (s.deadline !== null && s.deadline <= this.now()) {
        this.expire();
        throw new GameError(
          "server.error.reconnectExpired",
          "重连已超过 5 分钟。",
        );
      }
      if (s.socket && s.socket !== socket)
        throw new GameError(
          "server.error.seatInUse",
          "这个席位已在另一个页面连接。",
        );
      const before = this.debugState(r);
      s.socket = socket;
      s.deadline = null;
      this.ensureHost(r);
      this.publish(
        r,
        before ? { kind: "reconnect", actor: old, before } : undefined,
      );
      return { room: id, token: s.token };
    }
    if (r.closed || r.game)
      throw new GameError(
        "server.error.roomStarted",
        "房间已经开始或结束，不能加入。",
      );
    let p = r.seats.findIndex((s) => !s);
    if (p < 0) p = r.seats.length;
    if (p >= MAX_PLAYERS)
      throw new GameError("server.error.roomFull", "房间已有 6 位玩家。");
    const s: Seat = {
      token: randomBytes(24).toString("base64url"),
      socket,
      name: name.trim().slice(0, 16) || `玩家 ${p + 1}`,
      ...(!name.trim()
        ? {
            nameMessage: {
              key: "server.player.default",
              params: { player: p + 1 },
            },
          }
        : {}),
      deadline: null,
      rematch: false,
      ready: false,
    };
    r.seats[p] = s;
    this.resetReady(r);
    this.ensureHost(r);
    this.publish(r);
    return { room: id, token: s.token };
  }
  find(socket: string): { r: Room; p: number } {
    for (const r of this.rooms.values()) {
      const p = r.seats.findIndex((s) => s?.socket === socket);
      if (p >= 0) return { r, p };
    }
    throw new GameError("server.error.notSeated", "请先加入房间。");
  }
  update(socket: string, revision: number, action: RoomAction) {
    const { r, p } = this.find(socket);
    const before = this.debugState(r);
    const audit: Audit = {
      kind: "action",
      actor: p,
      action: this.debugAction(action),
      before,
      requestedRevision: revision,
    };
    try {
      // Readiness only sets this seat's flag, so concurrent ready clicks may
      // share a revision. Starting and playing still require the latest state.
      const readiness = action.type === "ready" || action.type === "rematch";
      if (
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        revision > r.revision ||
        (!readiness && revision !== r.revision)
      )
        throw new GameError(
          "server.error.staleState",
          "状态已更新，请重新操作。",
        );
      if (r.closed)
        throw new GameError(
          "server.error.roomClosed",
          "有玩家已离开，请创建新房间。",
        );
      if (
        action.type === "play" &&
        (typeof action.cardId !== "string" ||
          action.cardId.length > 64 ||
          (action.uno !== undefined && typeof action.uno !== "boolean"))
      )
        throw new GameError("server.error.invalidCard", "无效牌。");
      if (
        "color" in action &&
        action.color !== undefined &&
        !COLORS.includes(action.color)
      )
        throw new GameError("server.error.invalidColor", "请选择有效颜色。");
      if (
        "target" in action &&
        action.target !== undefined &&
        (!Number.isInteger(action.target) ||
          action.target < 0 ||
          action.target >= r.seats.length)
      )
        throw new GameError("server.error.choosePlayer", "请选择有效玩家。");
      if (action.type === "ready" || action.type === "rematch") {
        if (r.game && r.game.winner === null)
          throw new GameError("server.error.roundInProgress", "本局还未结束。");
        if (action.type === "ready" && typeof action.ready !== "boolean")
          throw new GameError("server.error.invalidReady", "无效准备状态。");
        const ready = action.type === "rematch" || action.ready;
        r.seats[p]!.ready = ready;
        r.seats[p]!.rematch = ready;
      } else if (action.type === "start") {
        if (r.host !== p)
          throw new GameError(
            "server.error.hostOnly",
            "只有房主可以开始游戏。",
          );
        if (!this.canStart(r))
          throw new GameError(
            "server.error.notReady",
            "至少需要 2 位玩家，所有玩家在线并准备后才能开始。",
          );
        // Record the old round before seat compaction changes player indices.
        this.record(r, audit, true, undefined, r.revision + 1);
        if (r.game) r.round++;
        const host = r.seats[r.host];
        r.seats = r.seats.filter((seat): seat is Seat => seat !== null);
        r.host = r.seats.indexOf(host);
        this.resetReady(r);
        r.pausedBy = null;
        this.startRound(r);
        this.publish(r);
        return;
      } else {
        if (!r.game || r.game.winner !== null)
          throw new GameError("server.error.notPlaying", "当前不在对局中。");
        if (r.game.eliminated[p])
          throw new GameError(
            "server.error.spectator",
            "你已淘汰，可以观战并等待下一局。",
          );
        if (action.type === "pause") {
          if (r.pausedBy === null) r.pausedBy = p;
        } else if (action.type === "resume") {
          if (r.pausedBy !== p)
            throw new GameError(
              "server.error.pauseOwner",
              "请等待发起暂停的玩家继续。",
            );
          r.pausedBy = null;
        } else {
          if (r.pausedBy !== null || this.disconnected(r))
            throw new GameError("server.error.paused", "游戏已暂停。");
          act(r.game, p, action);
        }
      }
    } catch (error) {
      this.record(
        r,
        audit,
        false,
        error instanceof Error ? error.message : "操作失败。",
        r.revision,
        error instanceof GameError
          ? error.localizedMessage
          : { key: "server.error.requestFailed" },
      );
      throw error;
    }
    this.publish(r, audit);
  }
  disconnect(socket: string) {
    try {
      const { r, p } = this.find(socket);
      const before = this.debugState(r);
      r.seats[p]!.socket = null;
      r.seats[p]!.deadline = this.now() + this.grace;
      r.seats[p]!.ready = false;
      r.seats[p]!.rematch = false;
      this.ensureHost(r);
      this.publish(
        r,
        before ? { kind: "disconnect", actor: p, before } : undefined,
      );
    } catch {}
  }
  leave(socket: string) {
    const { r, p } = this.find(socket);
    this.remove(r, p, `玩家 ${p + 1} 离开了房间。`, "leave");
  }
  private remove(r: Room, p: number, reason: string, kind: "leave" | "expire") {
    const before = this.debugState(r);
    r.seats[p] = null;
    if (r.game && r.game.winner === null)
      eliminatePlayer(r.game, p, reason, {
        key: kind === "leave" ? "server.log.left" : "server.log.expired",
        params: { player: p + 1 },
      });
    if (r.pausedBy === p || r.game?.winner !== null) r.pausedBy = null;
    if (r.game) r.closed = r.seats.filter(Boolean).length < MIN_PLAYERS;
    this.resetReady(r);
    this.ensureHost(r);
    if (r.seats.every((s) => !s)) {
      if (before)
        this.record(
          r,
          { kind, actor: p, before },
          true,
          undefined,
          r.revision + 1,
        );
      this.rooms.delete(r.id);
      this.debug.deleteRoom(r.id);
      return;
    }
    this.publish(r, before ? { kind, actor: p, before } : undefined);
  }
  expire() {
    for (const r of this.rooms.values())
      for (let p = 0; p < r.seats.length; p++) {
        const s = r.seats[p];
        if (
          s?.deadline !== null &&
          s?.deadline !== undefined &&
          s.deadline <= this.now()
        )
          this.remove(r, p, `玩家 ${p + 1} 断线超过 5 分钟。`, "expire");
      }
  }
  view(r: Room, p: number): View {
    const g = r.game,
      active =
        !!g &&
        g.winner === null &&
        r.pausedBy === null &&
        !g.eliminated[p] &&
        !this.disconnected(r);
    return {
      debugRounds: this.debug.summaries(r.id),
      roundId: g?.roundId ?? null,
      event: g?.event ?? null,
      activity: g?.activity ?? [],
      room: r.id,
      revision: r.revision,
      me: p,
      host: r.host,
      capacity: MAX_PLAYERS,
      canStart: this.canStart(r),
      direction: g?.direction ?? 1,
      catchTargets: active
        ? g!.vulnerable.flatMap((vulnerable, i) =>
            vulnerable && i !== p && !g!.eliminated[i] ? [i] : [],
          )
        : [],
      players: r.seats.map((s, i) => ({
        name: s?.name ?? r.roundNames[i] ?? "空位",
        ...((s?.nameMessage ?? r.roundNameMessages[i])
          ? { nameMessage: s?.nameMessage ?? r.roundNameMessages[i] }
          : !s && !r.roundNames[i]
            ? { nameMessage: { key: "server.player.empty" } }
            : {}),
        connected: !!s?.socket,
        count: g?.hands[i]?.length ?? 0,
        deadline: s?.deadline ?? null,
        rematch: s?.rematch ?? false,
        ready: s?.ready ?? false,
        occupied: !!s,
        eliminated: g?.eliminated[i] ?? false,
      })),
      phase: !g ? "waiting" : g.winner !== null ? "finished" : "playing",
      hand: g?.hands[p] ?? [],
      top: g?.discard.at(-1) ?? null,
      drawPileCount: g?.deck.length ?? 0,
      color: g?.color ?? null,
      turn: g?.turn ?? 0,
      playable:
        active && g!.turn === p
          ? g!.hands[p].filter((c) => playable(g!, c)).map((c) => c.id)
          : [],
      penalty: g?.penalty ?? 0,
      lastPenalty: g?.lastPenalty ?? 0,
      challenge: active && !!g?.challenge && g.turn === p,
      roulette: active && !!g?.roulette && g.turn === p,
      winner: g?.winner ?? null,
      reason: g?.reason ?? "",
      ...(g?.reasonMessage ? { reasonMessage: g.reasonMessage } : {}),
      pausedBy: r.pausedBy,
      disconnected: this.disconnected(r),
      log: g?.log ?? [],
      logMessages: g?.logMessages ?? [],
      canCatch:
        active &&
        g!.vulnerable.some(
          (vulnerable, i) => vulnerable && i !== p && !g!.eliminated[i],
        ),
      unoNeeded: active && !!g?.vulnerable[p],
      closed: r.closed,
    };
  }
  debugSnapshot(socket: string, roundId?: string) {
    const { r } = this.find(socket);
    const selected = roundId ?? r.game?.roundId;
    if (!selected)
      throw new GameError(
        "server.error.noDebugRound",
        "对局尚未开始，暂无调试记录。",
      );
    return this.debug.export(
      r.id,
      selected,
      this.timestamp(),
      selected === r.game?.roundId ? this.debugState(r)! : undefined,
    );
  }
  private resetReady(r: Room) {
    for (const seat of r.seats)
      if (seat) {
        seat.ready = false;
        seat.rematch = false;
      }
  }
  private ensureHost(r: Room) {
    if (r.seats[r.host]?.socket) return;
    const online = r.seats.findIndex((seat) => !!seat?.socket);
    r.host = online >= 0 ? online : r.seats.findIndex((seat) => !!seat);
  }
  private canStart(r: Room) {
    const players = r.seats.filter((seat): seat is Seat => !!seat);
    return (
      !r.closed &&
      (!r.game || r.game.winner !== null) &&
      players.length >= MIN_PLAYERS &&
      players.length <= MAX_PLAYERS &&
      players.every((seat) => !!seat.socket && seat.ready)
    );
  }
  private disconnected(r: Room) {
    return r.seats.some(
      (seat, i) =>
        !!seat &&
        !seat.socket &&
        (!r.game || r.game.winner !== null || !r.game.eliminated[i]),
    );
  }
  private timestamp() {
    return new Date(this.now()).toISOString();
  }
  private startRound(r: Room) {
    let initialDeck: Card[] = [];
    r.roundNames = r.seats.map((seat) => seat!.name);
    r.roundNameMessages = r.seats.map((seat) => seat!.nameMessage);
    r.game = newGame(
      r.round % r.seats.length,
      (cards) => {
        initialDeck = cards;
      },
      r.seats.length,
    );
    this.debug.start(
      r.id,
      r.round + 1,
      initialDeck,
      this.debugState(r, r.revision + 1)!,
      this.timestamp(),
    );
  }
  private debugState(r: Room, revision = r.revision): DebugState | null {
    if (!r.game) return null;
    const {
      roundId,
      event,
      hands,
      deck,
      discard,
      color,
      turn,
      direction,
      eliminated,
      penalty,
      lastPenalty,
      challenge,
      roulette,
      winner,
      reason,
      reasonMessage,
      log,
      logMessages,
      vulnerable,
    } = r.game;
    return structuredClone({
      game: {
        roundId,
        event,
        hands,
        deck,
        discard,
        color,
        turn,
        direction,
        eliminated,
        penalty,
        lastPenalty,
        challenge,
        roulette,
        winner,
        reason,
        ...(reasonMessage ? { reasonMessage } : {}),
        log,
        ...(logMessages ? { logMessages } : {}),
        vulnerable,
      },
      revision,
      pausedBy: r.pausedBy,
      closed: r.closed,
      players: r.seats.map((s, i) => ({
        name: s?.name ?? r.roundNames[i] ?? "空位",
        connected: !!s?.socket,
        deadline: s?.deadline ?? null,
        rematch: s?.rematch ?? false,
      })),
    });
  }
  private debugAction(action: RoomAction): DebugEntry["action"] {
    const safe: NonNullable<DebugEntry["action"]> = { type: action.type };
    if (action.type === "play") {
      if (typeof action.cardId === "string" && action.cardId.length <= 64)
        safe.cardId = action.cardId;
      // Preserve an old client's request for debugging, not as a declaration.
      if (typeof action.uno === "boolean") safe.uno = action.uno;
    }
    if (
      (action.type === "play" || action.type === "roulette") &&
      COLORS.includes(action.color!)
    )
      safe.color = action.color;
    if (
      "target" in action &&
      Number.isInteger(action.target) &&
      action.target! >= 0 &&
      action.target! < MAX_PLAYERS
    )
      safe.target = action.target;
    if (action.type === "ready" && typeof action.ready === "boolean")
      safe.ready = action.ready;
    return safe;
  }
  private record(
    r: Room,
    audit: Audit,
    accepted: boolean,
    error?: string,
    revision = r.revision,
    message?: LocalizedMessage,
  ) {
    const after = this.debugState(r, revision);
    if (!after || !audit.before) return;
    this.debug.append(r.id, audit.before.game.roundId, {
      ...audit,
      at: this.timestamp(),
      accepted,
      ...(error ? { error } : {}),
      ...(message ? { message } : {}),
      after,
    });
  }
  private publish(r: Room, audit?: Audit) {
    r.revision++;
    if (audit) this.record(r, audit, true);
    r.seats.forEach((s, p) => {
      if (s?.socket) this.emit(s.socket, this.view(r, p));
    });
  }
}
