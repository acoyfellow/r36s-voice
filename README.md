# r36s-voice

Offline neural TTS + System 0 HUD for the $35 ARM64 R36S handheld — pairing Ampixa Labs' **53 KB `sanoTTS` (`en-hfc-26k`, MIT C runtime)** with `r36s-llm-asm` (23 KB) for a **~76 KB total offline talking AI**.

## Measured numbers (physical R36S ARM64 + Apple Silicon)

| Runtime | Hardware | Model size | Audio | Synth time | Speed |
|---|---|---:|---:|---:|---:|
| `snt_tiny` (MIT C, `51 KB` bin, `29 KB` RAM arena) | Apple Silicon (`air`) | `53,254 B` | `1.47 s` (24 kHz) | `9.9 ms` | **149× real time** (`RTF 0.0067`) |
| `speak.mjs` (pure JS, Node v20, `/usr/bin/espeak` G2P) | **Physical $35 R36S ARM64** | `53,254 B` | `6.336 s` (24 kHz) | `2,792.5 ms` | **2.27× real time** (`RTF 0.441`) |

## Usage

### 1. Zero-install Node v20 on R36S (uses built-in `/usr/bin/espeak` + `/usr/bin/aplay`)
```sh
# Silent WAV test:
node speak.mjs "Hello from System Zero" > /tmp/out.wav

# Speak via R36S ALSA speaker:
node speak.mjs "Hello from System Zero" | aplay -D hw:0,0 -f S16_LE -r 24000 -c 1

# Pair with r36s-llm-asm:
./r36s-llm-asm "Say hello" | node speak.mjs | aplay -D hw:0,0 -f S16_LE -r 24000 -c 1
```

### 2. Static Linux `aarch64` MIT C binary (~51 KB, ~29 KB RAM)
```sh
bash build-aarch64.sh   # uses Docker linux/arm64 alpine:3.21
```

## License
`snt_tiny.c`, `snt_tiny.h`, `snt_tiny_cli.c`, and `speak.mjs` are MIT (per Ampixa Labs' `LICENSE.MIT` split). Calling `/usr/bin/espeak` as an external OS process keeps the binary permissively licensed.

## Silent end-to-end proof (physical R36S, zero speaker output)

`r36s-talk.sh` wires: **595 B Maxwell S0 gatekeeper** (evolved 6-8-4 demon, hard 65 °C abort) -> brain or prompt text -> `/usr/bin/espeak -v en-us -q --ipa` -> `snt_tiny_aarch64` (static ELF) or `speak.mjs` -> 24 kHz S16_LE WAV in `/tmp` -> SHA-256 + RTF receipt -> `/tmp` cleaned on EXIT. It never calls `aplay`.

| Metric | Value (physical R36S ARM64, 2026-12-20) |
|---|---|
| Engine | `snt_tiny_aarch64` static ELF, 91,080 B (zig cc `aarch64-linux-musl`, stripped) |
| Text | `Hello from System Zero` -> `həlˈoʊ fɹʌm sˈɪstəm zˈiəɹoʊ` (29 ids) |
| WAV | 92,204 B (1.92 s @ 24 kHz S16_LE mono) |
| SHA-256 | `4f385c7a7eb5d9dabc7236580a36bc5b1856390ca42d4a1784aee003d4ec5d99` |
| Synth | 151.0 ms, RTF 0.0786 (12.7x realtime), 30,240 B arena |
| Thermals | 55.00/55.45 °C before -> 58.64/56.36 °C after (65 °C envelope) |
| Speaker | 0 aplay calls, `/tmp` cleaned |

Receipt: `receipts/r36s-silent-e2e.json`. Brain (`r36s_llm_bend` + `smollm2-135m`) is optional (`USE_BRAIN=1`): it ran 8 tokens in 0.50 s (18.2 tok/s) but pushed `thermal_zone0` to 65.77 °C, above the envelope, so it is off by default.

Cross-compile: `zig cc -target aarch64-linux-musl -O3 -static -s` on machine `work` (zig 0.16.0). The static ELF is 91,080 B, not ~51 KB.

## Browser page: offline English G2P + streaming playback (`index.html`)

`https://spore.customer0.dev/apps/acoyfellow/r36s-voice/` is a single self-contained `index.html`
(Obel Mono inlined, Spore + GitHub buttons, verified hardware receipts table). Everything runs
locally: 0 B of network fetches after the page loads, and the page stays **silent until you click Play**.

| Piece | File | Notes |
|---|---|---|
| Offline G2P | `g2p.js` + `lexicon.js` | 2,290-word CMUdict lexicon (frequency-ordered) + English rule engine (digraphs, magic-e, vowel+r, suffix-aware stress, number reading). Plain English -> stressed en-us IPA in espeak's en-us phoneme set. |
| Phoneme IDs | `app.js` | Longest-match tokenizer: BOS 1, phonemes (diphthongs `aɪ aʊ ɔɪ eɪ oʊ` stay single tokens), EOS 2. **No interleaved 0 pad tokens.** |
| Streaming | `tiny_voice.js` `stream_ids()` | 4-frame first chunk = 768 samples = 42.7 ms of audio, then doubling up to 128-frame chunks. Measured in-page and shown in the stats bar + the `First PCM Chunk` card. |
| Playback | `app.js` `playStreaming()` | Each yielded chunk is scheduled on a 24 kHz `AudioContext` with `AudioBufferSourceNode` against a running cursor, yielding to the event loop between chunks so chunk 1 is audible while the rest renders. |

Rebuild (bundles are checked in, so this is only needed after editing `g2p.js`, `tiny_voice.js`, `app.js` or `template.html`):

```sh
bun build synth_entry.js --format=iife --minify --outfile=sano_iife.js
bun build g2p_entry.js   --format=iife --minify --outfile=g2p_iife.js
python3 tools/gen-lexicon.py   # only if you want to regenerate lexicon.js (needs /tmp/cmudict.dict + /tmp/topwords.txt)
node build-app.mjs             # template.html + bundles + config + weights + app.js -> index.html
node test.mjs                  # model integrity + G2P + no pad tokens + <50 ms first chunk
```

Measured on machine `work` (Node v26, Apple Silicon) and headless Chrome:

| Metric | Value |
|---|---|
| Lexicon | 2,290 words (CMUdict-derived, hand-checked overrides) |
| `Hello world.` | `həlˈoʊ wˈɜːld` -> 16 phoneme IDs, 0 pad tokens |
| First 4-frame chunk | **20.4 ms** in Chrome (`First PCM Chunk` card), 5.0 ms warm in Node |
| Full 3.62 s sentence | 46.7 ms total, 7 streamed chunks, RTF 0.013 (77x RT) |
| Streaming playback | 7 `AudioBufferSourceNode` chunks scheduled back-to-back, first chunk at 5.4 ms warm |
