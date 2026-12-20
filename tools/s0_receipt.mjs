#!/usr/bin/env node
// Writes the silent-E2E receipt JSON from env vars set by r36s-talk.sh.
import fs from "node:fs";
const e = process.env;
const gate = JSON.parse(e.GATE_JSON);
const gateAfter = JSON.parse(e.GATE_AFTER_JSON);
const st = JSON.parse(e.STAT_JSON);
const ms = Number(e.SYNTH_MS);
const rtf = ms / 1000 / st.durationSec;
const receipt = {
  schema: "r36s.silent-e2e.v1",
  at: new Date().toISOString(),
  device: "physical R36S ARM64 (ArkOS, aarch64)",
  silent: true,
  speakerOutput: false,
  aplayCalls: 0,
  engine: e.ENGINE,
  brain: e.ENGINE_BRAIN,
  text: e.TEXT,
  g2p: { tool: "/usr/bin/espeak -v en-us -q --ipa", ipa: e.IPA_LINE },
  synthMs: ms,
  wav: st,
  rtf: Number(rtf.toFixed(4)),
  realtimeFactor: Number((1 / rtf).toFixed(1)),
  gatekeeper: gate.gatekeeper,
  gateActionBefore: gate.action,
  gateActionAfter: gateAfter.action,
  thermalBeforeC: { zone0: gate.telemetry.zone0C, zone1: gate.telemetry.zone1C },
  thermalAfterC: { zone0: gateAfter.telemetry.zone0C, zone1: gateAfter.telemetry.zone1C },
  thermalEnvelopeC: 65,
  thermalOk: gateAfter.telemetry.zone0C < 65 && gateAfter.telemetry.zone1C < 65
};
if (e.RECEIPT) fs.writeFileSync(e.RECEIPT, JSON.stringify(receipt, null, 2) + "\n");
process.stdout.write(JSON.stringify(receipt) + "\n");
