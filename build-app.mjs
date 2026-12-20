// build-app.mjs — assemble the self-contained index.html from template.html.
//
//   template.html  (head, Obel Mono @font-face, markup, hardware receipts table, <!--APP--> marker)
// + sano_iife.js   (tiny_voice.js bundle: parse_blob / synthesize_ids / stream_ids / stored_numbers)
// + g2p_iife.js    (g2p.js + lexicon.js bundle: englishToIpa)
// + piper-phoneme-config.json  (phoneme_id_map)
// + tiny_f16.bin   (53,254 B en-hfc-26k weights, base64)
// + app.js         (page runtime)
// -> index.html
//
// Rebuild the bundles first with:
//   bun build synth_entry.js --format=iife --minify --outfile=sano_iife.js
//   bun build g2p_entry.js   --format=iife --minify --outfile=g2p_iife.js
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const template = read("./template.html");
const bundle = read("./sano_iife.js");
const g2pBundle = read("./g2p_iife.js");
const cfg = JSON.parse(read("./piper-phoneme-config.json"));
const binB64 = fs.readFileSync(new URL("./tiny_f16.bin", import.meta.url)).toString("base64");
const app = read("./app.js");

if (!template.includes("<!--APP-->")) throw new Error("template.html is missing the <!--APP--> marker");

const inline = [
  bundle.trim(),
  g2pBundle.trim(),
  `const CFG = ${JSON.stringify(cfg)};`,
  `const BIN_B64 = "${binB64}";`,
  app.trim(),
].join("\n");

// function replacement: a plain string replacement would expand dollar-ampersand / dollar-backtick in the bundles
const html = template.replace("<!--APP-->", () => inline);
fs.writeFileSync(new URL("./index.html", import.meta.url), html);
console.log("built self-contained index.html:", html.length, "bytes");
