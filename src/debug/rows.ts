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

// Scope IDs are local to this run. A stage number alone is ambiguous because
// every child restarts at zero. Keep one copy of each trace in the message.
interface Scope extends Omit<Report, "nested"> {
  children: Record<number, number>;
  entries: Report["stages"][number]["links"];
  firstIssue: number | undefined;
  id: number;
  parent: { id: number; stage: number; kind: string } | null;
  rows: Row[][];
  samples: unknown[];
}
export function buildScopes(root: Report) {
  const scopes: Scope[] = [];
  function visit(
    report: Report,
    parent: Scope["parent"],
    link?: NonNullable<Report["nested"]>[number]
  ): number {
    const { nested, ...payload } = report;
    const scope: Scope = {
      ...payload,
      id: scopes.length,
      parent,
      children: {},
      rows: report.stages.map(rowsForStage),
      entries: link?.entries ?? [],
      samples: link?.samples ?? [],
      firstIssue: report.diagnostics[0]?.stage,
    };
    scopes.push(scope);
    for (const child of nested ?? []) {
      const id = visit(
        child.trace,
        { id: scope.id, stage: child.stage, kind: child.kind },
        child
      );
      scope.children[child.stage] = id;
      if (scopes[id].firstIssue !== undefined) {
        scope.firstIssue ??= child.stage;
      }
    }
    return scope.id;
  }
  visit(root, null);
  return scopes;
}
