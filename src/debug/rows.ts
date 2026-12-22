import type { Report } from "./trace";

export interface Row {
  input: number;
  output: number | null;
}

// Keep every emission, including identical values, and show gaps in the stream.
export function rowsForStage(stage: Report["stages"][number]): Row[] {
  const outputs = Array.from({ length: stage.inputs }, (): number[] => []);
  for (const [index, link] of stage.links.entries()) {
    outputs[link.input].push(index);
  }
  return outputs.flatMap((indices, input): Row[] =>
    indices.length
      ? indices.map((output) => ({ input, output }))
      : [{ input, output: null }]
  );
}
