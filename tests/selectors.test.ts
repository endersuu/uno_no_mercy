import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actionRevision,
  canDeclareUno,
  canUsePlayControls,
} from "../src/client/selectors.js";
import type { View } from "../src/shared/types.js";

const displayed = { revision: 10 };
const latest = { revision: 11 };
const unlocked = { busy: false, presenting: false, recovering: false };

test("pause, resume and perspective changes can interrupt a flight using the latest revision", () => {
  const flying = { ...unlocked, presenting: true };
  for (const kind of ["play", "draw", "catch", "ready", "start"] as const) {
    assert.equal(actionRevision(kind, displayed, latest, unlocked), 10);
    assert.equal(actionRevision(kind, displayed, latest, flying), null);
  }
  for (const kind of ["pause", "resume", "watch"] as const) {
    assert.equal(actionRevision(kind, displayed, latest, flying), 11);
    assert.equal(actionRevision(kind, displayed, null, flying), 10);
  }
});

test("an outstanding ACK or seat recovery blocks even pause and resume", () => {
  for (const lock of [{ busy: true }, { recovering: true }]) {
    for (const kind of ["play", "pause", "resume"] as const) {
      assert.equal(
        actionRevision(kind, displayed, latest, { ...unlocked, ...lock }),
        null,
      );
    }
  }
});

const player = {
  name: "Alice",
  count: 1,
  connected: true,
  deadline: null,
  rematch: false,
};
const single = {
  phase: "playing",
  me: 0,
  players: [player],
  pausedBy: null,
  disconnected: false,
  unoNeeded: true,
  hand: [{ id: "last", kind: "number", color: "red", value: 4 }],
} satisfies Partial<View>;
const connected = { online: true, connected: true, recovering: false };

test("the latest single card can allow UNO while ordinary controls are locked", () => {
  const flags = { ...connected, busy: true, presenting: true };
  assert.equal(canUsePlayControls(single, flags), false);
  assert.equal(canDeclareUno(single, flags), true);
  assert.equal(canUsePlayControls(single, { ...connected, ...unlocked }), true);
  assert.equal(
    canDeclareUno({ ...single, unoNeeded: false }, connected),
    false,
  );
  assert.equal(canDeclareUno({ ...single, hand: [] }, connected), false);
  assert.equal(canDeclareUno(null, connected), false);
});

test("an unavailable seat or connection prevents a manual UNO declaration", () => {
  for (const view of [
    { ...single, phase: "finished" as const },
    { ...single, pausedBy: 0 },
    { ...single, disconnected: true },
    { ...single, spectator: true },
    { ...single, me: -1, players: [] },
    { ...single, players: [{ ...player, eliminated: true }] },
  ]) {
    assert.equal(canDeclareUno(view, connected), false);
    assert.equal(
      canUsePlayControls(view, { ...connected, ...unlocked }),
      false,
    );
  }
  for (const flag of [
    { online: false },
    { connected: false },
    { recovering: true },
  ])
    assert.equal(canDeclareUno(single, { ...connected, ...flag }), false);
});
