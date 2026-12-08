import type { View } from "../shared/types";
import { getLocale, t, translateMessage } from "./i18n";
import { cardLabel, cardMarkup } from "./cards";
import {
  affectedTarget,
  describeActivity,
  joinPlayerNames,
  joinSentences,
  playerName,
  skippedPlayers,
  swapTransfers,
} from "./activity";
export interface Feedback {
  title: string;
  detail: string;
  tone: "normal" | "attack" | "success";
}
export function describeEvent(v: View): Feedback {
  const e = v.event;
  const result = () =>
    t("activity.winnerReason", {
      winner: playerName(v, v.winner!),
      reason: translateMessage(
        v.reasonMessage,
        getLocale() === "zh-CN" ? v.reason : "",
      ),
    });
  if (!e && v.phase === "finished" && v.winner !== null)
    return {
      title: t("motion.finishedTitle"),
      detail: result(),
      tone: v.winner === v.me ? "success" : "normal",
    };
  if (!e)
    return {
      title: t("motion.dealtTitle"),
      detail: t("motion.dealtDetail", { target: playerName(v, v.turn) }),
      tone: "normal",
    };
  const actor = playerName(v, e.actor);
  const captured = v.activity?.find((entry) => entry.id === e.id) ?? {
    id: e.id,
    event: e,
    color: v.color ?? "red",
    turn: v.turn,
    penalty: v.penalty,
    roulette: v.roulette,
    winner: v.winner,
    reason: v.reason,
    reasonMessage: v.reasonMessage,
  };
  const description = describeActivity(captured, v);
  let title = description.title;
  let detail = description.detail;
  let tone: Feedback["tone"] =
    v.penalty || e.drawn.some((count) => count > 0) ? "attack" : "normal";
  if (e.card) {
    title = t("motion.playedTitle", { actor, card: cardLabel(e.card) });
  } else if (e.action === "challenge") {
    title = t(
      e.challengeWon ? "motion.challengeWonTitle" : "motion.challengeLostTitle",
      { actor },
    );
    const penalized = e.challengeWon ? affectedTarget(e, v) : e.actor;
    const player =
      penalized === undefined
        ? t("activity.offender")
        : playerName(v, penalized);
    const count = penalized === undefined ? 0 : (e.drawn[penalized] ?? 0);
    const parts = [
      t(
        e.challengeWon
          ? "motion.challengeWonDetail"
          : "motion.challengeLostDetail",
        { player, count },
      ),
    ];
    if (e.challengeWon)
      parts.push(
        t(
          v.phase === "finished"
            ? "motion.roundEnded"
            : "motion.challengerContinues",
        ),
      );
    if (e.eliminated?.length)
      parts.push(
        t("motion.eliminated", {
          players: joinPlayerNames(
            e.eliminated.map((seat) => playerName(v, seat)),
          ),
        }),
      );
    if (v.phase === "finished" && v.winner !== null)
      parts.push(t("motion.winner", { winner: playerName(v, v.winner) }));
    detail = joinSentences(parts);
    tone = e.challengeWon ? "success" : "attack";
  } else if (
    e.action === "uno" ||
    e.action === "catch" ||
    e.action === "roulette"
  ) {
    tone = "attack";
  }
  if (v.phase === "finished") {
    tone = v.winner === v.me ? "success" : "normal";
    // A leave/timeout may finish the round without creating a new card event.
    if (captured.winner !== v.winner && v.winner !== null) detail = result();
  }
  return { title, detail, tone };
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const runs = new Set<MotionRun>();
/** Every presentation owns its nodes, animations and timers, including cancellation. */
class MotionRun {
  aborted = false;
  nodes = new Set<HTMLElement>();
  animations = new Set<Animation>();
  hidden = new Set<HTMLElement>();
  pending = new Set<() => void>();
  constructor(private signal?: AbortSignal) {
    runs.add(this);
    signal?.addEventListener("abort", this.cancel, { once: true });
    if (signal?.aborted) this.cancel();
  }
  cancel = () => {
    this.aborted = true;
    this.finish();
  };
  finish() {
    for (const resolve of this.pending) resolve();
    this.pending.clear();
    for (const a of this.animations) a.cancel();
    this.animations.clear();
    for (const node of this.nodes) node.remove();
    this.nodes.clear();
    for (const node of this.hidden) node.classList.remove("departing");
    this.hidden.clear();
    this.signal?.removeEventListener("abort", this.cancel);
    runs.delete(this);
  }
  add(node: HTMLElement) {
    if (this.aborted) return node;
    this.nodes.add(node);
    document.body.append(node);
    return node;
  }
  hide(node: HTMLElement | undefined | null) {
    if (node && !reduced()) {
      this.hidden.add(node);
      node.classList.add("departing");
    }
  }
  wait(ms: number): Promise<void> {
    if (this.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout>;
      const done = () => {
        clearTimeout(timer);
        this.pending.delete(done);
        resolve();
      };
      this.pending.add(done);
      timer = setTimeout(done, ms);
    });
  }
  async animate(node: HTMLElement, frames: Keyframe[], ms: number, delay = 0) {
    if (this.aborted || reduced()) return;
    const a = node.animate(frames, {
      duration: ms,
      delay,
      easing: "cubic-bezier(.2,.7,.25,1)",
      fill: "forwards",
    });
    this.animations.add(a);
    try {
      await a.finished;
    } catch {
      /* cancellation is a normal state change */
    }
  }
}
export function cancelMotion() {
  for (const run of [...runs]) run.cancel();
}
function raw(selector: string) {
  return document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
}
/** Keep feedback visible even when the real discard pile is above a scrolled hand. */
function anchor(
  box: DOMRect | undefined,
  kind: "seat" | "table" = "seat",
): DOMRect {
  const width = Math.max(64, Math.min(box?.width ?? 80, 94)),
    height = width * 1.5;
  let x = (box ? box.x + box.width / 2 : innerWidth / 2) - width / 2;
  let y = (box ? box.y + box.height / 2 : innerHeight / 2) - height / 2;
  if (
    kind === "table" &&
    (!box || box.bottom < 40 || box.top > innerHeight - 40)
  )
    y = innerHeight * 0.35;
  x = Math.max(12, Math.min(innerWidth - width - 12, x));
  y = Math.max(12, Math.min(innerHeight - height - 16, y));
  return new DOMRect(x, y, width, height);
}
function seatElement(player: number, v: View): HTMLElement | null {
  if (player === v.me)
    return (
      document.querySelector<HTMLElement>(
        `.hand-heading[data-player="${player}"]`,
      ) ?? document.querySelector<HTMLElement>(".hand-heading")
    );
  return (
    document.querySelector<HTMLElement>(`.opponent[data-player="${player}"]`) ??
    // Older two-player test fixtures have one unlabelled opponent anchor.
    (v.players.length === 2
      ? document.querySelector<HTMLElement>(".opponent")
      : null)
  );
}
function seat(player: number, v: View) {
  const element = seatElement(player, v);
  return anchor(
    (
      element?.querySelector<HTMLElement>(".avatar") ?? element
    )?.getBoundingClientRect(),
  );
}
const backMarkup = "<b>UNO</b><small>NO MERCY</small>";
function faceNode(card: NonNullable<View["top"]>) {
  const holder = document.createElement("div");
  holder.innerHTML = cardMarkup(card);
  return holder.firstElementChild as HTMLElement;
}
async function fly(
  run: MotionRun,
  from: DOMRect,
  to: DOMRect,
  source?: HTMLElement,
  delay = 0,
  lane = 0,
) {
  if (run.aborted || reduced()) return;
  const node = source
    ? (source.cloneNode(true) as HTMLElement)
    : document.createElement("div");
  node.tabIndex = -1;
  node.removeAttribute("id");
  node.removeAttribute("data-card");
  node.removeAttribute("disabled");
  node.setAttribute("aria-hidden", "true");
  node.classList.remove("unplayable", "departing", "pending-card");
  node.querySelector(".new-card-tag")?.remove();
  if (!source) {
    node.className = "motion-back";
    node.innerHTML = backMarkup;
  }
  node.classList.add("flying-card");
  Object.assign(node.style, {
    left: `${from.x}px`,
    top: `${from.y}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    margin: "0",
  });
  run.add(node);
  const dx = to.x - from.x,
    dy = to.y - from.y;
  await run.animate(
    node,
    [
      { transform: "translate(0,0) rotate(-7deg)" },
      {
        offset: 0.55,
        transform: `translate(${dx * 0.55 + lane}px,${dy * 0.55 - 28}px) rotate(8deg) scale(1.08)`,
      },
      { transform: `translate(${dx}px,${dy}px) rotate(5deg)` },
    ],
    460,
    delay,
  );
}
function effect(
  run: MotionRun,
  kind: string,
  title: string,
  subtitle: string,
  icon: string,
) {
  if (run.aborted) return;
  const node = document.createElement("div");
  node.className = "game-effect";
  node.dataset.effect = kind;
  node.setAttribute("aria-hidden", "true");
  const mark = document.createElement("span");
  mark.className = "effect-mark";
  mark.textContent = icon;
  const text = document.createElement("div");
  const heading = document.createElement("strong");
  heading.textContent = title;
  const detail = document.createElement("small");
  detail.textContent = subtitle;
  text.append(heading, detail);
  node.append(mark, text);
  run.add(node);
  void run.animate(
    node,
    [
      { opacity: 0.5, transform: "translateX(-50%) scale(.92)" },
      { opacity: 1, transform: "translateX(-50%) scale(1)" },
    ],
    180,
  );
  return node;
}
export async function opening(
  next: View,
  signal: AbortSignal,
  hooks: { reveal?: () => void } = {},
) {
  const run = new MotionRun(signal);
  try {
    effect(
      run,
      "deal",
      t("motion.openingTitle"),
      t("motion.openingDetail"),
      "✦",
    );
    if (!next.top || run.aborted) return;
    if (reduced()) {
      hooks.reveal?.();
      await run.wait(650);
      return;
    }
    const from = anchor(raw(".draw-pile")),
      to = anchor(raw(".discard"), "table");
    const node = document.createElement("div");
    node.className = "opening-card flying-card";
    node.setAttribute("aria-hidden", "true");
    node.innerHTML = `<div class="flip-card-inner"><div class="flip-back motion-back">${backMarkup}</div><div class="flip-front">${cardMarkup(next.top)}</div></div>`;
    Object.assign(node.style, {
      left: `${from.x}px`,
      top: `${from.y}px`,
      width: `${to.width}px`,
      height: `${to.height}px`,
    });
    run.add(node);
    await run.animate(
      node,
      [
        { transform: "translate(0,0) rotate(-7deg)" },
        {
          transform: `translate(${to.x - from.x}px,${to.y - from.y}px) rotate(5deg)`,
        },
      ],
      360,
    );
    if (run.aborted) return;
    hooks.reveal?.();
    await run.animate(
      node.querySelector<HTMLElement>(".flip-card-inner")!,
      [{ transform: "rotateY(0deg)" }, { transform: "rotateY(180deg)" }],
      560,
    );
    await run.wait(220);
  } finally {
    run.finish();
  }
}
/** Only an accepted public event is animated; private opponent cards remain backs. */
export async function transition(
  previous: View,
  next: View,
  signal: AbortSignal,
  hooks: { effect?: () => void } = {},
) {
  const run = new MotionRun(signal),
    e = next.event;
  try {
    if (!e || run.aborted) return;
    const actor = playerName(next, e.actor);
    if (e.card) {
      const source =
        e.actor === next.me
          ? document.querySelector<HTMLElement>(
              `.hand [data-card="${e.card.id}"]`,
            )
          : null;
      const from = source
          ? anchor(source.getBoundingClientRect())
          : seat(e.actor, next),
        to = anchor(raw(".discard"), "table");
      const label = effect(
        run,
        "play",
        t("motion.playTitle", { actor }),
        cardLabel(e.card),
        "↗",
      );
      run.hide(source);
      const extras =
        e.card.kind === "discardAll" && e.actor === next.me
          ? previous.hand
              .filter((c) => c.color === e.card!.color && c.id !== e.card!.id)
              .slice(0, 4)
          : [];
      await Promise.all([
        fly(run, from, to, source ?? faceNode(e.card)),
        ...extras.map((card, i) => {
          const el = document.querySelector<HTMLElement>(
            `.hand [data-card="${card.id}"]`,
          );
          run.hide(el);
          return fly(
            run,
            anchor(el?.getBoundingClientRect()),
            to,
            el ?? undefined,
            (i + 1) * 35,
          );
        }),
      ]);
      if (reduced()) await run.wait(180);
      label?.remove();
    }
    if (run.aborted) return;
    const turnEffect =
      e.card &&
      ["skip", "reverse", "skipAll", "wild4"].includes(e.card.kind) &&
      next.phase !== "finished";
    if (e.swapped && next.phase !== "finished") {
      hooks.effect?.();
      const transfers = swapTransfers(e, next);
      const passing = e.card?.value === 0 && transfers.length > 2;
      effect(
        run,
        "swap",
        t(passing ? "motion.passHands" : "motion.swapHands"),
        describeEvent(next).detail,
        "⇄",
      );
      await Promise.all([
        ...transfers.map((transfer, index) =>
          fly(
            run,
            seat(transfer.from, next),
            seat(transfer.to, next),
            undefined,
            Math.min(index, 3) * 25,
            index % 2 ? 38 : -38,
          ),
        ),
        run.wait(650),
      ]);
    } else if (turnEffect) {
      hooks.effect?.();
      const reversed =
        e.card?.kind === "wild4" ||
        (e.card?.kind === "reverse" && next.turn !== e.actor);
      const skipped = reversed ? [] : skippedPlayers(e, next);
      effect(
        run,
        reversed ? "reverse" : "skip",
        reversed
          ? t("motion.reverse")
          : t("motion.skipped", {
              players:
                joinPlayerNames(
                  skipped.map((seat) => playerName(next, seat)),
                ) || t("activity.nextPlayer"),
            }),
        describeEvent(next).detail,
        reversed ? "⇄" : "⊘",
      );
      await Promise.all(
        skipped.map((player) => {
          const target = seatElement(player, next);
          return target
            ? run.animate(
                target,
                [
                  { filter: "brightness(1)" },
                  { filter: "brightness(.55)" },
                  { filter: "brightness(1)" },
                ],
                400,
              )
            : Promise.resolve();
        }),
      );
      await run.wait(reduced() ? 650 : 300);
    } else if (e.discarded > 1) {
      hooks.effect?.();
      effect(
        run,
        "discard",
        t("motion.discardTitle", { count: e.discarded }),
        t("motion.discardDetail"),
        "⇊",
      );
      await run.wait(400);
    } else if (e.action === "challenge") {
      effect(
        run,
        "challenge",
        t(e.challengeWon ? "motion.challengeWon" : "motion.challengeLost"),
        describeEvent(next).detail,
        e.challengeWon ? "✓" : "!",
      );
    }
    if (run.aborted) return;
    const draws: Promise<void>[] = [];
    for (let p = 0; p < next.players.length; p++)
      if (e.drawn[p] > 0) {
        // The challenge caption already explains its penalty. Keep that result
        // readable while cards move instead of covering it with a second badge.
        if (e.action !== "challenge")
          effect(
            run,
            "draw",
            t("motion.drawTitle", {
              player: playerName(next, p),
              count: e.drawn[p],
            }),
            t(
              next.players[p].eliminated
                ? "motion.drawEliminated"
                : "motion.drawDetail",
            ),
            "+",
          );
        for (let i = 0; i < Math.min(e.drawn[p], 5); i++)
          draws.push(
            fly(
              run,
              anchor(raw(".draw-pile")),
              seat(p, next),
              undefined,
              i * 70,
            ),
          );
      }
    if (draws.length || e.drawn.some((n) => n > 0))
      await Promise.all([...draws, run.wait(650)]);
    else if (!e.swapped && !turnEffect) await run.wait(e.card ? 180 : 550);
  } finally {
    run.finish();
  }
}
/** Add a short highlight; never set hand-card opacity to zero while waiting. */
export function settle(previous: View | null, next: View) {
  if (reduced()) return;
  const run = new MotionRun(),
    prior = new Set(previous?.hand.map((c) => c.id) ?? []),
    jobs: Promise<void>[] = [];
  document
    .querySelectorAll<HTMLElement>(".hand [data-card]")
    .forEach((node, i) => {
      if (!prior.has(node.dataset.card!))
        jobs.push(
          run.animate(
            node,
            [
              { transform: "translateY(9px) scale(.97)" },
              { transform: "translateY(0) scale(1)" },
            ],
            260,
            Math.min(i, 5) * 25,
          ),
        );
    });
  if (previous?.top?.id !== next.top?.id) {
    const top = document.querySelector<HTMLElement>(".discard > .card");
    if (top)
      jobs.push(
        run.animate(
          top,
          [{ transform: "scale(1.06)" }, { transform: "scale(1)" }],
          200,
        ),
      );
  }
  if (next.phase === "finished" && previous?.phase !== "finished") {
    const result = document.querySelector<HTMLElement>(".result");
    if (result)
      jobs.push(
        run.animate(
          result,
          [{ transform: "translateY(9px)" }, { transform: "translateY(0)" }],
          300,
        ),
      );
  }
  void Promise.all(jobs).finally(() => run.finish());
}
