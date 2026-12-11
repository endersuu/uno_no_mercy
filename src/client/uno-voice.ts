import {
  UNO_VOICE_PCM_BASE64,
  UNO_VOICE_SAMPLE_COUNT,
  UNO_VOICE_SAMPLE_RATE,
} from "./assets/uno-shout-data";

export const UNO_VOICE_DURATION =
  UNO_VOICE_SAMPLE_COUNT / UNO_VOICE_SAMPLE_RATE;

// Unpack bundled PCM once at module load. First tap needs no fetch, speech
// service, platform voice, audio codec decode or asynchronous asset preparation.
const bytes = atob(UNO_VOICE_PCM_BASE64);
const samples = new Float32Array(UNO_VOICE_SAMPLE_COUNT);
for (let index = 0; index < samples.length; index++) {
  const value =
    bytes.charCodeAt(index * 2) | (bytes.charCodeAt(index * 2 + 1) << 8);
  samples[index] = (value >= 0x8000 ? value - 0x10000 : value) / 0x8000;
}
const buffers = new WeakMap<BaseAudioContext, AudioBuffer>();

/** Play the original pitched /uw n ow/ voice. Optional short fades allow a new
 * button press to replace its predecessor without building up a chorus. */
export function synthesizeUnoVoice(
  context: BaseAudioContext,
  output: AudioNode,
): (fadeOutSeconds?: number) => void {
  let buffer = buffers.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, samples.length, UNO_VOICE_SAMPLE_RATE);
    buffer.getChannelData(0).set(samples);
    buffers.set(context, buffer);
  }
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = buffer;
  gain.gain.value = 0.9;
  source.connect(gain);
  gain.connect(output);
  let ended = false;
  source.onended = () => {
    ended = true;
    source.disconnect();
    gain.disconnect();
  };
  source.start(context.currentTime + 0.008);
  return (fadeOutSeconds = 0) => {
    if (ended) return;
    const now = context.currentTime;
    try {
      if (fadeOutSeconds > 0) {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + fadeOutSeconds);
      }
      source.stop(now + fadeOutSeconds);
    } catch {
      // The source may have ended before this cancellation reaches it.
    }
  };
}
