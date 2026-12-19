import type { View } from "../shared/types";
import { synthesizeUnoVoice } from "./uno-voice";

export type Cue =
  | "play"
  | "opponent-play"
  | "draw"
  | "deal"
  | "flip"
  | "skip"
  | "reverse"
  | "discard"
  | "turn"
  | "swap"
  | "uno"
  | "success"
  | "failure"
  | "win"
  | "lose";

type StopCue = (fadeOutSeconds?: number) => void;

/** Local effects and the bundled original UNO voice; no remote audio service. */
export function synthesize(
  context: BaseAudioContext,
  output: AudioNode,
  cue: Cue,
): StopCue {
  if (cue === "uno") return synthesizeUnoVoice(context, output);
  const start = context.currentTime + 0.015;
  const sources = new Set<AudioScheduledSourceNode>();

  function tone(
    frequency: number,
    at: number,
    length: number,
    volume = 0.28,
    type: OscillatorType = "sine",
    endFrequency = frequency,
  ) {
    const source = context.createOscillator();
    const gain = context.createGain();
    sources.add(source);
    source.type = type;
    source.frequency.setValueAtTime(frequency, start + at);
    if (endFrequency !== frequency)
      source.frequency.exponentialRampToValueAtTime(
        endFrequency,
        start + at + length,
      );
    gain.gain.setValueAtTime(0, start + at);
    gain.gain.linearRampToValueAtTime(volume, start + at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, start + at + length);
    source.connect(gain);
    gain.connect(output);
    source.start(start + at);
    source.stop(start + at + length + 0.01);
    source.onended = () => {
      sources.delete(source);
      source.disconnect();
      gain.disconnect();
    };
  }

  function paper(at: number, length: number, volume = 0.35) {
    const buffer = context.createBuffer(
      1,
      Math.ceil(context.sampleRate * length),
      context.sampleRate,
    );
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const envelope = Math.min(1, i / (context.sampleRate * 0.004));
      data[i] =
        (Math.random() * 2 - 1) * envelope * Math.pow(1 - i / data.length, 1.6);
    }
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    sources.add(source);
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = 1900;
    filter.Q.value = 0.6;
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    source.start(start + at);
    source.onended = () => {
      sources.delete(source);
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  if (cue === "play" || cue === "opponent-play") {
    paper(0, 0.17);
    // Rustle while moving, a distinct soft impact when the card lands.
    tone(cue === "play" ? 185 : 150, 0.44, 0.12, 0.42, "triangle", 85);
    tone(cue === "play" ? 1350 : 1050, 0.44, 0.055, 0.16, "triangle");
  } else if (cue === "draw") {
    paper(0, 0.1);
    paper(0.12, 0.1);
    tone(720, 0.2, 0.1, 0.22, "triangle");
  } else if (cue === "deal") {
    for (let i = 0; i < 5; i++) {
      paper(i * 0.085, 0.07, 0.27);
      tone(480 + i * 45, i * 0.085, 0.05, 0.12, "triangle");
    }
  } else if (cue === "flip") {
    paper(0, 0.16, 0.4);
    tone(250, 0.05, 0.17, 0.17, "triangle", 680);
    tone(1046, 0.23, 0.25, 0.24);
  } else if (cue === "skip") {
    // A clear interrupted rhythm, unlike the rising new-turn chime.
    tone(760, 0, 0.085, 0.3, "triangle");
    tone(760, 0.13, 0.085, 0.3, "triangle");
    tone(380, 0.28, 0.2, 0.3, "triangle");
  } else if (cue === "reverse") {
    tone(420, 0, 0.19, 0.25, "triangle", 840);
    tone(840, 0.19, 0.24, 0.25, "triangle", 420);
  } else if (cue === "discard") {
    for (let i = 0; i < 4; i++) paper(i * 0.065, 0.09, 0.3);
    tone(220, 0.29, 0.14, 0.32, "triangle", 100);
  } else if (cue === "turn") {
    tone(659, 0, 0.18, 0.3);
    tone(988, 0.15, 0.3, 0.3);
  } else if (cue === "swap") {
    // Crossing sweeps accompany either a swap or a table-wide hand rotation.
    tone(310, 0, 0.25, 0.24, "triangle", 930);
    tone(930, 0.2, 0.25, 0.24, "triangle", 310);
    paper(0.39, 0.1, 0.25);
  } else if (cue === "success") {
    tone(523, 0, 0.14);
    tone(659, 0.12, 0.14);
    tone(784, 0.24, 0.23);
  } else if (cue === "failure") {
    tone(330, 0, 0.15, 0.25, "triangle");
    tone(220, 0.15, 0.24, 0.25, "triangle");
  } else if (cue === "win") {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.13, 0.32));
  } else if (cue === "lose") {
    tone(392, 0, 0.2, 0.23);
    tone(294, 0.2, 0.3, 0.23);
  }

  return () => {
    for (const source of sources) {
      try {
        source.stop();
      } catch {
        // A source may already have ended between scheduling and cancellation.
      }
    }
    sources.clear();
  };
}

export class GameAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private unlocking: Promise<void> | null = null;
  private stateListeners = new Set<() => void>();
  private pending = new Set<symbol>();
  private active = new Set<StopCue>();
  private unoStop: StopCue | null = null;
  private unoPress = 0;
  private generation = 0;
  private readonly volume = 0.7;
  enabled = true;

  constructor() {
    try {
      this.enabled = localStorage.getItem("uno-audio") !== "off";
    } catch {}
  }

  get ready() {
    return this.enabled && this.context?.state === "running";
  }

  subscribeState(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  private notifyState() {
    for (const listener of this.stateListeners) {
      try {
        listener();
      } catch {
        // A UI subscriber must not prevent sound activation or cancellation.
      }
    }
  }

  /** Gesture retries must reach resume() synchronously, even if an older call
   * is still blocked by autoplay policy. Never wait for audio to send a move. */
  async unlock(fromGesture = false): Promise<void> {
    if (!this.enabled || document.hidden) return;
    if (this.unlocking && !fromGesture) return this.unlocking;
    try {
      if (!this.context || this.context.state === "closed") {
        const AudioConstructor =
          window.AudioContext ??
          (window as Window & { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioConstructor) return;
        if (this.context) this.context.onstatechange = null;
        const context = new AudioConstructor();
        this.context = context;
        context.onstatechange = () => {
          if (this.context === context) this.notifyState();
        };
        this.master = context.createGain();
        this.master.gain.value = this.enabled ? this.volume : 0;
        this.master.connect(context.destination);
        this.notifyState();
      }
      // Safari can report "interrupted" when audio focus was temporarily lost.
      if (this.context.state !== "running") {
        const context = this.context;
        const operation = context.resume().catch(() => {});
        this.unlocking = operation;
        await operation;
        if (this.unlocking === operation) this.unlocking = null;
        if (this.context === context) this.notifyState();
      }
    } catch {
      this.unlocking = null;
      // Unsupported/blocked audio must never stop the game itself.
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    try {
      localStorage.setItem("uno-audio", enabled ? "on" : "off");
    } catch {}
    if (!enabled) this.cancelPending();
    if (this.master && this.context) {
      this.master.gain.cancelScheduledValues(this.context.currentTime);
      this.master.gain.setValueAtTime(
        enabled ? this.volume : 0,
        this.context.currentTime,
      );
    }
    if (enabled) void this.unlock();
    this.notifyState();
  }

  /** Flush both delayed resume callbacks and currently scheduled cue tails. */
  cancelPending() {
    this.generation++;
    this.unoPress++;
    this.pending.clear();
    for (const stop of this.active) stop();
    this.active.clear();
    this.unoStop = null;
  }

  /** Every physical UNO tap has local sound, independently of game legality.
   * Call directly from the gesture so Safari can resume its audio context. */
  pressUno(): void {
    if (!this.enabled || document.hidden) return;
    const press = ++this.unoPress;
    const generation = this.generation;
    const requestedAt = Date.now();
    const unlocked = this.unlock(true);
    const context = this.context;
    if (this.ready) {
      this.play("uno");
      return;
    }
    void unlocked.then(() => {
      if (
        press === this.unoPress &&
        generation === this.generation &&
        context === this.context &&
        Date.now() - requestedAt < 800
      )
        this.play("uno");
    });
  }

  /** A short test cue makes enabling audio immediately observable to the user. */
  async preview() {
    const generation = this.generation;
    const requestedAt = Date.now();
    const unlocked = this.unlock(true);
    const context = this.context;
    await unlocked;
    if (
      generation === this.generation &&
      context === this.context &&
      Date.now() - requestedAt < 800
    )
      this.play("turn");
  }

  /** Explicit recovery for a context that reports running but produces no sound.
   * Keep creation/resume inside the caller's gesture; closing the old device
   * connection may finish later. Normal game gestures never replace a context. */
  async repairAndPreview(): Promise<void> {
    if (!this.enabled || document.hidden) return;
    this.cancelPending();
    const context = this.context;
    const master = this.master;
    if (context) context.onstatechange = null;
    this.context = null;
    this.master = null;
    this.unlocking = null;
    try {
      master?.disconnect();
    } catch {}
    try {
      if (context) void context.close().catch(() => {});
    } catch {
      // A failed or already closed context must not block the fresh instance.
    }
    this.notifyState();
    await this.preview();
  }

  play(cue: Cue) {
    if (!this.enabled || document.hidden || !this.context || !this.master)
      return;
    const context = this.context;
    const master = this.master;
    const playNow = () => {
      if (!this.ready || document.hidden || this.context !== context) return;
      try {
        if (cue === "uno" && this.unoStop) {
          this.unoStop(0.006);
          this.active.delete(this.unoStop);
        }
        const stop = synthesize(context, master, cue);
        if (cue === "uno") this.unoStop = stop;
        this.active.add(stop);
        setTimeout(() => {
          this.active.delete(stop);
          if (this.unoStop === stop) this.unoStop = null;
        }, 1500);
      } catch {}
    };
    if (this.context.state === "running") {
      playNow();
      return;
    }
    // Resume can finish after the server acknowledgement. Keep only fresh cues,
    // not a backlog that would replay after reconnecting or returning to a tab.
    if (this.pending.size >= 3) return;
    const pending = Symbol(cue);
    const generation = this.generation;
    const requestedAt = Date.now();
    this.pending.add(pending);
    void this.unlock().then(() => {
      const valid = this.pending.delete(pending);
      if (
        valid &&
        generation === this.generation &&
        Date.now() - requestedAt < 800
      )
        playNow();
    });
  }

  event(next: View) {
    const event = next.event;
    if (!event) return;
    if (event.action === "play") {
      this.play(event.actor === next.me ? "play" : "opponent-play");
      if (event.declaredUno) this.play("uno");
    } else if (event.action === "draw" || event.action === "roulette")
      this.play("draw");
    else if (event.action === "challenge")
      this.play(event.challengeWon ? "success" : "failure");
    else if (event.action === "uno") {
      // The local button already shouted before the server acknowledged it.
      if (next.spectator || event.actor !== next.me) this.play("uno");
    } else if (event.action === "catch") this.play("success");
  }

  /** Call when the action-card effect animation begins, after the card lands. */
  effect(next: View) {
    const event = next.event;
    if (!event?.card || next.phase !== "playing") return;
    if (event.swapped) this.play("swap");
    else if (
      event.card.kind === "wild4" ||
      (event.card.kind === "reverse" && next.turn !== event.actor)
    )
      this.play("reverse");
    else if (["skip", "reverse", "skipAll"].includes(event.card.kind))
      this.play("skip");
    else if (event.card.kind === "discardAll" && event.discarded > 1)
      this.play("discard");
  }

  /** Call only for a fresh round's initial reveal, never for a restored snapshot. */
  opening() {
    this.play("flip");
  }

  settled(previous: View | null, next: View) {
    const eliminated = !!next.players?.[next.me]?.eliminated;
    const wasEliminated = !!previous?.players?.[previous.me]?.eliminated;
    if (next.phase === "finished" && previous?.phase !== "finished") {
      if (!wasEliminated || next.winner === next.me)
        this.play(next.winner === next.me ? "win" : "lose");
      return;
    }
    if (eliminated && !wasEliminated) this.play("lose");
    if (eliminated) return;
    if (next.phase !== "playing" || next.pausedBy !== null || next.disconnected)
      return;
    if (
      next.turn === next.me &&
      (previous?.phase !== "playing" ||
        previous.turn !== next.me ||
        previous.pausedBy !== null ||
        previous.disconnected ||
        (next.event?.action === "play" && next.event.id !== previous.event?.id))
    )
      this.play("turn");
    // Swap/skip sounds belong to effect(), independent of who gets the next turn.
  }
}

export const gameAudio = new GameAudio();
