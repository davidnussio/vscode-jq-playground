"use strict";
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { parentPort, workerData } = require("node:worker_threads");

const { filter, input } = workerData;
const options = {
  samples: 20,
  sample_bytes: 524_288,
  max_events: 10_000,
  output_bytes: 1_048_576,
};
// The host validates the JSON. Preserve the original number literals on input.
const request = Buffer.from(
  `{"nested":true,"filter":${JSON.stringify(filter)},"input":${input},"options":${JSON.stringify(options)}}`
);
const wasm = new WebAssembly.Module(
  readFileSync(join(__dirname, "jqtrace.wasm"))
);
const { prepare, memory, execute, response } = new WebAssembly.Instance(
  wasm,
  {}
).exports;
const offset = prepare(request.length);
new Uint8Array(memory.buffer, offset, request.length).set(request);
const length = execute();
// Execution can grow WASM memory, invalidating the request view.
parentPort.postMessage(
  JSON.parse(Buffer.from(memory.buffer, response(), length).toString())
);
