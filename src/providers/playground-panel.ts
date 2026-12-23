import { Effect } from "effect";
import * as vscode from "vscode";
import { VsCodeContext } from "../adapters/vscode-adapter";
import { html } from "../debug/panel";
import type { Runner } from "../debug/workbench";
import { connect } from "../debug/workbench";
import { JqExecutionService } from "../services/jq-execution-service";

function mount(
  target: vscode.WebviewView | vscode.WebviewPanel,
  context: vscode.ExtensionContext,
  jq: Runner,
  initial?: vscode.Uri
) {
  const root = vscode.Uri.joinPath(
    context.extensionUri,
    "resources",
    "jqtrace"
  );
  const view = target.webview;
  view.options = { enableScripts: true, localResourceRoots: [root] };
  const listener = connect(view, context.extensionPath, jq, initial);
  target.onDidDispose(() => listener.dispose());
  view.html = html(view, root);
}

export const playgroundViewProvider = Effect.gen(function* () {
  const context = yield* VsCodeContext;
  const jq = yield* JqExecutionService;
  return {
    resolveWebviewView(view: vscode.WebviewView) {
      mount(view, context, jq);
    },
  } satisfies vscode.WebviewViewProvider;
});

export const openPlaygroundPanel = (resource?: unknown) =>
  Effect.gen(function* () {
    const context = yield* VsCodeContext;
    const jq = yield* JqExecutionService;
    const panel = vscode.window.createWebviewPanel(
      "jqpgPlayground",
      "jq Playground",
      vscode.ViewColumn.Active,
      { retainContextWhenHidden: true }
    );
    panel.iconPath = vscode.Uri.joinPath(context.extensionUri, "icon.png");
    mount(
      panel,
      context,
      jq,
      resource instanceof vscode.Uri ? resource : undefined
    );
    context.subscriptions.push(panel);
  });
