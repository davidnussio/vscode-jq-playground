import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import * as vscode from "vscode";
import { VsCodeContext } from "../adapters/vscode-adapter";

import { showOnce } from "./release-notes";

const example = `jq '.users[] | select(.active == true) | .name'
{
  "users": [
    {"name":"Ada","active":true},
    {"name":"Lin","active":false},
    {"name":"Max","active":true}
  ]
}`;

export const tryDebugger = (nested = false) =>
  Effect.gen(function* () {
    const context = yield* VsCodeContext;
    return yield* Effect.promise(async () => {
      const content = nested
        ? readFileSync(
            join(context.extensionPath, "examples", "nested.jqpg"),
            "utf8"
          )
        : example;
      const document = await vscode.workspace.openTextDocument({
        language: "jqpg",
        content,
      });
      await vscode.window.showTextDocument(document);
      await vscode.commands.executeCommand("jqpg.debugQuery", nested ? 1 : 0);
    });
  });

export const whatsNew = Effect.gen(function* () {
  const context = yield* VsCodeContext;
  let panel: vscode.WebviewPanel | undefined;
  context.subscriptions.push(new vscode.Disposable(() => panel?.dispose()));
  const open = () => {
    if (panel) {
      panel.reveal();
      return;
    }
    const root = vscode.Uri.joinPath(
      context.extensionUri,
      "resources",
      "launch"
    );
    const html = readFileSync(join(root.fsPath, "overview.html"), "utf8");
    panel = vscode.window.createWebviewPanel(
      "jqpg.whatsNew",
      "What's New · jq Playground",
      vscode.ViewColumn.Active,
      {
        enableCommandUris: [
          "jqpg.openPlaygroundPanel",
          "jqpg.tryDebugger",
          "jqpg.tryNested",
        ],
        localResourceRoots: [root],
      }
    );
    panel.onDidDispose(() => {
      panel = undefined;
    });
    const { webview } = panel;
    const css = webview.asWebviewUri(vscode.Uri.joinPath(root, "overview.css"));
    webview.html = `<!doctype html><html lang="en"><head>
      <meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource};">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <link rel="stylesheet" href="${css}">
      </head><body>${html}</body></html>`;
  };
  if (context.extensionMode === vscode.ExtensionMode.Production) {
    yield* Effect.tryPromise(() =>
      showOnce(context.globalStorageUri.fsPath, open)
    ).pipe(Effect.catchCause(Effect.logWarning));
  }
  return () => Effect.sync(open);
});
