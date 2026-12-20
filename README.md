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
