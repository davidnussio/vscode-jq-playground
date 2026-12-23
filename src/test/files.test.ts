import * as assert from "node:assert/strict";
import * as vscode from "vscode";
import { readSource } from "../debug/files";

suite("Playground file snapshots", () => {
  test("Reload reads unsaved changes without mutating earlier snapshots", async () => {
    const doc = await vscode.workspace.openTextDocument({
      language: "json",
      content: '{"name":"Ada"}',
    });
    const editor = await vscode.window.showTextDocument(doc);
    try {
      const first = await readSource(doc.uri);
      await editor.edit((edit) => edit.replace(new vscode.Range(0, 9, 0, 12), "Max"));
      const second = await readSource(doc.uri);
      assert.equal(first.text, '{"name":"Ada"}');
      assert.equal(second.text, '{"name":"Max"}');
      assert.equal(second.dirty, true);
      assert.equal(second.lines, false);
    } finally {
      await vscode.window.showTextDocument(doc);
      await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    }
  });
});
