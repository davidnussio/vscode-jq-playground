import { describe, expect, it } from "vitest";
import { position, trace } from "../debug/trace";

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

import { rowsForStage } from "../debug/rows";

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
