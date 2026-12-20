// app.js — r36s-voice page runtime (inlined into index.html by build-app.mjs).
// Depends on globals injected before it: SanoTTS (tiny_voice.js bundle), SanoG2P (g2p.js bundle),
// CFG (piper-phoneme-config.json), BIN_B64 (tiny_f16.bin base64).

const { parse_blob, stream_ids } = SanoTTS;
const { englishToIpa, LEXICON_SIZE } = SanoG2P;

function decodeB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const PRESETS = [
  { label: "System Zero · $35 R36S", text: "Hello from System Zero on the thirty five dollar handheld." },
  { label: "Hello World", text: "Hello world." },
  { label: "Thermal Safe · ALLOW_S0", text: "Thermal safe. Allow System Zero." },
  { label: "Thermal Limit · ABORT", text: "Thermal limit reached. Abort." },
  { label: "Streaming G2P", text: "Streaming synthesis produces the first audio chunk in under fifty milliseconds." },
];

const presetsEl = document.getElementById("presets");
const textInput = document.getElementById("textInput");
const synthBtn = document.getElementById("synthBtn");
const playBtn = document.getElementById("playBtn");
const dlBtn = document.getElementById("dlBtn");
const statsEl = document.getElementById("stats");
const liveRtfEl = document.getElementById("liveRtf");
const firstChunkEl = document.getElementById("firstChunkMs");
const lexSizeEl = document.getElementById("lexSize");
const canvas = document.getElementById("wave");
const ctx = canvas.getContext("2d");

let lastPcm = null, lastWavUrl = null, audioCtx = null, activeSources = [];

const bin = decodeB64(BIN_B64);
const weights = parse_blob(bin);
const phonemeMap = CFG.phoneme_id_map;
document.getElementById("mBytes").textContent = bin.length.toLocaleString() + " B";
if (lexSizeEl) lexSizeEl.textContent = LEXICON_SIZE.toLocaleString();

// Plain English -> stressed en-us Piper phoneme IDs: BOS, phonemes (longest-match so the
// diphthongs aɪ aʊ ɔɪ eɪ oʊ stay single tokens), EOS. Never an interleaved 0 pad token.
function textToIds(text) {
  const ipa = englishToIpa(text);
  const ids = [1];
  for (let i = 0; i < ipa.length; ) {
    const pair = phonemeMap[ipa.slice(i, i + 2)];
    if (pair) { ids.push(...pair); i += 2; continue; }
    const one = phonemeMap[ipa[i]];
    if (one) ids.push(...one);
    i += 1;
  }
  ids.push(2);
  return { ipa, ids };
}

for (const [idx, p] of PRESETS.entries()) {
  const b = document.createElement("button");
  b.className = "pill" + (idx === 0 ? " active" : "");
  b.textContent = p.label;
  b.onclick = () => {
    document.querySelectorAll(".pill").forEach((el) => el.classList.remove("active"));
    b.classList.add("active");
    textInput.value = p.text;
    runSynth();
  };
  presetsEl.appendChild(b);
}

function drawWave(pcm) {
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = "#070707";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#1f2937";
  ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  const step = Math.max(1, Math.floor(pcm.length / W));
  for (let x = 0; x < W; x++) {
    const start = x * step;
    let mn = 1, mx = -1;
    for (let i = 0; i < step && start + i < pcm.length; i++) {
      const v = pcm[start + i];
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    const y1 = (1 - mx) * (H * 0.45) + H * 0.05;
    const y2 = (1 - mn) * (H * 0.45) + H * 0.05;
    ctx.moveTo(x, y1); ctx.lineTo(x, y2);
  }
  ctx.stroke();
}

function encodeWav(pcm) {
  const dataBytes = pcm.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const ws = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  ws(0, "RIFF"); v.setUint32(4, 36 + dataBytes, true); ws(8, "WAVE");
  ws(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 24000, true); v.setUint32(28, 48000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  ws(36, "data"); v.setUint32(40, dataBytes, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return new Blob([buf], { type: "audio/wav" });
}

function fmtMs(ms) { return (ms < 10 ? ms.toFixed(2) : ms.toFixed(1)) + " ms"; }

function renderStats({ ids, samples, dur, firstMs, totalMs, chunks }) {
  if (firstChunkEl) firstChunkEl.textContent = fmtMs(firstMs);
  statsEl.innerHTML =
    "<span><b>" + ids.length + "</b> phoneme IDs (no pad tokens)</span>" +
    "<span>first chunk <b>" + fmtMs(firstMs) + "</b> (4 frames = 42.7 ms audio)</span>" +
    "<span><b>" + samples.toLocaleString() + "</b> samples (<b>" + dur.toFixed(2) + "s</b> @ 24 kHz) in <b>" + chunks + "</b> streamed chunks</span>" +
    "<span>total synth <b>" + totalMs.toFixed(1) + " ms</b> (RTF <b>" + ((totalMs / 1000) / dur).toFixed(3) + "</b>)</span>" +
    "<span><b>0 B</b> network fetches · silent until Play</span>";
}

// Silent-by-default pass: stream_ids() yields the first 4-frame chunk first, we time it, then
// concatenate everything for the waveform + .wav download. Nothing is played here.
function runSynth() {
  const raw = textInput.value.trim() || "Hello world.";
  const { ipa, ids } = textToIds(raw);
  if (ids.length <= 2) {
    statsEl.textContent = "No speakable phonemes in that input.";
    return;
  }
  const t0 = performance.now();
  let firstMs = null, chunks = 0, total = 0;
  const parts = [];
  for (const chunk of stream_ids(weights, ids, { firstChunkFrames: 4, chunkFrames: 128 })) {
    if (firstMs === null) firstMs = performance.now() - t0;
    parts.push(chunk);
    total += chunk.length;
    chunks++;
  }
  const pcm = new Float32Array(total);
  let off = 0;
  for (const p of parts) { pcm.set(p, off); off += p.length; }
  const totalMs = performance.now() - t0;
  lastPcm = pcm;
  drawWave(pcm);
  const dur = pcm.length / 24000;
  liveRtfEl.textContent = (dur / (totalMs / 1000)).toFixed(1) + "× RT";
  if (lastWavUrl) URL.revokeObjectURL(lastWavUrl);
  lastWavUrl = URL.createObjectURL(encodeWav(pcm));
  synthBtn.disabled = false;
  playBtn.disabled = false;
  dlBtn.disabled = false;
  renderStats({ ids, samples: pcm.length, dur, firstMs, totalMs, chunks });
  statsEl.dataset.ipa = ipa;
  statsEl.dataset.firstChunkMs = String(+firstMs.toFixed(2));
  return { ids, ipa, firstMs, totalMs, chunks };
}

function stopPlayback() {
  for (const src of activeSources) { try { src.stop(); } catch (e) {} }
  activeSources = [];
}

// Progressive streaming playback: re-synthesize through stream_ids() and schedule each chunk
// on the AudioContext as it arrives, back-to-back with a running cursor, yielding to the event
// loop between chunks so the first 42.7 ms of audio is audible while the rest renders.
async function playStreaming() {
  const raw = textInput.value.trim() || "Hello world.";
  const { ids } = textToIds(raw);
  if (ids.length <= 2) return;
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
  if (audioCtx.state === "suspended") await audioCtx.resume();
  stopPlayback();
  playBtn.textContent = "Playing…";
  const t0 = performance.now();
  let cursor = audioCtx.currentTime + 0.05;
  let firstMs = null, chunks = 0;
  for (const chunk of stream_ids(weights, ids, { firstChunkFrames: 4, chunkFrames: 128 })) {
    if (firstMs === null) {
      firstMs = performance.now() - t0;
      if (firstChunkEl) firstChunkEl.textContent = fmtMs(firstMs);
      statsEl.dataset.firstChunkMs = String(+firstMs.toFixed(2));
    }
    const ab = audioCtx.createBuffer(1, chunk.length, 24000);
    ab.getChannelData(0).set(chunk);
    const src = audioCtx.createBufferSource();
    src.buffer = ab;
    src.connect(audioCtx.destination);
    src.start(cursor);
    cursor += chunk.length / 24000;
    activeSources.push(src);
    chunks++;
    await new Promise((r) => setTimeout(r, 0));
  }
  playBtn.textContent = "Play Streaming Audio (Opt-in)";
  if (firstMs !== null) {
    statsEl.dataset.playFirstChunkMs = String(+firstMs.toFixed(2));
    statsEl.dataset.playChunks = String(chunks);
  }
}

synthBtn.onclick = runSynth;
textInput.addEventListener("keydown", (e) => { if (e.key === "Enter") runSynth(); });
dlBtn.onclick = () => {
  if (!lastWavUrl) return;
  const a = document.createElement("a");
  a.href = lastWavUrl; a.download = "r36s-voice-24k.wav"; a.click();
};
playBtn.onclick = () => { playStreaming().catch((err) => { statsEl.textContent = "playback error: " + err.message; }); };

// Warm the JIT (durations/controls matrix paths + the G2P rule tables) with a throwaway pass so the
// measured first-chunk latency below is the steady-state number, not a cold-interpreted one.
// This renders 2 phonemes to a Float32Array that is thrown away: nothing is played, nothing is stored.
function warmupEngine() {
  try {
    englishToIpa("warm up the engine.");
    for (const _ of stream_ids(weights, [1, 14, 17, 2], { firstChunkFrames: 4, chunkFrames: 16 })) { /* discarded */ }
  } catch (e) { /* warmup is best-effort */ }
}

warmupEngine();
runSynth();
