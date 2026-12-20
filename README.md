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
