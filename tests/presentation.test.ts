import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { createPresentation } from "../src/client/presentation.js";
import type { Card, View } from "../src/shared/types.js";

function view(revision: number, changes: Partial<View> = {}): View {
  const hand = Array.from({ length: 7 + revision }, (_, i): Card => ({
    id: String(i),
    kind: "number",
    color: "red",
    value: i % 10,
  }));
  return {
    room: "a",
    roundId: "round",
    phase: "playing",
    revision,
    me: 0,
    turn: 0,
    players: ["A", "B"].map((name, seat) => ({
      name,
      connected: true,
      count: seat ? 7 : hand.length,
      deadline: null,
      rematch: false,
    })),
    hand,
    top: null,
    drawPileCount: 80,
    color: "blue",
    playable: [],
    penalty: 0,
    lastPenalty: 0,
    challenge: false,
    roulette: false,
    winner: null,
    reason: "",
    pausedBy: null,
    disconnected: false,
    closed: false,
    canCatch: false,
    unoNeeded: false,
    log: [],
    event: revision
      ? {
          id: revision,
          actor: 0,
          action: "draw",
          drawn: [1, 0],
          swapped: false,
          discarded: 0,
          declaredUno: false,
        }
      : null,
    ...changes,
  };
}

function setup() {
  const runs: {
    revision: number;
    signal: AbortSignal;
    cue?: () => void;
    resolve(): void;
    reject(error: Error): void;
  }[] = [];
  // Deliberately allow both hooks and completions to arrive after abort.
  const hold = (v: View, signal: AbortSignal, cue?: () => void) =>
    new Promise<void>((resolve, reject) =>
      runs.push({ revision: v.revision, signal, cue, resolve, reject }),
    );
  const log: string[] = [];
  let latest: View | null = null;
  const env = { hidden: false };
  const p = createPresentation({
    latest: () => latest,
    hidden: () => env.hidden,
    onAlign: (v) => log.push(`align ${v?.revision}`),
    setRoom() {},
    ui: {
      render: () => log.push("render"),
      renderHand: () => log.push("hand"),
      syncControls() {},
      closeChoices() {},
      setFeedback() {},
      announce() {},
    },
    motion: {
      opening: (next, signal, hooks) => hold(next, signal, hooks?.reveal),
      transition: (_, next, signal, hooks) => hold(next, signal, hooks?.effect),
      cancelMotion: () => log.push("cancel motion"),
      settle: (_, next) => log.push(`settle ${next.revision}`),
    },
    audio: {
      play: (cue) => log.push(cue),
      opening: () => log.push("flip"),
      event: (v) => log.push(`event ${v.revision}`),
      effect: (v) => log.push(`effect ${v.revision}`),
      settled: (_, next) => log.push(`settled sound ${next.revision}`),
      cancelPending: () => log.push("cancel sound"),
    },
  });
  function push(v: View, restoringSeat = false) {
    const resync = latest === null;
    latest = v;
    p.receive(v, { restoringSeat, resync });
  }
  return { p, env, push, log, runs };
}

test("four waiting views drain in order and settle only the last draw", async () => {
  const { p, push, log, runs } = setup();
  push(view(0), true);
  assert.equal(runs.length, 0, "a restored seat skips the opening");
  for (let i = 1; i <= 5; i++) push(view(i));
  for (let i = 1; i <= 5; i++) {
    assert.equal(runs.length, i);
    assert.equal(runs[i - 1].revision, i);
    assert.equal(p.displayed?.revision, i - 1);
    runs[i - 1].resolve();
    await flush();
    assert.deepEqual([...p.freshCards], [String(6 + i)]);
  }
  assert.equal(p.displayed?.revision, 5);
  assert.equal(p.presenting, false);
  assert.deepEqual(
    log.filter((s) => s.startsWith("settle")),
    ["settle 5", "settled sound 5"],
  );
});

test("a failed flight aligns to the newest waiting view without settling the old event", async () => {
  const { p, push, runs, log } = setup();
  push(view(0), true);
  push(view(1));
  push(view(2));
  runs[0].reject(new Error("interrupted motion"));
  await flush();
  assert.equal(p.displayed?.revision, 2);
  assert.equal(p.presenting, false);
  assert.equal(runs[0].signal.aborted, true);
  assert.equal(runs.length, 1);
  assert.ok(log.includes("align 2"));
  assert.equal(
    log.some((s) => s.startsWith("settle")),
    false,
  );
});

for (const result of ["resolve", "reject"] as const)
  test(`a fifth waiting view skips ahead and ignores a late ${result} during the next flight`, async () => {
    const { p, push, runs, log } = setup();
    push(view(0), true);
    for (let i = 1; i <= 5; i++) push(view(i));
    const old = runs[0];
    assert.equal(old.signal.aborted, false);
    push(view(6));
    assert.equal(old.signal.aborted, true);
    assert.equal(p.displayed?.revision, 6);
    assert.equal(p.presenting, false);
    push(view(7));
    const current = runs[1];
    assert.equal(current.revision, 7);
    const before = [...log];
    old.cue?.();
    if (result === "resolve") old.resolve();
    else old.reject(new Error("cancelled"));
    await flush();
    assert.deepEqual(log, before);
    assert.equal(p.displayed?.revision, 6);
    assert.equal(p.presenting, true);
    assert.equal(current.signal.aborted, false);
    current.cue?.();
    current.resolve();
    await flush();
    assert.ok(log.includes("effect 7"));
    assert.equal(p.displayed?.revision, 7);
  });

for (const reason of ["resize", "pause", "disconnect", "hidden"] as const)
  test(`${reason} interrupts the opening, preserving sound only on resize`, async () => {
    const { p, push, env, runs, log } = setup();
    push(view(0));
    assert.equal(p.roundOpening, true);
    env.hidden = reason === "hidden";
    push(
      view(1, {
        pausedBy: reason === "pause" ? 1 : null,
        disconnected: reason === "disconnect",
      }),
    );
    if (reason === "resize") p.resize();
    assert.equal(p.displayed?.revision, 1);
    assert.equal(p.roundOpening, false);
    assert.equal(runs[0].signal.aborted, true);
    assert.ok(log.includes("cancel motion"));
    assert.equal(log.includes("cancel sound"), reason !== "resize");
    const before = [...log];
    runs[0].cue?.();
    runs[0].resolve();
    await flush();
    assert.deepEqual(log, before);
    p.resize();
    assert.equal(log.at(-1), "hand");
  });

for (const change of ["perspective", "role"] as const)
  test(`a spectator ${change} change immediately aborts old motions even at the same revision`, async () => {
    const { p, push, runs, log } = setup();
    const initial = { spectator: true, spectating: 0 };
    push(view(0, initial), true);
    push(view(1, initial));
    push(view(2, initial));
    assert.equal(p.presenting, true);
    const switched = view(2, {
      spectator: change === "perspective",
      me: change === "perspective" ? 1 : 0,
      spectating: change === "perspective" ? 1 : null,
      hand: [
        { id: "new-perspective", kind: "number", color: "blue", value: 4 },
      ],
    });
    push(switched);
    assert.equal(runs[0].signal.aborted, true);
    assert.equal(p.displayed, switched);
    assert.equal(p.presenting, false);
    assert.deepEqual([...p.freshCards], []);
    assert.ok(log.includes("cancel sound"));
    const before = [...log];
    runs[0].cue?.();
    runs[0].resolve();
    await flush();
    assert.deepEqual(
      log,
      before,
      "the abandoned perspective cannot replay sounds or render",
    );
    assert.equal(runs.length, 1, "old queued views are discarded");
    assert.equal(p.displayed, switched);
  });
