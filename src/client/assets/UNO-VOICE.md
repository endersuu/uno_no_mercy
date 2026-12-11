# Cartoon UNO voice

`uno-shout.wav` is the selected 0.752-second cartoon “UNO” preview. It contains
18,048 mono PCM16 samples at 24 kHz. `uno-shout-data.ts` embeds those same samples
for Web Audio playback. The WAV SHA-256 is:

```text
b81f005345738ad49e29c749ea0977ba07d3c27045d6538520b68128b22c1ade
```

The sound is locally generated neural speech from **Kokoro v1.0 / Kokoro-82M**,
using its published **`bm_fable`** voice style. The input is the explicit IPA
`ˈuːnoʊ!` (“OO-no”), not three spoken letters. It is a newly generated phrase;
no actor, film, game, or cartoon audio was sampled.

## Sound recipe

- Synthesize on CPU at speed `0.96`, with automatic silence trimming and added
  sentence/clause pauses disabled.
- Remove quiet padding using threshold `max(0.001, peak × 0.006)`, retaining
  14 ms before and 50 ms after the detected speech.
- Apply one gentle, tape-style `1.24×` pitch/speed lift: FFmpeg
  `asetrate=29760,aresample=24000:resampler=soxr:precision=28`. This preserves the
  source's inflection without phase-vocoder processing, separate formant
  treatment, reverb, compression, or layered voices.
- Normalize peak amplitude to `0.78`, use 4 ms edge fades, and append 30 ms of
  silence. The selected take becomes audible at about 11 ms and ends its audible
  tail at about 681 ms (`|sample| > 0.005`).

This replaces the earlier strongly pitch-shifted Flite recording. The game
needs no speech service, network audio fetch, Python, ONNX runtime, or model
weights. Only the small PCM payload is shipped to players.

## Sources and licenses

- [Kokoro-82M model](https://huggingface.co/hexgrad/Kokoro-82M) and
  [upstream project](https://github.com/hexgrad/kokoro): **Apache License 2.0**.
  The published `bm_fable` style is included in the model's voice archive.
- [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx), version `0.6.1`:
  **MIT License**. Its project documents the converted Kokoro model as Apache
  2.0. Model and voice archive used here come from its
  [model-files-v1.1 release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1).
- Full upstream notices are retained in
  [UNO-VOICE-APACHE-2.0.txt](./UNO-VOICE-APACHE-2.0.txt) and
  [UNO-VOICE-MIT.txt](./UNO-VOICE-MIT.txt). Model weights and generator libraries
  are optional development inputs and are not redistributed with the app.

| Input file         | SHA-256                                                            |
| ------------------ | ------------------------------------------------------------------ |
| `kokoro-v1.0.onnx` | `beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a` |
| `voices-v1.0.bin`  | `bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d` |

## Optional developer regeneration

To rebuild the embedded data from the exact selected WAV, without a model or
Python environment:

```sh
node scripts/generate-uno-voice.mjs --source-wav src/client/assets/uno-shout.wav
```

To generate a new take, use an isolated Python 3.12 environment and FFmpeg with
`libsoxr` support. The selected take used FFmpeg 7.1.5 and these Python versions:

```sh
uv --cache-dir /tmp/uno-kokoro/uv-cache venv /tmp/uno-kokoro/.venv
uv --cache-dir /tmp/uno-kokoro/uv-cache pip install --python /tmp/uno-kokoro/.venv/bin/python kokoro-onnx==0.6.1 onnxruntime==1.32.0 numpy==2.5.5 soundfile==0.13.1
```

Download `kokoro-v1.0.onnx` (325.5 MB) and `voices-v1.0.bin` (28.2 MB) from the
release linked above into `/tmp/uno-kokoro`, then run:

```sh
node scripts/generate-uno-voice.mjs --model-dir /tmp/uno-kokoro --python /tmp/uno-kokoro/.venv/bin/python --output-dir /tmp/uno-kokoro/regenerated
```

The generator verifies both model hashes, fixes the voice and processing
recipe, and sets ONNX's seed to `112` for future takes. The selected preview was
selected before that seed was fixed. Neural synthesis and resampling can also
vary slightly across runtime/platform versions, so fresh synthesis is not
claimed to be byte-identical to the selected recording. Use `--source-wav` to
preserve that exact take; compare its SHA-256 above. No generator command
downloads files or installs packages automatically.
