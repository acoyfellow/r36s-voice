#!/bin/bash
# r36s-talk.sh - System 0 silent offline talking stack for the $35 ARM64 R36S.
#
#   Maxwell S0 thermal gatekeeper (595 B evolved 6-8-4 demon, hard 65C abort)
#     -> brain (r36s-llm-asm, optional) or prompt text
#     -> /usr/bin/espeak -v en-us -q --ipa  (offline G2P)
#     -> snt_tiny (static aarch64 ELF) or speak.mjs (Node v20 fallback)
#     -> silent 24 kHz S16_LE mono WAV in /tmp -> SHA-256 + RTF receipt -> /tmp cleaned.
#
# SAFETY: this script NEVER calls aplay, paplay, mpg123 or any speaker device.
# The WAV is written to /tmp only and removed by the EXIT trap (KEEP_WAV=1 keeps it).
set -uo pipefail

DIR="${R36S_VOICE_DIR:-$HOME/myax/voice}"
OUT="${R36S_TALK_WAV:-/tmp/r36s_talk.wav}"
TMP_PCM="${TMPDIR:-/tmp}/r36s_talk.pcm"
TMP_IDS="${TMPDIR:-/tmp}/r36s_talk.ids"
RECEIPT="${R36S_TALK_RECEIPT:-}"
PROMPT="${1:-Hello from System Zero.}"
KEEP_WAV="${KEEP_WAV:-0}"
USE_BRAIN="${USE_BRAIN:-0}"
N_TOKENS="${N_TOKENS:-16}"

cleanup() {
  rm -f "$TMP_PCM" "$TMP_IDS" "$TMP_PCM.ipa"
  [ "$KEEP_WAV" = "1" ] || rm -f "$OUT"
}
trap cleanup EXIT

# ---- 1. Maxwell S0 gatekeeper + hard 65C thermal guard ----------------------
GATE="$(node "$DIR/tools/s0_voice.mjs" gate)"
GATE_RC=$?
printf '%s\n' "$GATE"
if [ "$GATE_RC" -ne 0 ]; then
  echo "ABORT: Maxwell S0 gatekeeper refused to run (hard 65C envelope or demon ABORT)" >&2
  exit 3
fi

# ---- 2. Brain (r36s-llm-asm) or prompt text ---------------------------------
TEXT="$PROMPT"
ENGINE_BRAIN="prompt-text"
if [ "$USE_BRAIN" = "1" ] && [ -x "$DIR/r36s_llm_bend" ] && [ -f "$DIR/model.r36m" ]; then
  BRAIN_OUT="$("$DIR/r36s_llm_bend" "$DIR/model.r36m" "$PROMPT" "$N_TOKENS" 2>/dev/null | tr -d '\r' | tr '\n' ' ' | sed 's/  */ /g')"
  if [ -n "${BRAIN_OUT// /}" ]; then
    TEXT="$BRAIN_OUT"
    ENGINE_BRAIN="r36s-llm-asm"
  fi
fi
echo "text: $TEXT"

# ---- 3. Offline G2P: espeak en-us -> Piper phoneme ids ----------------------
node "$DIR/tools/s0_voice.mjs" ids "$TEXT" > "$TMP_IDS" 2> "$TMP_PCM.ipa"
IPA="$(head -1 "$TMP_PCM.ipa" | sed 's/^ipa: //')"
echo "$IPA"

# ---- 4. Synthesis (silent, to PCM file only) --------------------------------
SYNTH_MS=""; ENGINE=""; SYNTH_STAT=""
if [ -x "$DIR/snt_tiny_aarch64" ]; then
  ENGINE="snt_tiny_aarch64 (static ELF)"
  SYNTH_STAT="$("$DIR/snt_tiny_aarch64" "$DIR/tiny_f16.bin" < "$TMP_IDS" 2>&1 > "$TMP_PCM")"
  echo "$SYNTH_STAT"
  SYNTH_MS="$(printf '%s' "$SYNTH_STAT" | sed -n 's/.*synth=\([0-9.]*\)ms.*/\1/p')"
else
  ENGINE="speak.mjs (Node v20)"
  SYNTH_MS="$(node -e 'const{spawnSync}=require("node:child_process");const fs=require("node:fs");const t=process.hrtime.bigint();const r=spawnSync(process.execPath,[process.argv[1],process.argv[2]],{maxBuffer:1<<27});const ms=Number(process.hrtime.bigint()-t)/1e6;fs.writeFileSync(process.argv[3],r.stdout);process.stdout.write(ms.toFixed(1))' "$DIR/speak.mjs" "$TEXT" "$TMP_PCM")"
  echo "speak.mjs synth=${SYNTH_MS}ms"
fi

# ---- 5. Silent 24 kHz S16_LE mono WAV in /tmp -------------------------------
node "$DIR/tools/s0_voice.mjs" wav "$TMP_PCM" "$OUT"
STAT="$(node "$DIR/tools/s0_voice.mjs" stat "$OUT")"

echo "wav: $STAT"

# ---- 6. Receipt (SHA-256 + RTF + thermals before/after) ---------------------
GATE_AFTER="$(node "$DIR/tools/s0_voice.mjs" gate 2>/dev/null)"
RECEIPT_OUT="$(GATE_JSON="$GATE" GATE_AFTER_JSON="$GATE_AFTER" STAT_JSON="$STAT" SYNTH_MS="$SYNTH_MS" ENGINE="$ENGINE" ENGINE_BRAIN="$ENGINE_BRAIN" TEXT="$TEXT" IPA_LINE="$IPA" RECEIPT="$RECEIPT" node "$DIR/tools/s0_receipt.mjs")"
if [ -n "$RECEIPT" ]; then echo "receipt: $RECEIPT"; fi
echo "receipt-json: $RECEIPT_OUT"

echo "OK silent pipeline complete (no audio played)"
