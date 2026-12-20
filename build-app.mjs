import fs from "node:fs";
const bundle = fs.readFileSync("sano_iife.js", "utf8");
const cfg = fs.readFileSync("piper-phoneme-config.json", "utf8");
const binB64 = fs.readFileSync("tiny_f16.bin").toString("base64");
let html = fs.readFileSync("index.html", "utf8");

// Replace the <script type="module">...</script> block with self-contained inline module
const start = html.indexOf('<script type="module">');
const end = html.indexOf('</script>', start) + '</script>'.length;
const inlineScript = `<script type="module">
${bundle}
const { parse_blob, synthesize_ids, stored_numbers } = globalThis.SanoTTS;
const CFG = ${cfg};
const BIN_B64 = "${binB64}";
function decodeB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const PRESETS = [
  { label: "System Zero · $35 R36S", ipa: "həlˈəʊ fɹɒm sˈɪstəm zˈiəɹəʊ ɒnðə θˈɜːti fˈaɪv dˈɒlə hˈandhɛld" },
  { label: "Hello World", ipa: "həloʊ wɜːld" },
  { label: "Thermal Safe · ALLOW_S0", ipa: "θˈɜːməl sˈeɪf əlˈaʊ sˈɪstəm zˈiəɹəʊ" },
  { label: "Thermal Limit · ABORT", ipa: "θˈɜːməl lˈɪmɪt əbˈɔːt" },
];

const presetsEl = document.getElementById("presets");
const ipaInput = document.getElementById("ipaInput");
const synthBtn = document.getElementById("synthBtn");
const playBtn = document.getElementById("playBtn");
const dlBtn = document.getElementById("dlBtn");
const statsEl = document.getElementById("stats");
const liveRtfEl = document.getElementById("liveRtf");
const canvas = document.getElementById("wave");
const ctx = canvas.getContext("2d");

let lastPcm = null, lastWavUrl = null, audioCtx = null;
const bin = decodeB64(BIN_B64);
const weights = parse_blob(bin);
const phonemeMap = CFG.phoneme_id_map;
document.getElementById("mBytes").textContent = bin.length.toLocaleString() + " B";

for (const [idx, p] of PRESETS.entries()) {
  const b = document.createElement("button");
  b.className = "pill" + (idx === 0 ? " active" : "");
  b.textContent = p.label;
  b.onclick = () => {
    document.querySelectorAll(".pill").forEach((el) => el.classList.remove("active"));
    b.classList.add("active");
    ipaInput.value = p.ipa;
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

function runSynth() {
  const ipa = ipaInput.value.trim();
  const ids = [1];
  for (const ch of ipa) if (phonemeMap[ch]) ids.push(...phonemeMap[ch], 0);
  ids.push(2);
  const t0 = performance.now();
  const pcm = synthesize_ids(weights, ids);
  const ms = performance.now() - t0;
  lastPcm = pcm;
  drawWave(pcm);
  const dur = pcm.length / 24000;
  const speedup = dur / (ms / 1000);
  liveRtfEl.textContent = speedup.toFixed(1) + "× RT";
  if (lastWavUrl) URL.revokeObjectURL(lastWavUrl);
  lastWavUrl = URL.createObjectURL(encodeWav(pcm));
  synthBtn.disabled = false;
  playBtn.disabled = false;
  dlBtn.disabled = false;
  statsEl.innerHTML = "<span><b>" + ids.length + "</b> phoneme IDs</span><span><b>" + pcm.length.toLocaleString() + "</b> samples (<b>" + dur.toFixed(2) + "s</b> @ 24 kHz)</span><span>synth <b>" + ms.toFixed(1) + " ms</b> (RTF <b>" + ((ms / 1000) / dur).toFixed(3) + "</b>)</span><span><b>0 B</b> network fetches · silent until Play</span>";
}

synthBtn.onclick = runSynth;
dlBtn.onclick = () => {
  if (!lastWavUrl) return;
  const a = document.createElement("a");
  a.href = lastWavUrl; a.download = "r36s-voice-24k.wav"; a.click();
};
playBtn.onclick = async () => {
  if (!lastPcm) return;
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
  if (audioCtx.state === "suspended") await audioCtx.resume();
  const ab = audioCtx.createBuffer(1, lastPcm.length, 24000);
  ab.getChannelData(0).set(lastPcm);
  const src = audioCtx.createBufferSource();
  src.buffer = ab; src.connect(audioCtx.destination); src.start();
};

runSynth();
</script>`;

html = html.slice(0, start) + inlineScript + html.slice(end);
fs.writeFileSync("index.html", html);
console.log("built self-contained index.html:", html.length, "bytes");
