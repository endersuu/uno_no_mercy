import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import {
  UNO_VOICE_SAMPLE_COUNT,
  UNO_VOICE_SAMPLE_RATE,
} from "../../src/client/assets/uno-shout-data";

const voiceDuration = UNO_VOICE_SAMPLE_COUNT / UNO_VOICE_SAMPLE_RATE;

let audioBundle = "";
test.beforeAll(async () => {
  const result = await build({
    entryPoints: ["src/client/audio.ts"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "AudioUnderTest",
    platform: "browser",
  });
  audioBundle = result.outputFiles[0].text;
});

test.beforeEach(async ({ page }) => {
  // Isolate the audio module from live rooms, Socket.IO and autoplay side effects.
  await page.route("**/audio-harness", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><html><body>Audio regression harness</body></html>",
    }),
  );
  await page.goto("/audio-harness");
  await page.addScriptTag({ content: audioBundle });
});

test("self play, opponent play, skip, swap and opening flip have distinct sound signatures", async ({
  page,
}) => {
  const differences = await page.evaluate(async () => {
    const cues = ["play", "opponent-play", "skip", "swap", "flip"];
    const recordings: Float32Array[] = [];
    for (const cue of cues) {
      const context = new OfflineAudioContext(1, 44100, 44100);
      const random = Math.random;
      let seed = 12345;
      // Identical paper noise for every cue prevents random noise alone from
      // making otherwise identical sounds pass the distinctness assertion.
      Math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      try {
        (window as any).AudioUnderTest.synthesize(
          context,
          context.destination,
          cue,
        );
      } finally {
        Math.random = random;
      }
      recordings.push((await context.startRendering()).getChannelData(0));
    }
    const result: { pair: string; difference: number }[] = [];
    for (let a = 0; a < recordings.length; a++) {
      for (let b = a + 1; b < recordings.length; b++) {
        let distance = 0;
        let energy = 0;
        for (let i = 0; i < recordings[a].length; i++) {
          const left = recordings[a][i];
          const right = recordings[b][i];
          distance += (left - right) ** 2;
          energy += left ** 2 + right ** 2;
        }
        result.push({
          pair: `${cues[a]} / ${cues[b]}`,
          difference: distance / energy,
        });
      }
    }
    return result;
  });
  for (const result of differences) {
    expect(Number.isFinite(result.difference), result.pair).toBe(true);
    expect(result.difference, result.pair).toBeGreaterThan(0.05);
  }
});

test("audio resume keeps a fresh cue, while mute, cancellation and expiration discard pending cues", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const param = () => ({
      value: 0,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
      cancelScheduledValues() {},
    });
    const contexts: FakeContext[] = [];
    class FakeContext {
      state = "suspended";
      currentTime = 0;
      sampleRate = 44100;
      destination = {};
      started = 0;
      stopped = 0;
      resumeCalls = 0;
      resolveResume: (() => void) | null = null;
      constructor() {
        contexts.push(this);
      }
      resume() {
        this.resumeCalls++;
        return new Promise<void>((resolve) => {
          this.resolveResume = () => {
            this.state = "running";
            resolve();
          };
        });
      }
      node() {
        return { connect() {}, disconnect() {} };
      }
      createGain() {
        return { ...this.node(), gain: param() };
      }
      createOscillator() {
        return { ...this.node(), frequency: param(), ...this.source() };
      }
      createBuffer(_channels: number, size: number) {
        return { getChannelData: () => new Float32Array(size) };
      }
      createBufferSource() {
        return { ...this.node(), ...this.source() };
      }
      createBiquadFilter() {
        return { ...this.node(), frequency: param(), Q: param() };
      }
      source() {
        return {
          start: () => this.started++,
          stop: () => this.stopped++,
        };
      }
    }
    (window as any).AudioContext = FakeContext;
    const newAudio = () => {
      localStorage.removeItem("uno-audio");
      return new (window as any).AudioUnderTest.GameAudio();
    };
    const settleMicrotasks = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };

    const fresh = newAudio();
    const freshUnlock = fresh.unlock();
    fresh.play("play");
    const freshContext = contexts.at(-1)!;
    const beforeResume = freshContext.started;
    freshContext.resolveResume!();
    await freshUnlock;
    await settleMicrotasks();
    const freshStarts = freshContext.started;
    const stopsBeforeCancellation = freshContext.stopped;
    fresh.cancelPending();

    const muted = newAudio();
    const mutedUnlock = muted.unlock();
    muted.play("flip");
    const mutedContext = contexts.at(-1)!;
    muted.setEnabled(false);
    mutedContext.resolveResume!();
    await mutedUnlock;
    await settleMicrotasks();
    const restored = new (window as any).AudioUnderTest.GameAudio();

    const cancelled = newAudio();
    const cancelledUnlock = cancelled.unlock();
    cancelled.play("swap");
    const cancelledContext = contexts.at(-1)!;
    cancelled.cancelPending();
    cancelledContext.resolveResume!();
    await cancelledUnlock;
    await settleMicrotasks();

    const expired = newAudio();
    const now = Date.now;
    let clock = 1000;
    Date.now = () => clock;
    let expiredContext: FakeContext;
    try {
      const expiredUnlock = expired.unlock();
      expired.play("skip");
      expiredContext = contexts.at(-1)!;
      clock += 900;
      expiredContext.resolveResume!();
      await expiredUnlock;
      await settleMicrotasks();
    } finally {
      Date.now = now;
    }
    return {
      beforeResume,
      freshStarts,
      freshResumeCalls: freshContext.resumeCalls,
      freshReady: fresh.ready,
      cancelledSources: freshContext.stopped - stopsBeforeCancellation,
      mutedStarts: mutedContext.started,
      cancelledStarts: cancelledContext.started,
      expiredStarts: expiredContext!.started,
      mutePersisted: !restored.enabled,
    };
  });
  expect(result.beforeResume).toBe(0);
  expect(result.freshStarts).toBeGreaterThan(0);
  expect(result.freshResumeCalls).toBe(1);
  expect(result.freshReady).toBe(true);
  expect(result.cancelledSources).toBeGreaterThan(0);
  expect(result.mutedStarts).toBe(0);
  expect(result.cancelledStarts).toBe(0);
  expect(result.expiredStarts).toBe(0);
  expect(result.mutePersisted).toBe(true);
});

test("a new gesture retries a stuck resume, including interruptions and sound preview", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const param = () => ({
      value: 0,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
      cancelScheduledValues() {},
    });
    let context: FakeContext;
    class FakeContext {
      state = "suspended";
      currentTime = 0;
      destination = {};
      allowResume = false;
      resumeCalls = 0;
      started = 0;
      constructor() {
        context = this;
      }
      resume() {
        this.resumeCalls++;
        // Model a browser that leaves a request made before activation pending.
        // It must not prevent a later request inside a valid tap from succeeding.
        if (!this.allowResume) return new Promise<void>(() => {});
        this.state = "running";
        return Promise.resolve();
      }
      createGain() {
        return { connect() {}, disconnect() {}, gain: param() };
      }
      createOscillator() {
        return {
          connect() {},
          disconnect() {},
          frequency: param(),
          start: () => this.started++,
          stop() {},
        };
      }
    }
    (window as any).AudioContext = FakeContext;
    const newAudio = () => {
      localStorage.removeItem("uno-audio");
      return new (window as any).AudioUnderTest.GameAudio();
    };
    const settles = (operation: Promise<void>) =>
      Promise.race([
        operation.then(() => true),
        new Promise<boolean>((resolve) =>
          setTimeout(() => resolve(false), 500),
        ),
      ]);

    const audio = newAudio();
    void audio.unlock();
    void audio.unlock();
    const backgroundCalls = context!.resumeCalls;
    const initiallyReady = audio.ready;
    context!.allowResume = true;
    const gestureSettled = await settles(audio.unlock(true));
    audio.play("turn");
    const gesture = {
      ready: audio.ready,
      calls: context!.resumeCalls,
      starts: context!.started,
    };

    context!.state = "interrupted";
    context!.allowResume = false;
    void audio.unlock();
    void audio.unlock();
    const interruptedBackgroundCalls = context!.resumeCalls;
    context!.allowResume = true;
    const interruptedSettled = await settles(audio.unlock(true));
    audio.play("turn");
    const interrupted = {
      ready: audio.ready,
      calls: context!.resumeCalls,
      starts: context!.started,
    };

    context!.state = "interrupted";
    context!.allowResume = false;
    void audio.unlock();
    audio.setEnabled(false);
    const callsBeforeMuteGesture = context!.resumeCalls;
    const mutedSettled = await settles(audio.unlock(true));
    audio.play("turn");
    const muted = {
      ready: audio.ready,
      calls: context!.resumeCalls,
      starts: context!.started,
    };

    const previewAudio = newAudio();
    void previewAudio.unlock();
    context!.allowResume = true;
    const previewSettled = await settles(previewAudio.preview());
    return {
      backgroundCalls,
      initiallyReady,
      gestureSettled,
      gesture,
      interruptedBackgroundCalls,
      interruptedSettled,
      interrupted,
      callsBeforeMuteGesture,
      mutedSettled,
      muted,
      previewSettled,
      previewReady: previewAudio.ready,
      previewCalls: context!.resumeCalls,
      previewStarts: context!.started,
    };
  });
  expect(result.backgroundCalls).toBe(1);
  expect(result.initiallyReady).toBe(false);
  expect(result.gestureSettled).toBe(true);
  expect(result.gesture.ready).toBe(true);
  expect(result.gesture.calls).toBe(2);
  expect(result.gesture.starts).toBeGreaterThan(0);
  expect(result.interruptedBackgroundCalls).toBe(3);
  expect(result.interruptedSettled).toBe(true);
  expect(result.interrupted.ready).toBe(true);
  expect(result.interrupted.calls).toBe(4);
  expect(result.interrupted.starts).toBeGreaterThan(result.gesture.starts);
  expect(result.mutedSettled).toBe(true);
  expect(result.muted.ready).toBe(false);
  expect(result.muted.calls).toBe(result.callsBeforeMuteGesture);
  expect(result.muted.starts).toBe(result.interrupted.starts);
  expect(result.previewSettled).toBe(true);
  expect(result.previewReady).toBe(true);
  expect(result.previewCalls).toBe(2);
  expect(result.previewStarts).toBeGreaterThan(0);
});

test("explicit repair replaces even a running context without replaying stale callbacks or changing mute", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const param = () => ({
      value: 0,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
      cancelScheduledValues() {},
    });
    const contexts: FakeContext[] = [];
    let insideGesture = false;
    let hidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });
    class FakeContext {
      // The first context reports running even if its output has failed.
      state = contexts.length === 0 ? "running" : "suspended";
      currentTime = 0;
      destination = {};
      onstatechange: (() => void) | null = null;
      started = 0;
      stopped = 0;
      disconnected = 0;
      buffers = 0;
      closes = 0;
      createdInGesture = insideGesture;
      resumesInGesture: boolean[] = [];
      resumes: (() => void)[] = [];
      constructor() {
        contexts.push(this);
      }
      resume() {
        this.resumesInGesture.push(insideGesture);
        return new Promise<void>((resolve) => this.resumes.push(resolve));
      }
      finishResume() {
        this.state = "running";
        this.onstatechange?.();
        for (const resolve of this.resumes.splice(0)) resolve();
      }
      close() {
        this.closes++;
        // Closing a broken device connection must not delay the new gesture.
        return new Promise<void>(() => {});
      }
      createGain() {
        return {
          connect() {},
          disconnect: () => this.disconnected++,
          gain: param(),
        };
      }
      createOscillator() {
        return {
          connect() {},
          disconnect() {},
          frequency: param(),
          start: () => this.started++,
          stop: () => this.stopped++,
        };
      }
      createBuffer(_channels: number, size: number) {
        this.buffers++;
        return { owner: this, getChannelData: () => new Float32Array(size) };
      }
      createBufferSource() {
        const context = this;
        return {
          buffer: null as any,
          connect() {},
          disconnect() {},
          start() {
            if (this.buffer.owner !== context)
              throw new Error("voice buffer belongs to the retired context");
            context.started++;
          },
          stop: () => this.stopped++,
        };
      }
    }
    (window as any).AudioContext = FakeContext;
    const newAudio = () => {
      localStorage.removeItem("uno-audio");
      return new (window as any).AudioUnderTest.GameAudio();
    };
    const settle = async () => {
      for (let i = 0; i < 8; i++) await Promise.resolve();
    };
    const audio = newAudio();
    let notifications = 0;
    const unsubscribe = audio.subscribeState(() => notifications++);
    await audio.unlock(true);
    const original = contexts.at(-1)!;
    audio.play("turn");
    audio.pressUno();
    const originalListener = original.onstatechange;
    const originalReady = audio.ready;

    // A pending preview, normal cue and local UNO must all become obsolete.
    original.state = "interrupted";
    original.onstatechange?.();
    const oldPreview = audio.preview();
    audio.play("turn");
    audio.pressUno();
    // The browser may report running again while its old resume is unresolved.
    original.state = "running";
    const stopsBeforeRepair = original.stopped;
    insideGesture = true;
    const repaired = audio.repairAndPreview();
    insideGesture = false;
    const replacement = contexts.at(-1)!;
    const createdSynchronously = contexts.length === 2;
    const detached = original.onstatechange === null;
    const beforeOldEvent = notifications;
    originalListener?.();
    const staleEventIgnored = notifications === beforeOldEvent;
    original.finishResume();
    await oldPreview;
    await settle();
    const startsAfterOldCallbacks = replacement.started;
    replacement.finishResume();
    await repaired;
    const repairStarts = replacement.started;
    audio.pressUno();
    const preferenceAfterRepair = localStorage.getItem("uno-audio");
    await audio.unlock(true);
    await audio.unlock(true);
    const normalGesturesReuse = contexts.length === 2;

    const beforeStateEvent = notifications;
    replacement.state = "interrupted";
    replacement.onstatechange?.();
    const stateNotified = notifications > beforeStateEvent && !audio.ready;
    unsubscribe();
    const beforeUnsubscribeEvent = notifications;
    replacement.finishResume();
    const unsubscribed = notifications === beforeUnsubscribeEvent;

    const cancelledStarts: Record<string, number> = {};
    for (const reason of ["mute", "cancel", "hidden", "expired"]) {
      const candidate = newAudio();
      const now = Date.now;
      let clock = 1000;
      if (reason === "expired") Date.now = () => clock;
      const operation = candidate.repairAndPreview();
      const context = contexts.at(-1)!;
      if (reason === "mute") candidate.setEnabled(false);
      if (reason === "cancel") candidate.cancelPending();
      if (reason === "hidden") hidden = true;
      if (reason === "expired") clock += 900;
      context.finishResume();
      await operation;
      cancelledStarts[reason] = context.started;
      hidden = false;
      Date.now = now;
    }

    const latest = newAudio();
    const firstRepair = latest.repairAndPreview();
    const first = contexts.at(-1)!;
    const lastRepair = latest.repairAndPreview();
    const last = contexts.at(-1)!;
    first.finishResume();
    await firstRepair;
    last.finishResume();
    await lastRepair;

    latest.setEnabled(false);
    const countBeforeMutedRepair = contexts.length;
    const startsBeforeMutedRepair = last.started;
    await latest.repairAndPreview();
    const mutedRepairPreserved =
      contexts.length === countBeforeMutedRepair &&
      last.started === startsBeforeMutedRepair &&
      !latest.enabled &&
      localStorage.getItem("uno-audio") === "off";
    delete (document as any).hidden;
    return {
      originalReady,
      createdSynchronously,
      createdInGesture: replacement.createdInGesture,
      resumesInGesture: replacement.resumesInGesture,
      closedOriginal: original.closes,
      cancelledOriginalSources: original.stopped - stopsBeforeRepair,
      disconnectedOriginal: original.disconnected,
      originalVoiceBuffers: original.buffers,
      replacementVoiceBuffers: replacement.buffers,
      replacementVoiceStarted: replacement.started === repairStarts + 1,
      detached,
      staleEventIgnored,
      startsAfterOldCallbacks,
      repairStarts,
      preferenceAfterRepair,
      normalGesturesReuse,
      stateNotified,
      unsubscribed,
      cancelledStarts,
      supersededRepairStarts: first.started,
      latestRepairStarts: last.started,
      mutedRepairPreserved,
    };
  });
  expect(result.originalReady).toBe(true);
  expect(result.createdSynchronously).toBe(true);
  expect(result.createdInGesture).toBe(true);
  expect(result.resumesInGesture).toEqual([true]);
  expect(result.closedOriginal).toBe(1);
  expect(result.cancelledOriginalSources).toBe(3);
  expect(result.disconnectedOriginal).toBeGreaterThan(0);
  expect(result.detached).toBe(true);
  expect(result.staleEventIgnored).toBe(true);
  expect(result.startsAfterOldCallbacks).toBe(0);
  expect(result.repairStarts).toBe(2);
  expect(result.originalVoiceBuffers).toBe(1);
  expect(result.replacementVoiceBuffers).toBe(1);
  expect(result.replacementVoiceStarted).toBe(true);
  expect(result.preferenceAfterRepair).toBeNull();
  expect(result.normalGesturesReuse).toBe(true);
  expect(result.stateNotified).toBe(true);
  expect(result.unsubscribed).toBe(true);
  expect(result.cancelledStarts).toEqual({
    mute: 0,
    cancel: 0,
    hidden: 0,
    expired: 0,
  });
  expect(result.supersededRepairStarts).toBe(0);
  expect(result.latestRepairStarts).toBe(2);
  expect(result.mutedRepairPreserved).toBe(true);
});

test("public card events route skip and swap independently from turn feedback, and opening is explicit", async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const audio = new (window as any).AudioUnderTest.GameAudio();
    const cues: string[] = [];
    audio.play = (cue: string) => cues.push(cue);
    const previous = {
      me: 0,
      phase: "playing",
      turn: 1,
      pausedBy: null,
      disconnected: false,
      event: { id: 1 },
    };
    const next = {
      ...previous,
      turn: 0,
      event: {
        id: 2,
        actor: 1,
        action: "play",
        card: { kind: "number", value: 7 },
        swapped: true,
        discarded: 0,
      },
    };
    audio.event(next);
    audio.effect(next);
    audio.settled(previous, next);
    const swapped = cues.splice(0);
    const skip = {
      ...next,
      event: {
        ...next.event,
        actor: 0,
        swapped: false,
        card: { kind: "skip" },
      },
    };
    audio.event(skip);
    audio.effect(skip);
    audio.settled(previous, skip);
    const skipped = cues.splice(0);
    audio.effect({ ...skip, phase: "finished" });
    const finishedEffects = cues.splice(0);
    audio.opening();
    const opening = cues.splice(0);
    audio.settled(next, next);
    const unchangedSnapshot = cues.splice(0);
    return { swapped, skipped, finishedEffects, opening, unchangedSnapshot };
  });
  expect(result.swapped).toEqual(["opponent-play", "swap", "turn"]);
  expect(result.skipped).toEqual(["play", "skip", "turn"]);
  expect(result.finishedEffects).toEqual([]);
  expect(result.opening).toEqual(["flip"]);
  expect(result.unchangedSnapshot).toEqual([]);
});

test("UNO renders a short, unclipped two-syllable voice buffer instead of two electronic tones", async ({
  page,
}) => {
  const waveform = await page.evaluate(async (duration) => {
    const context = new OfflineAudioContext(1, 44100, 44100);
    let buffers = 0;
    let oscillators = 0;
    const createBufferSource = context.createBufferSource.bind(context);
    const createOscillator = context.createOscillator.bind(context);
    context.createBufferSource = () => {
      buffers++;
      return createBufferSource();
    };
    context.createOscillator = () => {
      oscillators++;
      return createOscillator();
    };
    (window as any).AudioUnderTest.synthesize(
      context,
      context.destination,
      "uno",
    );
    const samples = (await context.startRendering()).getChannelData(0);
    const rms = (from: number, to: number) => {
      const start = Math.floor(from * 44100),
        end = Math.floor(to * 44100);
      let energy = 0;
      for (let index = start; index < end; index++)
        energy += samples[index] ** 2;
      return Math.sqrt(energy / (end - start));
    };
    let first = -1,
      last = -1,
      peak = 0;
    for (let index = 0; index < samples.length; index++) {
      peak = Math.max(peak, Math.abs(samples[index]));
      if (Math.abs(samples[index]) > 0.01) {
        if (first < 0) first = index;
        last = index;
      }
    }
    return {
      buffers,
      oscillators,
      peak,
      onset: first / 44100,
      end: last / 44100,
      uEnergy: rms(duration * 0.08, duration * 0.3),
      noEnergy: rms(duration * 0.45, duration * 0.75),
      after: rms(duration + 0.025, 1),
      finite: samples.every(Number.isFinite),
    };
  }, voiceDuration);
  expect(waveform.buffers).toBe(1);
  expect(waveform.oscillators).toBe(0);
  expect(waveform.finite).toBe(true);
  expect(waveform.onset).toBeLessThan(0.06);
  expect(voiceDuration).toBeGreaterThanOrEqual(0.5);
  expect(voiceDuration).toBeLessThan(0.95);
  expect(waveform.end).toBeGreaterThan(voiceDuration * 0.7);
  expect(waveform.end).toBeLessThan(voiceDuration + 0.02);
  expect(waveform.uEnergy).toBeGreaterThan(0.025);
  expect(waveform.noEnergy).toBeGreaterThan(0.025);
  expect(waveform.peak).toBeGreaterThan(0.2);
  expect(waveform.peak).toBeLessThan(0.9);
  expect(waveform.after).toBeLessThan(0.0001);
});

test("UNO first press is immediate and rapid presses replace the voice without fetch or codec decoding", async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const param = () => ({
      value: 1,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      cancelScheduledValues() {},
    });
    const sources: {
      started: boolean;
      stops: number[];
      length: number;
      rate: number;
    }[] = [];
    let createdBuffers = 0,
      resumeCalls = 0,
      network = 0,
      decodes = 0;
    class Context {
      state = "suspended";
      currentTime = 0;
      destination = {};
      resume() {
        resumeCalls++;
        this.state = "running";
        return Promise.resolve();
      }
      createGain() {
        return { gain: param(), connect() {}, disconnect() {} };
      }
      createBuffer(_channels: number, length: number, rate: number) {
        createdBuffers++;
        const samples = new Float32Array(length);
        return { length, sampleRate: rate, getChannelData: () => samples };
      }
      createBufferSource() {
        const item = {
          started: false,
          stops: [] as number[],
          length: 0,
          rate: 0,
        };
        sources.push(item);
        return {
          buffer: null as any,
          connect() {},
          disconnect() {},
          start() {
            item.started = true;
            item.length = this.buffer.length;
            item.rate = this.buffer.sampleRate;
          },
          stop(at = 0) {
            item.stops.push(at);
          },
        };
      }
      decodeAudioData() {
        decodes++;
        throw new Error("must not decode on tap");
      }
    }
    (window as any).AudioContext = Context;
    window.fetch = (() => {
      network++;
      throw new Error("must not fetch on tap");
    }) as any;
    localStorage.removeItem("uno-audio");
    const audio = new (window as any).AudioUnderTest.GameAudio();
    audio.pressUno();
    const immediate = sources.filter((source) => source.started).length;
    for (let index = 0; index < 20; index++) audio.pressUno();
    const starts = sources.length;
    const replaced = sources
      .slice(0, -1)
      .filter((source) =>
        source.stops.some((time) => time > 0 && time <= 0.01),
      ).length;
    audio.setEnabled(false);
    audio.pressUno();
    const mutedStarts = sources.length;
    return {
      immediate,
      starts,
      replaced,
      mutedStarts,
      cancelledLast: sources.at(-1)!.stops.includes(0),
      createdBuffers,
      resumeCalls,
      network,
      decodes,
      duration: sources[0].length / sources[0].rate,
    };
  });
  expect(result.immediate).toBe(1);
  expect(result.starts).toBe(21);
  expect(result.replaced).toBe(20);
  expect(result.mutedStarts).toBe(result.starts);
  expect(result.cancelledLast).toBe(true);
  expect(result.createdBuffers).toBe(1);
  expect(result.resumeCalls).toBe(1);
  expect(result.network).toBe(0);
  expect(result.decodes).toBe(0);
  expect(result.duration).toBeCloseTo(voiceDuration, 6);
});

test("UNO delayed permission keeps only the latest fresh tap and respects mute, reset and background", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const param = () => ({
      value: 1,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      cancelScheduledValues() {},
    });
    const contexts: Context[] = [];
    class Context {
      state = "suspended";
      currentTime = 0;
      destination = {};
      starts = 0;
      resumes: (() => void)[] = [];
      constructor() {
        contexts.push(this);
      }
      resume() {
        return new Promise<void>((resolve) => this.resumes.push(resolve));
      }
      resolveAll() {
        this.state = "running";
        this.resumes.forEach((resolve) => resolve());
      }
      createGain() {
        return { gain: param(), connect() {}, disconnect() {} };
      }
      createBuffer(_channels: number, length: number) {
        return { getChannelData: () => new Float32Array(length) };
      }
      createBufferSource() {
        return {
          connect() {},
          disconnect() {},
          start: () => this.starts++,
          stop() {},
        };
      }
    }
    (window as any).AudioContext = Context;
    const make = () => {
      localStorage.removeItem("uno-audio");
      return new (window as any).AudioUnderTest.GameAudio();
    };
    const flush = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    };
    const latest = make();
    for (let index = 0; index < 3; index++) latest.pressUno();
    const latestContext = contexts.at(-1)!;
    latestContext.resolveAll();
    await flush();
    const muted = make();
    muted.pressUno();
    const mutedContext = contexts.at(-1)!;
    muted.setEnabled(false);
    mutedContext.resolveAll();
    await flush();
    const reset = make();
    reset.pressUno();
    const resetContext = contexts.at(-1)!;
    reset.cancelPending();
    resetContext.resolveAll();
    await flush();
    const stale = make();
    const clock = Date.now;
    let now = 100;
    Date.now = () => now;
    stale.pressUno();
    const staleContext = contexts.at(-1)!;
    now += 900;
    staleContext.resolveAll();
    await flush();
    Date.now = clock;
    const hidden = make();
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    const contextsBeforeHiddenTap = contexts.length;
    hidden.pressUno();
    delete (document as any).hidden;
    return {
      latest: latestContext.starts,
      retries: latestContext.resumes.length,
      muted: mutedContext.starts,
      reset: resetContext.starts,
      stale: staleContext.starts,
      hiddenCreatedContext: contexts.length !== contextsBeforeHiddenTap,
    };
  });
  expect(result.latest).toBe(1);
  expect(result.retries).toBe(3);
  expect(result.muted).toBe(0);
  expect(result.reset).toBe(0);
  expect(result.stale).toBe(0);
  expect(result.hiddenCreatedContext).toBe(false);
});

test("local UNO acknowledgement is silent while other players and play-time declarations use the voice", async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const audio = new (window as any).AudioUnderTest.GameAudio();
    const cues: string[] = [];
    audio.play = (cue: string) => cues.push(cue);
    audio.event({ me: 0, event: { actor: 0, action: "uno" } });
    const self = cues.splice(0);
    audio.event({ me: 0, event: { actor: 4, action: "uno" } });
    const remote = cues.splice(0);
    audio.event({
      me: 0,
      event: { actor: 3, action: "play", declaredUno: true },
    });
    const onPlay = cues.splice(0);
    audio.event({ me: 0, event: { actor: 3, action: "catch" } });
    return { self, remote, onPlay, catchCue: cues };
  });
  expect(result.self).toEqual([]);
  expect(result.remote).toEqual(["uno"]);
  expect(result.onPlay).toEqual(["opponent-play", "uno"]);
  expect(result.catchCue).toEqual(["success"]);
});
