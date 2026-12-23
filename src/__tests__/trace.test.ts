import { describe, expect, it } from "vitest";
import { buildScopes, rowsForStage } from "../debug/rows";
import { position, trace, traceInput } from "../debug/trace";

describe("bundled jqtrace worker", () => {
  it("maps byte spans across Unicode and line breaks", () => {
    const filter = '."🍏" |\n  .é';
    expect(position(filter, 4, 7, Buffer.byteLength('."🍏"'))).toEqual({
      line: 4,
      character: 12,
    });
    expect(position(filter, 4, 7, Buffer.byteLength(filter))).toEqual({
      line: 5,
      character: 4,
    });
  });
  it("diagnoses the empty stage and follows duplicate outputs by ordinal", async () => {
    const filter = '.[] | select(.active == "true") | .name';
    const input =
      '[{"name":"A","active":true},{"active":false},{"name":"A","active":true}]';
    const result = await trace(process.cwd(), filter, input);
    expect(result.stages.map((s) => s.outputs)).toEqual([3, 0, 0]);
    expect(result.diagnostics[0]).toMatchObject({
      code: "JQT001",
      stage: 1,
      suggestion: { replacement: "true" },
    });
    const fixed = await trace(
      process.cwd(),
      filter.replace('"true"', "true"),
      input
    );
    expect(fixed.output).toEqual(["A", "A"]);
    expect(fixed.stages[1].links.map((link) => link.input)).toEqual([0, 2]);
  });
  it("rejects external sources, invalid filters and oversized inputs", async () => {
    await expect(trace(process.cwd(), ".", "! echo hi")).rejects.toThrow(
      "JSON"
    );
    await expect(trace(process.cwd(), ".[", "null")).rejects.toThrow();
    await expect(
      trace(process.cwd(), ".", " ".repeat(1_048_577))
    ).rejects.toThrow("1 MiB");
  });
});

describe("record inspector", () => {
  it("shows dropped inputs between duplicate emissions and preserves JSON null", async () => {
    const report = await trace(
      process.cwd(),
      ".[] | select(. != false) | ., .",
      "[null,false,null]"
    );
    expect(rowsForStage(report.stages[1])).toEqual([
      { input: 0, output: 0 },
      { input: 1, output: null },
      { input: 2, output: 1 },
    ]);
    expect(rowsForStage(report.stages[2])).toEqual([
      { input: 0, output: 0 },
      { input: 0, output: 1 },
      { input: 1, output: 2 },
      { input: 1, output: 3 },
    ]);
    expect(report.output).toEqual([null, null, null, null]);
  });
  it("distinguishes dropped records from a stage that never received input", async () => {
    const report = await trace(process.cwd(), ".[] | empty | .", "[1,2]");
    expect(rowsForStage(report.stages[1])).toEqual([
      { input: 0, output: null },
      { input: 1, output: null },
    ]);
    expect(rowsForStage(report.stages[2])).toEqual([]);
  });
});
describe("nested debugger", () => {
  it("keeps separate ordinals for repeated inputs, drops and duplicate results", async () => {
    const report = await trace(
      process.cwd(),
      "map(map(select(. > 0) | . * 2))",
      "[[0,2],[2,-1,3]]"
    );
    const [root, outer, inner] = buildScopes(report);
    expect(root.output).toEqual([[[4], [4, 6]]]);
    expect(root.children[0]).toBe(outer.id);
    expect(inner.parent).toEqual({ id: outer.id, stage: 0, kind: "map" });
    expect(inner.entries.map((e) => e.input)).toEqual([0, 0, 1, 1, 1]);
    expect(inner.rows[0].map((r) => r.output)).toEqual([null, 0, 1, null, 2]);
    expect(
      inner.stages[1].links.map((l) => inner.events[l.sample ?? -1].value)
    ).toEqual([4, 4, 6]);
  });
  it("points to the exact nested literal in the complete UTF-8 source", async () => {
    const filter = '."🍏" | map(\n select(.active == "true") | .name\n)';
    const input = '{"🍏":[{"active":true,"name":"Ada"}]}';
    const [root, inner] = buildScopes(
      await trace(process.cwd(), filter, input)
    );
    expect(root.firstIssue).toBe(1);
    expect(inner.firstIssue).toBe(0);
    const fix = inner.diagnostics[0].suggestion;
    if (!fix) {
      throw new Error("Missing nested edit");
    }
    const bytes = Buffer.from(filter);
    expect(bytes.subarray(fix.start, fix.end).toString()).toBe('"true"');
    const corrected =
      bytes.subarray(0, fix.start).toString() +
      fix.replacement +
      bytes.subarray(fix.end).toString();
    expect((await trace(process.cwd(), corrected, input)).output).toEqual([
      ["Ada"],
    ]);
  });
  it("preserves JSON null and distinguishes omitted entries", async () => {
    const input = JSON.stringify(new Array(21).fill(null));
    const [, array, group] = buildScopes(
      await trace(process.cwd(), "[.[] | (. | .)]", input)
    );
    expect(array.parent?.kind).toBe("array");
    expect(group.parent?.kind).toBe("group");
    expect(group.samples[0]).toBeNull();
    expect(group.entries[0].sample).toBe(0);
    expect(group.entries[20].sample).toBeNull();
  });
});

describe("trace input", () => {
  it("keeps JSON Lines order, duplicate records, null and precise numbers", () => {
    expect(traceInput("1\r\n1\n\nnull\n9007199254740993", true)).toBe(
      "[1,1,null,9007199254740993]"
    );
    expect(traceInput("null", false)).toBe("null");
  });
  it("identifies invalid source lines before tracing", () => {
    expect(() => traceInput("1\n\n{", true)).toThrow("line 3");
  });
  it("traces nested maps over JSON Lines", async () => {
    const report = await trace(
      process.cwd(),
      "map(select(.ok) | .id)",
      traceInput('{"ok":true,"id":3}\n{"ok":false}', true)
    );
    expect(report.output).toEqual([[3]]);
    expect(report.nested?.[0].entries).toHaveLength(2);
  });
});
