// test.mjs — r36s-voice proof: model integrity, offline English G2P, no pad tokens, <50 ms first chunk.
import fs from "node:fs";
import assert from "node:assert/strict";
import { parse_blob, synthesize_ids, stream_ids, stored_numbers } from "./tiny_voice.js";
import { englishToIpa, wordToIpa, LEXICON_SIZE } from "./g2p.js";

const bin = new Uint8Array(fs.readFileSync(new URL("./tiny_f16.bin", import.meta.url)));
const cfg = JSON.parse(fs.readFileSync(new URL("./piper-phoneme-config.json", import.meta.url), "utf8"));
assert.equal(bin.length, 53254, "expected exact 53,254 B en-hfc-26k weights");

const w = parse_blob(bin);
assert.equal(stored_numbers(w), 26515, "expected 26,515 stored numbers");

const map = cfg.phoneme_id_map;

// --- phoneme IDs: BOS, longest-match phonemes, EOS — never an interleaved 0 pad token -------
function textToIds(text) {
  const ipa = englishToIpa(text);
  const ids = [1];
  for (let i = 0; i < ipa.length; ) {
    const pair = map[ipa.slice(i, i + 2)];
    if (pair) { ids.push(...pair); i += 2; continue; }
    const one = map[ipa[i]];
    if (one) ids.push(...one);
    i += 1;
  }
  ids.push(2);
  return { ipa, ids };
}

// --- 1. offline English G2P ------------------------------------------------------------------
assert.ok(LEXICON_SIZE >= 500, `expected a 500+ word lexicon, got ${LEXICON_SIZE}`);
assert.equal(wordToIpa("hello"), "həlˈoʊ");
assert.equal(wordToIpa("world"), "wˈɜːld");
const g2pCases = [
  "Hello from System Zero on the thirty five dollar handheld.",
  "The quick brown fox jumps over the lazy dog.",
  "Streaming synthesis produces the first chunk in under fifty milliseconds.",
  "Zephyr and the judge played a xylophone.",
  "Numbers like 1999 and 42 are spoken correctly.",
];
const g2pOut = [];
for (const text of g2pCases) {
  const ipa = englishToIpa(text);
  assert.ok(ipa.length > 0, `empty IPA for: ${text}`);
  assert.ok(!/[A-Za-z]/.test(ipa.replace(/[a-z]/g, "")), `IPA still holds Latin letters: ${ipa}`);
  // every character the G2P emits must be speakable by the model
  for (const ch of ipa) assert.ok(map[ch], `G2P emitted unmapped phoneme ${JSON.stringify(ch)} in ${ipa}`);
  g2pOut.push({ text, ipa });
}
// stress marks present on every multi-syllable sentence
for (const { ipa } of g2pOut) assert.ok(ipa.includes("ˈ"), `no primary stress in: ${ipa}`);

// --- 2. phoneme IDs: no 0 pad tokens, diphthongs stay single tokens -------------------------
const { ipa: helloIpa, ids: helloIds } = textToIds("Hello world.");
assert.equal(helloIds[0], 1, "expected BOS id 1");
assert.equal(helloIds[helloIds.length - 1], 2, "expected EOS id 2");
assert.ok(!helloIds.slice(1, -1).includes(0), "interleaved 0 pad tokens are forbidden");
const hasDiphthongToken = Object.entries(map).some(([k, v]) => k.length === 2 && v.length === 1 && helloIds.includes(v[0]));
assert.ok(hasDiphthongToken, "expected at least one multi-codepoint diphthong phoneme ID");

// --- 3. silent full synth + amplitude sanity ------------------------------------------------
const full = synthesize_ids(w, helloIds);
assert.ok(full.length > 12000, `expected >0.5s of 24kHz PCM, got ${full.length}`);
let peak = 0;
for (let i = 0; i < full.length; i++) peak = Math.max(peak, Math.abs(full[i]));
assert.ok(peak > 0.05 && peak <= 1.5, `unexpected peak amplitude: ${peak}`);

// --- 4. streaming: first 4-frame chunk in <50 ms, chunks concatenate to the full synth -------
const sentence = "Streaming synthesis produces the first chunk in under fifty milliseconds.";
const { ids: streamSentenceIds } = textToIds(sentence);
const trials = [];
let streamPcm = null, chunkSizes = [];
for (let t = 0; t < 3; t++) {
  const t0 = performance.now();
  let firstMs = null, total = 0;
  const parts = [];
  chunkSizes = [];
  for (const chunk of stream_ids(w, streamSentenceIds, { firstChunkFrames: 4, chunkFrames: 128 })) {
    if (firstMs === null) firstMs = performance.now() - t0;
    parts.push(chunk);
    chunkSizes.push(chunk.length);
    total += chunk.length;
  }
  const pcm = new Float32Array(total);
  let off = 0;
  for (const p of parts) { pcm.set(p, off); off += p.length; }
  streamPcm = pcm;
  trials.push(+(performance.now() - t0).toFixed(2));
  assert.ok(firstMs !== null, "stream_ids yielded no chunk");
  if (t === 2) {
    const best = Math.min(...trials);
    assert.ok(firstMs < 50, `first chunk took ${firstMs.toFixed(2)} ms, expected <50 ms`);
    console.log(JSON.stringify({ firstChunkMs: +firstMs.toFixed(2), trialTotalMs: trials }));
  }
}
assert.equal(chunkSizes[0], 768, "first chunk should be 4 frames = 768 samples (42.7 ms @ 24 kHz)");
assert.ok(chunkSizes.length >= 2, "expected a progressive multi-chunk stream");
const fullSentence = synthesize_ids(w, streamSentenceIds);
assert.equal(streamPcm.length, fullSentence.length, "streamed length must equal synthesize_ids length");
let maxDiff = 0;
for (let i = 0; i < fullSentence.length; i++) maxDiff = Math.max(maxDiff, Math.abs(streamPcm[i] - fullSentence[i]));
assert.ok(maxDiff < 1e-4, `streamed PCM drifted from synthesize_ids by ${maxDiff}`);

// --- 5. built page carries the streaming + G2P code and no stale pad-token path ---------------
const html = fs.readFileSync(new URL("./index.html", import.meta.url), "utf8");
assert.ok(html.includes("stream_ids"), "index.html must use stream_ids()");
assert.ok(html.includes("englishToIpa"), "index.html must use the offline G2P");
assert.ok(html.includes("firstChunkMs"), "index.html must display first-chunk latency");
assert.ok(!html.includes('"hello":"həlˈoʊ","world":"wˈɜːld","from"'), "stale 70-word lexicon still in index.html");
assert.ok(!/\.push\(\.\.\.phonemeMap\[ch\], 0\)/.test(html), "stale interleaved-0 pad token code in index.html");
assert.ok(html.includes("Obel Mono") && html.includes("spore.customer0.dev/acoyfellow/r36s-voice") && html.includes("github.com/acoyfellow/r36s-voice"), "page chrome (font / Spore / GitHub buttons) missing");

console.log(JSON.stringify({
  ok: true,
  modelBytes: bin.length,
  storedNumbers: stored_numbers(w),
  lexiconWords: LEXICON_SIZE,
  helloIpa,
  phonemeIds: helloIds.length,
  padTokens: 0,
  samples: full.length,
  durationSec: +(full.length / 24000).toFixed(3),
  peak: +peak.toFixed(4),
  streamChunks: chunkSizes.length,
  streamFirstChunkSamples: chunkSizes[0],
  streamedSamples: streamPcm.length,
  streamMaxDiff: +maxDiff.toExponential(2),
  g2p: g2pOut,
}));
