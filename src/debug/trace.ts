import { join } from "node:path";
import { Worker } from "node:worker_threads";

export interface Span {
  end: number;
  start: number;
}
export interface Report {
  diagnostics: {
    stage: number;
    code: string;
    message: string;
    suggestion?: (Span & { replacement: string }) | null;
  }[];
  events: { value: unknown }[];
  nested?: {
    stage: number;
    kind: "map" | "array" | "group";
    entries: { input: number; sample: number | null }[];
    samples: unknown[];
    trace: Report;
  }[];
  output: unknown[];
  stages: (Span & {
    expression: string;
    inputs: number;
    outputs: number;
    links: { input: number; sample: number | null }[];
  })[];
}

export function trace(
  root: string,
  filter: string,
  input: string
): Promise<Report> {
  return new Promise((resolve, reject) => {
    if (Buffer.byteLength(input) + Buffer.byteLength(filter) > 1_048_576) {
      throw new Error("Debug input and filter must fit in 1 MiB.");
    }
    try {
      JSON.parse(input);
    } catch {
      throw new Error(
        "Expected one JSON value. For newline-delimited records, enable JSON Lines in the playground."
      );
    }

    const worker = new Worker(
      join(root, "resources", "jqtrace", "worker.cjs"),
      { workerData: { filter, input } }
    );
    const timeout = setTimeout(() => {
      reject(
        new Error(
          "Trace exceeded 5 seconds. Try a smaller input or a simpler filter."
        )
      );
      worker.terminate();
    }, 5000);
    worker.once("message", (result: Report | { error: string }) => {
      if ("error" in result) {
        reject(new Error(result.error));
      } else {
        resolve(result);
      }
    });
    worker.once("error", reject);
    worker.once("exit", () => {
      clearTimeout(timeout);
      reject(new Error("jqtrace stopped before returning a trace."));
    });
  });
}

// jqtrace spans count UTF-8 bytes. VS Code columns count UTF-16 units.
export function position(
  filter: string,
  line: number,
  column: number,
  bytes: number
) {
  const parts = Buffer.from(filter).subarray(0, bytes).toString().split("\n");
  return {
    line: line + parts.length - 1,
    character: (parts.length === 1 ? column : 0) + (parts.at(-1)?.length ?? 0),
  };
}

// Wrap the original lines rather than serializing parsed numbers again.
export function traceInput(input: string, lines: boolean) {
  if (!lines) {
    return input;
  }
  const records: string[] = [];
  for (const [index, line] of input.split("\n").entries()) {
    if (!line.trim()) {
      continue;
    }
    try {
      JSON.parse(line);
    } catch {
      throw new Error(`Invalid JSON on line ${index + 1}.`);
    }
    records.push(line.trim());
  }
  return `[${records.join(",")}]`;
}
