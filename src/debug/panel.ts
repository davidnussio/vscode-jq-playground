import { randomBytes } from "node:crypto";
import { Effect, Option } from "effect";
import * as vscode from "vscode";
import { VsCodeContext } from "../adapters/vscode-adapter";
import { findPreviousJqQueryLine } from "../commands/execute-query";
import { JQ_PREFIX_REGEX } from "../domain/constants";
import { inlineJsonProcessor } from "../services/input-resolver-service";
import { JqExecutionService } from "../services/jq-execution-service";
import { QueryParserService } from "../services/query-parser-service";
import { buildScopes } from "./rows";
import type { Report, Span } from "./trace";
import { position, trace } from "./trace";
import type { Runner } from "./workbench";
import { connect } from "./workbench";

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

export function html(view: vscode.Webview, root: vscode.Uri, linked = false) {
  const nonce = randomBytes(16).toString("hex");
  const style = view.asWebviewUri(vscode.Uri.joinPath(root, "panel.css"));
  const script = view.asWebviewUri(vscode.Uri.joinPath(root, "panel.js"));
  return `<!doctype html><html lang="en"><head><meta charset="UTF-8">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.cspSource}; script-src 'nonce-${nonce}'">
 <link rel="stylesheet" href="${style}"></head><body>
 <div id="work" data-linked="${linked}">
 <section>
  <div class="bar"><h2><b>ƒ</b> jq filter</h2>
  <button id="edit" title="Edit the highlighted step in a draft" hidden>Edit</button>
  <button id="run" title="Run with jq">Run jq</button>
  <button id="trace" title="Trace with jqtrace (Ctrl or Cmd + Enter)">Trace ▶</button></div>
  <pre id="filter" hidden></pre>
  <textarea id="query" aria-label="jq filter" spellcheck="false" rows="2" placeholder=".users[] | .name">.</textarea>
  <div id="suggest" hidden></div>
 </section>
 <section>
  <div class="bar"><h2><b>{ }</b> JSON input</h2>
  <button id="sample">Example</button><button id="pick">Open file…</button>
  <button id="toggle" aria-expanded="true" aria-controls="json">Collapse</button></div>
  <div id="sources"></div>
  <div id="json">
    <textarea id="data" aria-label="JSON input" rows="6" spellcheck="false" placeholder="Paste JSON here"></textarea>
    <div class="bar"><button id="format">Format</button>
    <button id="reload" hidden>Reload</button>
    <label><input id="lines" type="checkbox"> JSON Lines</label></div>
  </div>
  <div id="sourceInfo"></div>
 </section>
 </div>
 <div role="status" id="status"></div>
 <section id="native" hidden><div class="bar"><h2>jq output</h2><button id="copy">Copy</button></div><pre id="stdout"></pre></section>
 <div id="replay" hidden>
 <section>
  <nav class="bar" aria-label="Pipeline navigation"><h2><b>⑂</b> Pipeline</h2>
   <span id="step" aria-live="polite"></span>
   <button id="prev" aria-label="Previous stage" title="Previous stage (←)">←</button>
   <button id="next" aria-label="Next stage" title="Next stage (→)">→</button>
  </nav>
  <div id="scope" hidden><button id="out" title="Step out (Esc)">← Step out</button><span id="crumbs"></span><span id="owner"></span></div>
  <div id="stages"></div>
  <div id="enter" hidden><button id="into"></button><span id="innerCounts"></span><span class="warn" id="issue"></span></div>
 </section>
 <div id="warning" aria-live="polite"></div>
 <section>
  <div class="bar"><h2><b>≡</b> Records</h2><span id="summary"></span></div>
  <div id="hint">Select a row or result to trace a record.</div>
  <div id="trail" hidden><div id="path" aria-label="Record path"></div>
   <button id="parent">Trace input ↑</button><button id="clear">Clear path</button></div>
  <div id="details" hidden><div><small id="origin"></small><pre id="input"></pre></div>
   <div><small id="target"></small><pre id="output"></pre></div></div>
  <div class="row labels"><span>#</span><span>Input</span><span>Output</span></div>
  <div id="records"></div>
  <div id="pages"><button id="earlier">Previous records</button><small id="page"></small><button id="later">More records</button></div>
 </section>
 <section>
  <div class="bar"><h2><b>↳</b> <span id="outputTitle">Final output</span></h2><span id="total"></span></div>
  <div id="results"></div>
 </section>
 <footer>jqtrace · jaq / WebAssembly</footer></div>
 <script nonce="${nonce}" src="${script}"></script></body></html>`;
}

function show(
  root: vscode.Uri,
  context: vscode.ExtensionContext,
  jq: Runner,
  detach: () => void,
  editor: vscode.TextEditor,
  line: number,
  query: ReturnType<typeof source>,
  input: string,
  report: Report,
  resume?: { scope: number; stage: number }
) {
  const { document } = editor;
  const version = document.version;
  const panel = vscode.window.createWebviewPanel(
    "jqpg.trace",
    "jqtrace",
    vscode.ViewColumn.Beside,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [root],
    }
  );
  const connection = connect(panel.webview, context.extensionPath, jq);
  const highlight = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor(
      "editor.findMatchHighlightBackground"
    ),
    border: "1px solid",
    borderColor: new vscode.ThemeColor("focusBorder"),
  });
  const scopes = buildScopes(report);
  const warnings = vscode.languages.createDiagnosticCollection("jqtrace");
  warnings.set(
    document.uri,
    scopes.flatMap((scope) =>
      scope.diagnostics.map((d) => {
        const warning = new vscode.Diagnostic(
          query.range(scope.stages[d.stage]),
          d.message,
          vscode.DiagnosticSeverity.Warning
        );
        warning.code = d.code;
        warning.source = "jqtrace";
        return warning;
      })
    )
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
  const unlink = () => {
    changed.dispose();
    closed.dispose();
    highlight.dispose();
    warnings.dispose();
  };
  panel.onDidDispose(() => {
    connection.dispose();
    unlink();
  });
  const listener = panel.webview.onDidReceiveMessage(async (message) => {
    if (message?.action === "detach") {
      listener.dispose();
      unlink();
      detach();
      panel.title = "jqtrace · Draft";
      return;
    }
    if (document.version !== version || document.isClosed) {
      return;
    }
    if (message?.action === "ready") {
      await panel.webview.postMessage({
        scopes,
        filter: query.filter,
        input,
        resume,
      });
      return;
    }
    const scope = scopes[message?.scope];
    const index = message?.stage;
    if (
      !(
        Number.isInteger(message?.scope) &&
        Number.isInteger(index) &&
        scope?.stages[index]
      )
    ) {
      return;
    }
    if (message.action === "select") {
      const range = query.range(scope.stages[index]);
      editor.setDecorations(highlight, [range]);
      editor.revealRange(
        range,
        vscode.TextEditorRevealType.InCenterIfOutsideViewport
      );
    }
    if (message.action === "fix") {
      const fix = scope.diagnostics.find((d) => d.stage === index)?.suggestion;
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
      await vscode.commands.executeCommand("jqpg.debugQuery", line, {
        scope: scope.id,
        stage: index,
      });
    }
  });
  panel.webview.html = html(panel.webview, root, true);
  return panel;
}

export const debugQuery = Effect.gen(function* () {
  const context = yield* VsCodeContext;
  const parser = yield* QueryParserService;
  const jq = yield* JqExecutionService;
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
  return (requested?: number, resume?: { scope: number; stage: number }) =>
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
        const panel = show(
          root,
          context,
          jq,
          () => {
            if (current === panel) {
              current = undefined;
            }
          },
          editor,
          queryLine,
          query,
          input,
          report,
          resume
        );
        current = panel;
      } catch (error) {
        if (run === generation) {
          vscode.window.showErrorMessage(
            `jqtrace: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    });
});
