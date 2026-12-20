#!/usr/bin/env node
// Usage: node speak.mjs "Hello from System Zero" | aplay -D hw:0,0 -f S16_LE -r 24000 -c 1
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { parse_blob, synthesize_ids } from "./tiny_voice.js";

const text = process.argv.slice(2).join(" ") || fs.readFileSync(0, "utf8").trim() || "Hello from System Zero.";
const bin = new Uint8Array(fs.readFileSync(new URL("./tiny_f16.bin", import.meta.url)));
const cfg = JSON.parse(fs.readFileSync(new URL("./piper-phoneme-config.json", import.meta.url), "utf8"));
const ipa = execFileSync("espeak", ["-v", "en-us", "-q", "--ipa", text], { encoding: "utf8" }).replace(/\s+/g, " ").trim();

const map = cfg.phoneme_id_map;
const ids = [1];
for (const ch of ipa) if (map[ch]) ids.push(...map[ch]);
ids.push(2);

const pcm = synthesize_ids(parse_blob(bin), ids);
const out = Buffer.allocUnsafe(pcm.length * 2);
for (let i = 0; i < pcm.length; i++) {
  const v = Math.max(-1, Math.min(1, pcm[i]));
  out.writeInt16LE(Math.round(v * 32767), i * 2);
}
process.stdout.write(out);
