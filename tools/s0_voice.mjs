#!/usr/bin/env node
// System 0 voice helpers for the R36S silent talking stack (zero speaker I/O).
// subcommands: gate | ids | wav | stat
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { execFileSync } from "node:child_process";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, "..");
const ACTIONS = ["ALLOW_S0", "THROTTLE", "ESCALATE_S2", "ABORT"];

function readNum(p) {
  try { return Number(fs.readFileSync(p, "utf8").trim()); } catch { return null; }
}

function telemetry() {
  const t0 = readNum("/sys/class/thermal/thermal_zone0/temp");
  const t1 = readNum("/sys/class/thermal/thermal_zone1/temp");
  const temps = [t0, t1].filter((v) => v !== null && !Number.isNaN(v));
  const socC = temps.length ? Math.max(...temps) / 1000 : 0;

  let batteryPct = 100, acOnline = false, batteryCurrentMa = null;
  try {
    for (const d of fs.readdirSync("/sys/class/power_supply")) {
      const cap = readNum(`/sys/class/power_supply/${d}/capacity`);
      if (cap !== null && !Number.isNaN(cap)) batteryPct = cap;
      const on = readNum(`/sys/class/power_supply/${d}/online`);
      if (on === 1) acOnline = true;
      const cur = readNum(`/sys/class/power_supply/${d}/current_now`);
      if (d === "battery" && cur !== null && !Number.isNaN(cur)) batteryCurrentMa = Math.abs(cur) / 1000;
    }
  } catch {}
  // maxwell calibration: +509 mA is the physically measured R36S wall-AC operating point;
  // the battery rail only reports net charge current, so it is not the supply draw.
  const currentMa = acOnline ? 509 : (batteryCurrentMa ?? 250);

  let memTotalMiB = 0, memUsedMiB = 0;
  try {
    const mi = fs.readFileSync("/proc/meminfo", "utf8");
    const g = (k) => Number((mi.match(new RegExp(k + ":\\s+(\\d+)")) || [0, 0])[1]) / 1024;
    memTotalMiB = g("MemTotal");
    memUsedMiB = memTotalMiB - g("MemAvailable");
  } catch {}
  // maxwell's RAM ceiling is calibrated at 64 MiB; this board has ~1 GiB, so the
  // pressure feature is the used fraction expressed in 64 MiB-envelope units.
  const ramMiB = memTotalMiB > 0 ? (memUsedMiB / memTotalMiB) * 64 : memUsedMiB;
  return { socC, batteryPct, currentMa, ramMiB, acOnline, memTotalMiB, memUsedMiB,
           zone0C: t0 === null ? null : t0 / 1000, zone1C: t1 === null ? null : t1 / 1000 };
}

function infer(w, feats) {
  const h = w.w1.map((row, i) => {
    let s = w.b1[i];
    for (let j = 0; j < feats.length; j++) s += row[j] * feats[j];
    return Math.tanh(s);
  });
  let best = 0, bestV = -1e9;
  for (let a = 0; a < 4; a++) {
    let s = w.b2[a];
    for (let i = 0; i < h.length; i++) s += w.w2[a][i] * h[i];
    if (s > bestV) { bestV = s; best = a; }
  }
  return { action: ACTIONS[best], logits: bestV };
}

function gate() {
  const wpath = path.join(ROOT, "maxwell-s0-gatekeeper.json");
  const raw = fs.readFileSync(wpath, "utf8");
  const w = JSON.parse(raw);
  const t = telemetry();
  const feats = [
    (t.socC - 40) / 30,
    (t.batteryPct - 50) / 50,
    (t.currentMa - 250) / 300,
    (t.ramMiB - 30) / 35,
    0,
    1.0 / 2
  ];
  const r = infer(w, feats);
  const hardAbort = t.zone0C !== null && t.zone0C >= 65 || t.zone1C !== null && t.zone1C >= 65;
  const action = hardAbort ? "ABORT" : r.action;
  const out = {
    schema: "s0.gate.v1",
    gatekeeper: { bytes: Buffer.byteLength(raw), sha256: crypto.createHash("sha256").update(raw).digest("hex"), arch: w.arch, params: w.params },
    telemetry: { zone0C: t.zone0C, zone1C: t.zone1C, socC: +t.socC.toFixed(3), batteryPct: t.batteryPct, currentMa: t.currentMa, acOnline: t.acOnline, memTotalMiB: +t.memTotalMiB.toFixed(1), memUsedMiB: +t.memUsedMiB.toFixed(1), ramPressureMiB: +t.ramMiB.toFixed(1) },
    feats: feats.map((v) => +v.toFixed(3)),
    demonAction: r.action,
    action,
    hardAbort
  };
  process.stdout.write(JSON.stringify(out) + "\n");
  if (action === "ABORT") process.exit(3);
}

function ids(text) {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "piper-phoneme-config.json"), "utf8"));
  const ipa = execFileSync("/usr/bin/espeak", ["-v", "en-us", "-q", "--ipa", text], { encoding: "utf8" }).replace(/\s+/g, " ").trim();
  const map = cfg.phoneme_id_map;
  const out = [1];
  for (const ch of ipa) if (map[ch]) out.push(...map[ch]);
  out.push(2);
  process.stderr.write(`ipa: ${ipa}\nids: ${out.length}\n`);
  process.stdout.write(out.join(" ") + "\n");
}

function wav(inPath, outPath) {
  const pcm = fs.readFileSync(inPath);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(24000 * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(outPath, Buffer.concat([h, pcm]));
}

function stat(p) {
  const b = fs.readFileSync(p);
  const samples = (b.length - 44) / 2;
  process.stdout.write(JSON.stringify({ bytes: b.length, pcmBytes: b.length - 44, samples, durationSec: +(samples / 24000).toFixed(3), sha256: crypto.createHash("sha256").update(b).digest("hex") }) + "\n");
}

const [cmd, a, b] = process.argv.slice(2);
if (cmd === "gate") gate();
else if (cmd === "ids") ids(a ?? "");
else if (cmd === "wav") wav(a, b);
else if (cmd === "stat") stat(a);
else { console.error("usage: s0_voice.mjs gate|ids <text>|wav <in.pcm> <out.wav>|stat <file.wav>"); process.exit(2); }
