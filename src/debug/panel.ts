import { randomBytes } from "node:crypto";
import { Effect, Option } from "effect";
import * as vscode from "vscode";
import { VsCodeContext } from "../adapters/vscode-adapter";
import { findPreviousJqQueryLine } from "../commands/execute-query";
import { JQ_PREFIX_REGEX } from "../domain/constants";
import { inlineJsonProcessor } from "../services/input-resolver-service";
import { QueryParserService } from "../services/query-parser-service";
import { rowsForStage } from "./rows";
import { position, type Report, type Span, trace } from "./trace";

function source(
  document: vscode.TextDocument,
  line: number,
  inputLine: number
) {
  const first = document.lineAt(line).text;
  const prefix = first.match(JQ_PREFIX_REGEX)?.[0];
  if (!prefix || inputLine <= line || inputLine >= document.lineCount) {
    throw new Error("Expected jq FILTER followed by inline JSON.");
  }
  const raw = document
    .getText(new vscode.Range(line, prefix.length, inputLine, 0))
    .trimEnd()
    .replaceAll("\r\n", "\n");
  const quoted = raw.startsWith("'");
  if (quoted && !raw.endsWith("'")) {
    throw new Error("Close the single-quoted filter before the JSON input.");
  }
  const filter = quoted ? raw.slice(1, -1) : raw;
  const point = (bytes: number) => {
    const p = position(filter, line, prefix.length + Number(quoted), bytes);
    return new vscode.Position(p.line, p.character);
  };
  return {
    filter,
    range: (span: Span) => new vscode.Range(point(span.start), point(span.end)),
  };
}

function html(view: vscode.Webview, root: vscode.Uri) {
  const nonce = randomBytes(16).toString("hex");
  const style = view.asWebviewUri(vscode.Uri.joinPath(root, "panel.css"));
  const script = view.asWebviewUri(vscode.Uri.joinPath(root, "panel.js"));
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.cspSource}; script-src 'nonce-${nonce}'">
 <link rel="stylesheet" href="${style}"></head><body>
 <header>JQTRACE · jaq / WASM <span id="total"></span></header>
 <nav aria-label="Pipeline navigation"><h2>Pipeline</h2><button id="prev">← Back</button>
 <span id="step" aria-live="polite"></span><button id="next">Next →</button></nav>
 <div id="stages"></div><aside id="warning"></aside>
 <section><h2>Final output</h2><small id="hint"></small></section><div id="results"></div>
 <div id="trail" hidden><small>Record path · Step and output</small><div id="path"></div></div>
 <section><h2 id="summary"></h2><button id="parent">Trace input ↑</button></section>
 <div id="records"></div>
 <div id="pages"><button id="earlier">Previous records</button><small id="page"></small><button id="later">More records</button></div>
 <div id="details"><div><small id="origin"></small><pre id="input"></pre></div>
 <div><small id="target"></small><pre id="output"></pre></div></div>
 <script nonce="${nonce}" src="${script}"></script></body></html>`;
}

function show(
  root: vscode.Uri,
  editor: vscode.TextEditor,
  line: number,
  query: ReturnType<typeof source>,
  input: string,
  report: Report,
  initialStage?: number
) {
  const { document } = editor;
  const version = document.version;
  const panel = vscode.window.createWebviewPanel(
    "jqpg.trace",
    "jqtrace",
    vscode.ViewColumn.Beside,
    { enableScripts: true, localResourceRoots: [root] }
  );
  const highlight = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor(
      "editor.findMatchHighlightBackground"
    ),
    border: "1px solid",
    borderColor: new vscode.ThemeColor("focusBorder"),
  });
  const warnings = vscode.languages.createDiagnosticCollection("jqtrace");
  warnings.set(
    document.uri,
    report.diagnostics.map((d) => {
      const warning = new vscode.Diagnostic(
        query.range(report.stages[d.stage]),
        d.message,
        vscode.DiagnosticSeverity.Warning
      );
      warning.code = d.code;
      warning.source = "jqtrace";
      return warning;
    })
  );
  const changed = vscode.workspace.onDidChangeTextDocument((event) => {
    if (event.document === document && document.version !== version) {
      panel.dispose();
    }
  });
  const closed = vscode.workspace.onDidCloseTextDocument((doc) => {
    if (doc === document) {
      panel.dispose();
    }
  });
  panel.onDidDispose(() => {
    changed.dispose();
    closed.dispose();
    highlight.dispose();
    warnings.dispose();
  });
  panel.webview.onDidReceiveMessage(async (message) => {
    if (document.version !== version || document.isClosed) {
      return;
    }
    if (message?.action === "ready") {
      await panel.webview.postMessage({
        report,
        input,
        rows: report.stages.map(rowsForStage),
        initialStage,
      });
      return;
    }
    const index = message?.stage;
    if (!(Number.isInteger(index) && report.stages[index])) {
      return;
    }
    if (message.action === "select") {
      const range = query.range(report.stages[index]);
      editor.setDecorations(highlight, [range]);
      editor.revealRange(
        range,
        vscode.TextEditorRevealType.InCenterIfOutsideViewport
      );
    }
    if (message.action === "fix") {
      const fix = report.diagnostics.find((d) => d.stage === index)?.suggestion;
      if (!fix) {
        return;
      }
      const applied = await editor.edit((edit) =>
        edit.replace(query.range(fix), fix.replacement)
      );
      if (!applied) {
        vscode.window.showWarningMessage(
          "Could not edit this query. Run Debug again."
        );
        return;
      }
      await vscode.window.showTextDocument(document, editor.viewColumn);
      await vscode.commands.executeCommand("jqpg.debugQuery", line, index);
    }
  });
  panel.webview.html = html(panel.webview, root);
  return panel;
}

export const debugQuery = Effect.gen(function* () {
  const context = yield* VsCodeContext;
  const parser = yield* QueryParserService;
  const root = vscode.Uri.joinPath(
    context.extensionUri,
    "resources",
    "jqtrace"
  );
  async function runQuery(
    document: vscode.TextDocument,
    line: number | undefined
  ) {
    if (line === undefined || !Number.isInteger(line)) {
      throw new Error("Place the cursor in a jq query.");
    }
    const parsed = await Effect.runPromise(
      parser.parse(document, line, "editor")
    );
    if (
      parsed.args.length !== 1 ||
      parsed.outputTarget._tag !== "EditorOutput"
    ) {
      throw new Error(
        "Debug supports filters without flags or output redirects."
      );
    }
    const query = source(document, line, parsed.inputLineIndex);
    const input = await Effect.runPromise(
      inlineJsonProcessor(
        document,
        parsed.inputLineIndex,
        document.lineAt(parsed.inputLineIndex).text
      )
    );
    const report = await trace(context.extensionPath, query.filter, input);
    return { query, input, report, line };
  }
  let current: vscode.WebviewPanel | undefined;
  let generation = 0;
  context.subscriptions.push(new vscode.Disposable(() => current?.dispose()));
  return (requested?: number, initialStage?: number) =>
    Effect.promise(async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        return;
      }
      const { document } = editor;
      const line =
        requested ??
        Option.getOrUndefined(
          findPreviousJqQueryLine(document, editor.selection.active.line)
        );
      const version = document.version;
      const run = ++generation;
      try {
        const {
          query,
          input,
          report,
          line: queryLine,
        } = await runQuery(document, line);
        if (
          run !== generation ||
          document.version !== version ||
          document.isClosed
        ) {
          return;
        }
        current?.dispose();
        current = show(
          root,
          editor,
          queryLine,
          query,
          input,
          report,
          initialStage
        );
      } catch (error) {
        if (run === generation) {
          vscode.window.showErrorMessage(
            `jqtrace: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    });
});
