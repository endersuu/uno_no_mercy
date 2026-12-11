/** Optional offline generator. The game ships PCM, not Python or model weights.
 * Setup and provenance: src/client/assets/UNO-VOICE.md. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    "model-dir": { type: "string" },
    python: { type: "string", default: "python3" },
    "source-wav": { type: "string" },
    "output-dir": { type: "string" },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log(`Generate a fresh take with the pinned Kokoro model:
  node scripts/generate-uno-voice.mjs --model-dir /path/to/models --python /path/to/venv/bin/python
Re-embed an selected 24 kHz mono PCM16 take without synthesis:
  node scripts/generate-uno-voice.mjs --source-wav /path/to/selected.wav
Optional: --output-dir /path/to/output (defaults to src/client/assets).
No downloads or package installs occur in this script. See UNO-VOICE.md.`);
  process.exit(0);
}
if (
  (!values["source-wav"] && !values["model-dir"]) ||
  (values["source-wav"] && values["model-dir"])
)
  throw new Error(
    "Choose --model-dir or --source-wav. See --help and UNO-VOICE.md.",
  );
const root = fileURLToPath(new URL("../", import.meta.url));
const directory = resolve(
  values["output-dir"] ?? join(root, "src/client/assets"),
);
const temporary = mkdtempSync(join(tmpdir(), "uno-voice-"));
const rate = 24000;
const modelHashes = {
  "kokoro-v1.0.onnx":
    "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
  "voices-v1.0.bin":
    "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
};
async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
function pcmFromWav(wav) {
  if (
    wav.toString("ascii", 0, 4) !== "RIFF" ||
    wav.toString("ascii", 8, 12) !== "WAVE"
  )
    throw new Error("Expected a RIFF/WAVE file.");
  let format, pcm;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const id = wav.toString("ascii", offset, offset + 4);
    const length = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + length > wav.length) throw new Error("Truncated WAV chunk.");
    if (id === "fmt ") format = wav.subarray(start, start + length);
    if (id === "data") pcm = wav.subarray(start, start + length);
    offset = start + length + (length % 2);
  }
  if (
    !format ||
    format.length < 16 ||
    format.readUInt16LE(0) !== 1 ||
    format.readUInt16LE(2) !== 1 ||
    format.readUInt32LE(4) !== rate ||
    format.readUInt16LE(14) !== 16 ||
    !pcm?.length ||
    pcm.length % 2
  )
    throw new Error("Expected nonempty, 24 kHz, mono, 16-bit PCM audio.");
  return pcm;
}
try {
  let source = values["source-wav"] && resolve(values["source-wav"]);
  if (!source) {
    const modelDirectory = resolve(values["model-dir"]);
    for (const [name, expected] of Object.entries(modelHashes)) {
      if ((await sha256File(join(modelDirectory, name))) !== expected)
        throw new Error(`Model checksum mismatch: ${name}. See UNO-VOICE.md.`);
    }
    source = join(temporary, "uno-shout.wav");
    execFileSync(
      values.python,
      [
        "-c",
        String.raw`
from pathlib import Path
import subprocess, sys
import numpy as np
import onnxruntime as ort
import soundfile as sf
from kokoro_onnx import Kokoro
models, output = Path(sys.argv[1]), Path(sys.argv[2])
ort.disable_telemetry_events()
ort.set_seed(112)
options = ort.SessionOptions()
options.intra_op_num_threads = 4
options.inter_op_num_threads = 1
session = ort.InferenceSession(str(models / "kokoro-v1.0.onnx"), sess_options=options, providers=["CPUExecutionProvider"])
engine = Kokoro.from_session(session, str(models / "voices-v1.0.bin"))
# OO-no, not three letters U-N-O or uh-no. Natural neural speech is the only layer.
samples, rate = engine.create("ˈuːnoʊ!", voice="bm_fable", speed=0.96,
    is_phonemes=True, trim=False, sentence_pause=0, clause_pause=0)
threshold = max(0.001, float(np.max(np.abs(samples))) * 0.006)
audible = np.flatnonzero(np.abs(samples) > threshold)
if not len(audible):
    raise RuntimeError("The speech model returned silence.")
left = max(0, int(audible[0]) - round(0.014 * rate))
right = min(len(samples), int(audible[-1]) + round(0.05 * rate))
samples = samples[left:right].copy()
base, shifted = output.with_name("base.wav"), output.with_name("shifted.wav")
sf.write(str(base), samples, rate, subtype="PCM_24")
# Gentle tape-style 1.24x lift: no phase vocoder, reverb or separate formant shift.
subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(base),
    "-af", "asetrate=29760,aresample=24000:resampler=soxr:precision=28",
    "-c:a", "pcm_f32le", "-y", str(shifted)], check=True)
samples, rate = sf.read(str(shifted), dtype="float32")
samples *= 0.78 / max(float(np.max(np.abs(samples))), 0.0001)
fade = round(0.004 * rate)
samples[:fade] *= np.linspace(0, 1, fade)
samples[-fade:] *= np.linspace(1, 0, fade)
samples = np.pad(samples, (0, round(0.03 * rate)))
sf.write(str(output), samples, rate, subtype="PCM_16")
`,
        modelDirectory,
        source,
      ],
      { stdio: "inherit" },
    );
  }
  const wav = readFileSync(source);
  const pcm = pcmFromWav(wav);
  const samples = pcm.length / 2;
  mkdirSync(directory, { recursive: true });
  // Re-embedding preserves the selected preview exactly, without resampling.
  writeFileSync(join(directory, "uno-shout.wav"), wav);
  const sourceCode = `// Generated by scripts/generate-uno-voice.mjs. See UNO-VOICE.md for provenance.\nexport const UNO_VOICE_SAMPLE_RATE = ${rate};\nexport const UNO_VOICE_SAMPLE_COUNT = ${samples};\nexport const UNO_VOICE_PCM_BASE64 =\n  "${pcm.toString("base64")}";\n`;
  writeFileSync(join(directory, "uno-shout-data.ts"), sourceCode);
  console.log(
    `Generated ${samples} samples (${(samples / rate).toFixed(3)}s) at ${rate}Hz; ${pcm.length} PCM bytes.`,
  );
  console.log(`WAV SHA-256: ${createHash("sha256").update(wav).digest("hex")}`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
