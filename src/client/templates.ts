import { MAX_PLAYERS, type View } from "../shared/types";
import { DECK_SIZE } from "../shared/deck";
import { ringTable } from "./ring-table";
import { hasTableSeat } from "./table-order";
import { cardMarkup, cardLabel } from "./cards";
import { activityMarkup, describeActivity } from "./activity";
import {
  t,
  getLocale,
  getLanguagePreference,
  colorName,
  translateMessage,
} from "./i18n";
import type { Feedback } from "./motion";
import { canUsePlayControls } from "./selectors";
import { esc, tx, playerName, occupiedPlayers } from "./ui";

declare const __APP_VERSION__: string;
declare const __BUILD_COMMIT__: string;
// Direct esbuild fixtures do not use Vite's build-time metadata.
const appVersion =
  typeof __APP_VERSION__ === "string" ? `v${__APP_VERSION__}` : null;
const buildCommit =
  typeof __BUILD_COMMIT__ === "string" ? __BUILD_COMMIT__ : "local";

interface SoundState {
  readonly enabled: boolean;
  readonly ready: boolean;
}

export interface PageState {
  readonly view: View | null;
  readonly online: boolean;
  readonly busy: boolean;
  readonly recovering: boolean;
  readonly presenting: boolean;
  readonly roundOpening: boolean;
  readonly unoNeeded: boolean;
  readonly exporting: boolean;
  readonly selectedRound: string | undefined;
  readonly invitedRoom: string | null;
  readonly nickname: string;
  readonly sound: SoundState;
}

export function turnInfo(v: View, page: PageState) {
  const { busy, presenting, roundOpening } = page;
  if (page.recovering)
    return {
      mode: "paused",
      title: t("ui.turnReconnecting"),
      hint: t("ui.turnReconnectHint"),
      icon: "Ⅱ",
    };
  if (v.phase === "finished")
    return {
      mode: "finished",
      title: t("ui.roundFinished"),
      hint: t("ui.nextRoundHint"),
      icon: "✓",
    };
  if (!page.online || v.disconnected || v.pausedBy !== null)
    return {
      mode: "paused",
      title: t("ui.gamePaused"),
      hint: v.disconnected ? t("ui.disconnectedHint") : t("ui.pausedHint"),
      icon: "Ⅱ",
    };
  if (busy || presenting)
    return {
      mode: "resolving",
      title: roundOpening
        ? t("ui.openingPending")
        : busy
          ? t("ui.actionPending")
          : t("ui.resolvingMove"),
      hint: t("ui.resolvingHint"),
      icon: "⋯",
    };
  if (v.spectator)
    return {
      mode: "spectating",
      title: t("ui.watchingPlayer", { name: playerName(v.players[v.me]) }),
      hint: t("ui.spectatorReadOnly"),
      icon: "◉",
    };
  if (v.players[v.me]?.eliminated)
    return {
      mode: "spectating",
      title: t("ui.spectatingTitle"),
      hint: t("ui.spectatingHint", { name: playerName(v.players[v.turn]) }),
      icon: "◉",
    };
  if (v.turn !== v.me)
    return {
      mode: "opponent",
      title: t("ui.otherTurn", { name: playerName(v.players[v.turn]) }),
      hint: t("ui.otherTurnHint"),
      icon: "◷",
    };
  return {
    mode: "mine",
    title: t("ui.yourTurnTitle"),
    hint: v.roulette
      ? t("ui.rouletteHint")
      : v.penalty
        ? t(v.challenge ? "ui.penaltyChallengeHint" : "ui.penaltyHint", {
            penalty: v.penalty,
          })
        : v.playable.length
          ? t("ui.playableHint", { count: v.playable.length })
          : t("ui.noPlayableHint"),
    icon: "➜",
  };
}

function soundLabel(sound: SoundState) {
  return !sound.enabled
    ? t("ui.soundOff")
    : sound.ready
      ? t("ui.soundOn")
      : t("ui.soundEnable");
}
export function soundButtonContent(sound: SoundState) {
  return `<span class="sound-label">${esc(soundLabel(sound))}</span><span class="sound-symbol" aria-hidden="true" data-enabled="${sound.enabled}"></span>`;
}

function languageSelect() {
  const preference = getLanguagePreference();
  return `<label class="language-control"><span class="sr-only">${tx("ui.language")}</span><select id="language-select" class="language-select" aria-label="${tx("ui.language")}">${[
    ["auto", t("ui.languageAuto")],
    ["zh-CN", "中文"],
    ["en", "English"],
    ["ja", "日本語"],
  ]
    .map(
      ([value, label]) =>
        `<option value="${value}" ${preference === value ? "selected" : ""}>${esc(label)}</option>`,
    )
    .join("")}</select></label>`;
}
function header(page: PageState) {
  const { online, view: state, sound } = page;
  const version = appVersion ?? t("ui.development");
  return `<header><a href="/" class="brand" id="brand"><span class="brand-mark">U<span>!</span></span><span class="brand-title">UNO<small>NO MERCY</small></span><span class="app-version" id="app-version" title="${tx("ui.version", { version, commit: buildCommit })}" aria-label="${tx("ui.versionLabel", { version, commit: buildCommit })}"><span>${esc(version)}</span><span>${esc(buildCommit)}</span></span></a><div class="header-actions"><span class="connection"><i class="${online ? "" : "off"}"></i>${tx(online ? "ui.connected" : "ui.connecting")}</span>${languageSelect()}<button class="ghost compact sound-toggle" id="toggle-sound" aria-label="${tx("ui.soundToggle")}" aria-pressed="${sound.enabled}">${soundButtonContent(sound)}</button><button class="ghost compact" id="open-rules">${tx("ui.rules")}</button>${state ? `<button class="ghost compact" id="leave-room">${tx("ui.leave")}</button>` : ""}</div></header>`;
}
function home(page: PageState) {
  const { invitedRoom: room, busy, online, recovering } = page;
  return `<main class="landing"><section class="intro"><span class="eyebrow"><i></i> ${tx("ui.homeEyebrow")}</span><h1>${tx("ui.homeTitle")}<br><span>${tx("ui.homeTitleAccent")}</span></h1><p class="intro-copy">${tx("ui.homeLead")}<br>${tx("ui.homeLeadSecond")}</p><div class="hero-cards" aria-hidden="true">${cardMarkup({ id: "a", kind: "number", color: "green", value: 7 })}${cardMarkup({ id: "b", kind: "wild10", color: null })}${cardMarkup({ id: "c", kind: "draw4", color: "red" })}</div><div class="pills"><span>${tx("ui.playersBadge")}</span><span>${tx("ui.noLogin")}</span><span>${tx("ui.deckBadge", { total: DECK_SIZE })}</span></div></section><section class="entry-panel"><span class="eyebrow">${tx(room ? "ui.invitedEyebrow" : "ui.createEyebrow")}</span><h2>${tx(room ? "ui.joinTitle" : "ui.createTitle")}</h2><p class="muted" ${recovering ? 'id="reconnect-status" role="status"' : ""}>${tx(recovering ? "ui.recoveryDescription" : room ? "ui.joinDescription" : "ui.createDescription")}</p><form id="entry"><label for="name">${tx("ui.nickname")} <span>${tx("ui.optional")}</span></label><input id="name" name="name" maxlength="16" placeholder="${tx("ui.nicknamePlaceholder")}" value="${esc(page.nickname)}" autocomplete="nickname"><button class="primary wide" type="submit" ${!online || busy || recovering ? "disabled" : ""}>${tx(recovering ? "ui.restoringSeat" : busy ? "ui.entering" : room ? "ui.joinRoom" : "ui.createRoom")}</button></form><p class="small-note">${tx("ui.privacyNotice")}</p><div class="entry-divider"></div><div class="entry-detail"><span>01</span><div><b>${tx("ui.capacityTitle")}</b><p>${tx("ui.capacityDescription")}</p></div></div><div class="entry-detail"><span>02</span><div><b>${tx("ui.startTitle")}</b><p>${tx("ui.startDescription")}</p></div></div>${room ? `<button class="text-button" id="new-room">${tx("ui.createOwnRoom")}</button>` : `<p class="small-note">${tx("ui.homeFootnote")}</p>`}</section></main><section class="quick-rules">${["stack", "swap", "mercy"].map((kind) => `<div><span>${tx(`ui.${kind}Eyebrow`)}</span><h3>${tx(`ui.${kind}Title`)}</h3><p>${tx(`ui.${kind}Description`)}</p></div>`).join("")}</section>`;
}

function isHost(v: View) {
  return v.isHost ?? (!v.spectator && v.me === (v.host ?? 0));
}
function roomHostName(v: View) {
  return v.hostSpectatorId
    ? (v.spectators?.find((s) => s.id === v.hostSpectatorId)?.name ??
        t("ui.host"))
    : playerName(v.players[v.host ?? 0]);
}
function spectatorList(v: View) {
  const spectators = v.spectators ?? [];
  return spectators.length
    ? `<ul class="spectator-list">${spectators.map((s) => `<li><span>${esc(s.name)}${s.id === v.spectatorId ? ` <small>${tx("ui.you")}</small>` : ""}</span>${s.id === v.hostSpectatorId ? `<small>${tx("ui.host")}</small>` : ""}</li>`).join("")}</ul>`
    : `<p class="muted">${tx("ui.noSpectators")}</p>`;
}
function roomMembers(v: View, page: PageState, compact = false) {
  const disabled =
    page.busy || !page.online || page.recovering || page.presenting;
  const targets = [
    ...occupiedPlayers(v)
      .filter((p) => p.connected && (v.spectator || p.seat !== v.me))
      .map((p) => ({ value: `player:${p.seat}`, name: playerName(p) })),
    ...(v.spectators ?? [])
      .filter((s) => s.connected && s.id !== v.spectatorId)
      .map((s) => ({ value: `spectator:${s.id}`, name: s.name })),
  ];
  const management =
    isHost(v) && targets.length
      ? `<div class="room-management"><label for="host-target">${tx("ui.hostTarget")}</label><select id="host-target" ${disabled ? "disabled" : ""}>${targets.map((target) => `<option value="${esc(target.value)}">${esc(target.name)}</option>`).join("")}</select><button class="ghost compact" id="transfer-host" ${disabled ? "disabled" : ""}>${tx("ui.transferHost")}</button></div>`
      : "";
  const content = `<div class="room-members-heading"><h3>${tx("ui.spectators")}</h3><span class="spectator-count">${tx("ui.spectatorCount", { count: v.spectators?.length ?? 0 })}</span></div>${spectatorList(v)}${management}`;
  return compact
    ? `<details class="room-members"><summary>${tx("ui.roomMembers")} · ${v.spectators?.length ?? 0}</summary><div class="room-members-panel">${content}</div></details>`
    : `<section class="room-members" aria-label="${tx("ui.spectators")}">${content}</section>`;
}
function watchControls(v: View, page: PageState) {
  if (!v.spectator) return "";
  return `<label class="spectator-controls"><span class="sr-only">${tx("ui.watchPlayer")}</span><select id="watch-player" aria-label="${tx("ui.watchPlayer")}" ${page.busy || !page.online || page.recovering ? "disabled" : ""}>${occupiedPlayers(
    v,
  )
    .map(
      (p) =>
        `<option value="${p.seat}" ${p.seat === v.me ? "selected" : ""}>${tx("ui.watchingPlayer", { name: playerName(p) })}</option>`,
    )
    .join("")}</select></label>`;
}
function readyControls(v: View, page: PageState, finished = false) {
  const { busy, presenting } = page;
  const players = occupiedPlayers(v),
    me = v.players[v.me];
  const ready = me?.ready ?? me?.rematch ?? false;
  const readyCount = players.filter((p) => p.ready ?? p.rematch).length;
  const canStart =
    v.canStart ??
    (players.length >= 2 &&
      players.every((p) => p.connected && (p.ready ?? p.rematch)));
  const unavailable = busy || !page.online || presenting || page.recovering;
  const full = players.length >= (v.capacity ?? MAX_PLAYERS);
  const status =
    players.length < 2
      ? t("ui.needTwo")
      : !players.every((p) => p.connected)
        ? t("ui.waitReconnect")
        : readyCount < players.length
          ? t("ui.waitReady")
          : isHost(v)
            ? t("ui.everyoneReady")
            : t("ui.waitHost", { name: roomHostName(v) });
  return `<div class="lobby-actions"><div class="button-row">${!v.spectator ? `<button class="${ready ? "ghost" : "primary"}" id="${finished ? "rematch" : "ready"}" aria-pressed="${ready}" ${unavailable ? "disabled" : ""}>${tx(ready ? "ui.readyCancel" : finished ? "ui.readyNext" : "ui.ready")}</button>` : ""}${isHost(v) ? `<button class="primary" id="start-game" ${!canStart || unavailable ? "disabled" : ""}>${tx(finished ? "ui.startNext" : "ui.startGame")}</button>` : ""}<button class="ghost" id="switch-seat" ${unavailable || (v.spectator && full) ? "disabled" : ""}>${tx(v.spectator ? (full ? "ui.seatsFull" : "ui.takeSeat") : "ui.switchToSpectator")}</button></div><p class="lobby-status" role="status">${tx("ui.readyCount", { ready: readyCount, count: players.length, status })}</p>${v.spectator ? `<p class="small-note">${tx("ui.spectatorLobbyHint")}</p>` : ""}</div>`;
}
function waiting(v: View, page: PageState) {
  const players = occupiedPlayers(v),
    capacity = v.capacity ?? MAX_PLAYERS;
  return `<main class="waiting"><span class="eyebrow">${tx("ui.roomCode", { room: v.room })}</span><h1>${tx("ui.lobbyTitle")}<br><span>${tx("ui.lobbyTitleAccent")}</span></h1><p class="muted">${tx("ui.lobbyDescription", { count: players.length, capacity })}</p>${v.disconnected ? '<p id="countdown" class="muted"></p>' : ""}<div class="waiting-seats" aria-label="${tx("ui.roomSeats")}">${Array.from(
    { length: capacity },
    (_, seat) => {
      const p = v.players[seat],
        occupied = p && (p.occupied ?? p.name !== "等待玩家");
      if (!occupied)
        return `<div class="waiting-seat empty-seat"><span class="avatar empty">＋</span><b>${tx("ui.emptySeat")}</b><span class="muted">${tx("ui.inviteSeat")}</span></div>`;
      const ready = p.ready ?? p.rematch,
        name = playerName(p);
      return `<div class="waiting-seat lobby-player ${ready ? "is-ready" : ""}" data-player="${seat}"><span class="avatar">${esc(name[0] ?? "?")}</span><b title="${esc(name)}">${esc(name)}${!v.spectator && seat === v.me ? ` <small>${tx("ui.you")}</small>` : ""}</b><span class="seat-role">${seat === (v.host ?? 0) ? `${tx("ui.host")} · ` : ""}${tx(p.connected ? "ui.online" : "ui.offline")}</span><span class="ready-tag">${tx(ready ? "ui.readyDone" : "ui.notReady")}</span></div>`;
    },
  ).join(
    "",
  )}</div>${readyControls(v, page)}${roomMembers(v, page)}<div class="invite"><input aria-label="${tx("ui.inviteLink")}" readonly value="${esc(location.href)}"><button class="primary" id="copy-link">${tx("ui.copyInvite")}</button></div><p class="small-note">${tx("ui.roomFootnote")}</p></main>`;
}
function debugControls(v: View, page: PageState) {
  const { online, exporting, selectedRound: selected } = page;
  const rounds = v.debugRounds ?? [];
  if (!rounds.length) return "";
  return `<section class="debug-export" aria-label="${tx("ui.debugTitle")}"><div class="debug-export-controls"><label for="debug-round">${tx("ui.debugRounds")}</label><select id="debug-round">${rounds.map((r) => `<option value="${esc(r.roundId)}" ${r.roundId === selected ? "selected" : ""}>${tx("ui.debugRoundOption", { round: r.round, status: t(r.finishedAt ? "ui.debugFinished" : "ui.debugPlaying"), incomplete: r.complete ? "" : t("ui.debugIncomplete") })}</option>`).join("")}</select><button class="ghost" id="export-debug" type="button" aria-describedby="debug-export-note" ${!online || exporting ? "disabled" : ""}>${tx(exporting ? "ui.debugExporting" : "ui.debugExport")}</button></div><p id="debug-export-note">${tx("ui.debugExportNote")}</p></section>`;
}

function opponentSeats(v: View) {
  const ended = v.phase === "finished";
  const others = v.players
    .map((p, seat) => ({ ...p, seat }))
    .filter((p) => p.seat !== v.me && hasTableSeat(p));
  return `<div class="opponents" data-count="${others.length}" aria-label="${tx("ui.otherPlayers")}">${others
    .map((p) => {
      const current = !ended && !p.eliminated && v.turn === p.seat;
      const status = t(
          p.eliminated
            ? "ui.eliminated"
            : current
              ? "ui.playingNow"
              : "ui.waitTurn",
        ),
        name = playerName(p);
      return `<div class="opponent ${current ? "is-current" : ""} ${p.eliminated ? "is-eliminated" : ""}" data-player="${p.seat}" aria-label="${tx("ui.seatLabel", { name, count: p.count, status })}"><span class="avatar">${esc(name[0] ?? "?")}</span><div class="opponent-info"><b title="${esc(name)}">${esc(name)}${p.seat === v.host ? `<small class="host-mark"> ${tx("ui.host")}</small>` : ""}</b><span class="opponent-summary" title="${tx("ui.seatCount", { status: t(p.connected ? "ui.online" : "ui.offline"), count: p.count })}${p.eliminated ? ` · ${tx("ui.eliminated")}` : ""}"><span class="opponent-count">${tx("ui.cardCountShort", { count: p.count })}</span><span class="opponent-connection"> · ${tx(p.connected ? "ui.online" : "ui.offline")}${p.eliminated ? ` · ${tx("ui.eliminated")}` : ""}</span></span></div><div class="back-cards" aria-hidden="true">${Array.from({ length: p.eliminated ? 0 : Math.min(p.count, 7) }, () => "<i>U!</i>").join("")}</div><span class="turn-pill ${current ? "current" : ""}">${ended ? tx((p.ready ?? p.rematch) ? "ui.readyDoneShort" : "ui.notReady") : esc(status)}</span></div>`;
    })
    .join("")}</div>`;
}

function board(v: View, ring: boolean) {
  const count = `<span class="draw-pile-count" aria-label="${tx("ui.drawPileRemaining", { count: v.drawPileCount })}" title="${tx("ui.drawPileRemaining", { count: v.drawPileCount })}">${tx("ui.drawPileRemainingShort", { count: v.drawPileCount })}</span>`;
  const piles = `<div class="draw-stack"><div class="draw-pile" aria-hidden="true"><span>UNO</span><small>NO MERCY</small></div>${ring ? "" : count}</div><div class="discard">${v.top ? cardMarkup(v.top) : ""}</div>`;
  const color = `<b class="color-indicator ${v.color}">${v.color ? esc(colorName(v.color)) : ""}</b>`;
  if (ring) return ringTable(v, piles, count, color);
  return `${opponentSeats(v)}<div class="table-center">${piles}<div class="table-info"><span class="eyebrow">${tx("ui.currentColor")}</span>${color}<span class="play-direction" aria-label="${tx("ui.direction")}">${tx(v.direction === -1 ? "ui.counterclockwise" : "ui.clockwise")}</span><span>${v.penalty ? tx("ui.penaltyTotal", { penalty: v.penalty }) : tx("ui.matchHint")}</span></div></div>`;
}

function table(
  v: View,
  page: PageState,
  feedback: Feedback | null,
  unoPressCount: number,
) {
  const { online, busy, presenting, roundOpening, unoNeeded } = page;
  const turn = turnInfo(v, page);
  const me = v.players[v.me],
    myTurn = !v.spectator && v.turn === v.me && !me?.eliminated,
    paused = v.pausedBy !== null || v.disconnected || !online,
    ended = v.phase === "finished",
    canAct = canUsePlayControls(v, page),
    showChallenge = myTurn && v.challenge && !ended;
  const players = occupiedPlayers(v),
    playerCount = v.players.filter(hasTableSeat).length;
  const ring = !ended && playerCount >= 3;
  const waitingForPlayer =
    ring && online && v.disconnected && v.pausedBy === null;
  const latestActivity = v.activity?.at(-1),
    latestDescription = latestActivity
      ? describeActivity(latestActivity, v)
      : null,
    latestCard = latestActivity?.event?.card;
  const latestCardName = latestCard ? cardLabel(latestCard) : "";
  const activitySummary = latestDescription
    ? `${latestDescription.title}${latestCardName ? ` ${latestCardName}` : ""} · ${latestDescription.detail}`
    : translateMessage(
        v.logMessages?.at(-1),
        getLocale() === "zh-CN" ? (v.log.at(-1) ?? "") : "",
      );
  const winnerName = v.winner === null ? "" : playerName(v.players[v.winner]);
  const handHint = !canAct
    ? ""
    : myTurn
      ? v.roulette
        ? t("ui.handRouletteHint")
        : v.penalty
          ? t("ui.handPenaltyHint", { penalty: v.lastPenalty })
          : t("ui.handPlayableHint")
      : t("ui.handWaitingHint");
  const tableStatus = ended
    ? t("ui.finishedShort")
    : paused
      ? t("ui.tablePaused")
      : presenting
        ? t("ui.showingAction")
        : v.spectator || me?.eliminated
          ? t("ui.spectatingNotice")
          : myTurn
            ? t("ui.yourTurnNotice")
            : t("ui.waitPlayer", { name: playerName(v.players[v.turn]) });
  return `<main class="game ${playerCount > 2 ? "multiplayer" : ""} ${v.spectator ? "is-spectator" : ""}" data-player-count="${playerCount}" data-opening="${roundOpening}" data-turn="${turn.mode}">
  <div class="game-heading"><div><span class="eyebrow">${tx("ui.tableEyebrow")}</span><h2>${tx("ui.tableTitle")}</h2></div>${roomMembers(v, page, true)}<button class="ghost" id="pause">${tx(ended || v.spectator || me?.eliminated ? "ui.viewRules" : "ui.pauseRules")}</button></div>
  <section class="turn-banner" role="status" aria-live="polite"><span class="turn-icon">${turn.icon}</span><div><b>${esc(turn.title)}</b><p>${esc(turn.hint)}</p></div></section>
  <section class="table${ring ? " ring-table" : ""}">
    ${board(v, ring)}
    ${waitingForPlayer ? `<section class="pause-banner ring-countdown"><b id="countdown"></b></section>` : `<div class="action-receipt" data-tone="${feedback?.tone ?? "normal"}"><span>${tx("ui.justHappened")}</span><b>${esc(feedback?.title ?? t("ui.dealt"))}</b><p>${esc(feedback?.detail ?? t("ui.dealtHint"))}</p></div>`}
    <div class="table-status ${myTurn && !paused && !ended ? "your-turn" : ""}" aria-live="polite">${esc(tableStatus)}</div></section>
  <div class="round-notice">${paused && !ended && !waitingForPlayer ? `<section class="pause-banner"><div><b>${tx(!online ? "ui.networkReconnecting" : v.disconnected ? "ui.someoneDisconnected" : "ui.rulesTime")}</b><p>${v.disconnected ? `<span id="countdown"></span> · ${tx("ui.reconnectTab")}` : !v.spectator && v.pausedBy === v.me ? tx("ui.youPaused") : tx("ui.playerViewingRules", { name: playerName(v.players[v.pausedBy ?? -1]) })}</p></div>${!v.spectator && v.pausedBy === v.me && !me?.eliminated ? `<button class="primary" id="resume" ${!online || busy ? "disabled" : ""}>${tx("ui.resume")}</button>` : ""}</section>` : ""}
  ${ended ? `<section class="result"><div><span class="eyebrow">${tx("ui.resultEyebrow")}</span><h2>${!v.spectator && v.winner === v.me ? tx("ui.youWon") : v.winner === null ? tx("ui.finishedShort") : tx("ui.playerWon", { name: winnerName })}</h2><p>${esc(translateMessage(v.reasonMessage, getLocale() === "zh-CN" ? v.reason : t("ui.reasonFallback")))}</p></div><div class="result-next">${v.closed ? `<button class="primary" id="back-home">${tx("ui.backHome")}</button>` : `${readyControls(v, page, true)}<ul class="round-ready-list" aria-label="${tx("ui.nextReadyStatus")}">${players.map((p) => `<li><span>${esc(playerName(p))}${p.seat === (v.host ?? 0) ? ` · ${tx("ui.host")}` : ""}</span><span>${tx(!p.connected ? "ui.offline" : (p.ready ?? p.rematch) ? "ui.readyDone" : "ui.notReady")}</span></li>`).join("")}</ul>`}<div class="spectator-summary"><h3>${tx("ui.spectators")}</h3>${spectatorList(v)}</div></div></section>` : ""}</div>
  <section class="hand-section"><div class="hand-heading" data-player="${v.me}"><div><h3>${v.spectator ? tx("ui.watchingHand", { name: playerName(me) }) : tx(me?.eliminated ? "ui.spectating" : "ui.yourHand")} <span>${me?.count ?? 0}</span><strong class="hand-turn-tag"></strong></h3><p>${esc(handHint)}</p></div><div class="hand-actions">${watchControls(v, page)}${canAct && v.canCatch ? `<button class="danger" id="catch">${tx("ui.catchUno")}</button>` : ""}</div><nav class="hand-navigation" hidden aria-label="${tx("ui.handPagination")}"><button class="ghost compact" id="hand-prev" aria-label="${tx("ui.handPrevious")}">‹</button><span class="hand-page-label" role="status" aria-live="polite"></span><button class="ghost compact" id="hand-next" aria-label="${tx("ui.handNext")}">›</button><button class="ghost compact" id="hand-playable" hidden>${tx("ui.handJump")}</button></nav></div><div class="hand" role="group" aria-label="${v.spectator ? tx("ui.watchingHand", { name: playerName(me) }) : tx("ui.yourHand")}"></div>
  ${v.spectator ? `<p class="spectator-read-only">${tx("ui.spectatorReadOnly")}</p>` : `<div class="play-controls"><div class="uno-control"><button class="uno-button" id="uno" type="button" data-needed="${unoNeeded}" data-press-count="${unoPressCount}" aria-label="${tx("ui.unoPressLabel")}" aria-describedby="uno-hint"><span class="uno-cap"><span class="uno-lettering">UNO!</span></span></button><span class="uno-hint" id="uno-hint">${tx(unoNeeded ? "ui.unoNeededHint" : "ui.unoShortHint")}</span></div><div class="button-row">${showChallenge ? `<button class="ghost penalty-action" id="challenge" ${!canAct ? "disabled" : ""}><strong class="penalty-label">${tx("ui.challenge")}</strong><span class="penalty-outcome">${tx("ui.challengeSuccess", { count: v.penalty })}</span><span class="penalty-outcome">${tx("ui.challengeFailure", { count: v.penalty + 2 })}</span></button>` : ""}${myTurn && v.roulette ? `<button class="primary" id="roulette" ${!canAct ? "disabled" : ""}>${tx("ui.chooseRoulette")}</button>` : `<button class="primary${v.penalty ? " penalty-action" : ""}" id="draw" ${!canAct || !myTurn || (!v.penalty && v.playable.length > 0) ? "disabled" : ""}>${v.penalty ? `<strong class="penalty-label">${tx("ui.acceptPenalty")}</strong><span class="penalty-outcome">${tx("ui.youDraw", { count: v.penalty })}</span>` : tx("ui.drawUntilPlayable")}</button>`}</div></div>`}</section>
  <details class="activity"><summary>${tx("ui.activity")} <span>${esc(activitySummary)}</span></summary>${activityMarkup(v)}${debugControls(v, page)}</details></main>`;
}

export function pageMarkup(
  page: PageState,
  feedback: Feedback | null,
  unoPressCount: number,
) {
  const { view: state } = page;
  return (
    header(page) +
    (state
      ? state.phase === "waiting"
        ? waiting(state, page)
        : table(state, page, feedback, unoPressCount)
      : home(page)) +
    `<footer><span>UNO / NO MERCY</span><span>${tx("ui.footerTitle")}<small>${tx("ui.footerNote")}</small></span><span>${tx("ui.footerFriends")}</span></footer>`
  );
}
