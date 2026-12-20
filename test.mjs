import fs from "node:fs";
import assert from "node:assert/strict";
import { parse_blob, synthesize_ids, stored_numbers } from "./tiny_voice.js";

const bin = new Uint8Array(fs.readFileSync(new URL("./tiny_f16.bin", import.meta.url)));
const cfg = JSON.parse(fs.readFileSync(new URL("./piper-phoneme-config.json", import.meta.url), "utf8"));
assert.equal(bin.length, 53254, "expected exact 53,254 B en-hfc-26k weights");

const w = parse_blob(bin);
assert.equal(stored_numbers(w), 26515, "expected 26,515 stored numbers");

const map = cfg.phoneme_id_map;
const ipa = "həloʊ wɜːld";
const ids = [1];
for (const ch of ipa) if (map[ch]) ids.push(...map[ch], 0);
ids.push(2);

const pcm = synthesize_ids(w, ids);
assert.ok(pcm.length > 24000, `expected >1s of 24kHz PCM, got ${pcm.length}`);
let peak = 0;
for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
assert.ok(peak > 0.05 && peak <= 1.5, `unexpected peak amplitude: ${peak}`);

console.log(JSON.stringify({ ok: true, modelBytes: bin.length, storedNumbers: stored_numbers(w), samples: pcm.length, durationSec: +(pcm.length / 24000).toFixed(3), peak: +peak.toFixed(4) }));
