import * as assert from "node:assert/strict";
import * as vscode from "vscode";

suite("jqtrace", () => {
  test("Debug finds the current query, maps spans and clears stale diagnostics", async () => {
    await vscode.extensions.getExtension("davidnussio.vscode-jq-playground")?.activate();
    const document = await vscode.workspace.openTextDocument({
      language: "jqpg",
      content: [
        "jq .", "null",
        `jq '."🍏" | map(`,
        `  select(.active == "true") | .name`,
        `)'`,
        '{"🍏":[{"name":"Ada","active":true}]}',
      ].join("\r\n"),
    });
    const editor = await vscode.window.showTextDocument(document);
    editor.selection = new vscode.Selection(5, 0, 5, 0);
    const warnings = () => vscode.languages.getDiagnostics(document.uri).filter(d => d.source === "jqtrace");
    try {
      await vscode.commands.executeCommand("jqpg.debugQuery");
      const [warning] = warnings();
      assert.equal(warning?.code, "JQT001");
      assert.equal(document.getText(warning.range), 'select(.active == "true")');
      await editor.edit(edit => edit.replace(warning.range, "select(.active)"));
      assert.equal(warnings().length, 0);
    } finally {
      await vscode.window.showTextDocument(document);
      await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
    }
  });
});
