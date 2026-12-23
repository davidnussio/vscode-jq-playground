import * as path from "node:path";
import { pipe } from "effect";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type { TextDocument } from "vscode";
import { Position, Range, window, workspace } from "vscode";
import {
  activeTextEditor,
  getConfigurationValue,
  showErrorMessage,
  showWarningMessage,
  withProgress,
} from "../adapters/vscode-adapter";
import { fixErrorCommand } from "../ai/ai-commands";
import { isAiAvailable } from "../ai/ai-service";
import { JQ_QUERY_REGEX } from "../domain/constants";
import { InputResolverService } from "../services/input-resolver-service";
import { JqExecutionService } from "../services/jq-execution-service";
import { OutputRendererService } from "../services/output-renderer-service";
import {
  QueryParserService,
  readEditorVariables,
} from "../services/query-parser-service";

const currentWorkingDirectory = (): string => {
  const cwdActiveFile = pipe(
    Option.fromNullishOr(window.activeTextEditor),
    Option.map((editor) => editor.document.fileName),
    Option.map((fileName) => path.join(fileName, ".."))
  );
  const cwdFirstWorkspace = pipe(
    Option.fromNullishOr(workspace.workspaceFolders),
    Option.map((folder) => folder[0].uri.fsPath),
    Option.getOrElse(() => ".")
  );
  return Option.getOrElse(cwdActiveFile, () => cwdFirstWorkspace);
};

export const findPreviousJqQueryLine = (
  document: TextDocument,
  startLine: number
): Option.Option<number> => {
  let line = startLine;
  while (line >= 0) {
    if (JQ_QUERY_REGEX.test(document.lineAt(line).text)) {
      return Option.some(line);
    }
    line--;
  }
  return Option.none();
};

export const executeJqCommand = (params: {
  document: TextDocument;
  range: Range;
  openResult: "output" | "editor";
}) =>
  Effect.gen(function* () {
    yield* Effect.log("Executing jq command...");

    const queryParser = yield* QueryParserService;
    const inputResolver = yield* InputResolverService;
    const jqExecution = yield* JqExecutionService;
    const renderer = yield* OutputRendererService;

    const cwd = currentWorkingDirectory();

    // Read editor variables (VAR=value lines before jq)
    const variables = readEditorVariables(params.document);

    // Parse the query from the document
    const parsed = yield* queryParser.parse(
      params.document,
      params.range.start.line,
      params.openResult
    );

    yield* Effect.log(`Parsed args: ${JSON.stringify(parsed.args)}`);

    // Resolve input + execute jq (wrapped in progress with cancellation)
    const progressDelay = getConfigurationValue<number>(
      "jqPlayground",
      "progressDelay",
      2
    );
    const { stdout, stderr } = yield* withProgress(
      "Running jq query…",
      Effect.gen(function* () {
        // Resolve input data (with variables for shell command substitution)
        const inputData = yield* inputResolver.resolve(
          params.document,
          parsed.inputLineIndex,
          cwd,
          workspace.textDocuments,
          variables
        );

        // Execute jq
        return yield* jqExecution.run(parsed.args, inputData, { cwd });
      }),
      Duration.seconds(progressDelay)
    ).pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          // Show error in output channel only (no popup)
          yield* renderer.renderError(error.message);

          if (isAiAvailable()) {
            // Single notification with AI fix option
            const action = yield* showErrorMessage(
              `jq error: ${error.message}`,
              "✨ Explain & Fix",
              "Dismiss"
            );

            if (action === "✨ Explain & Fix") {
              yield* fixErrorCommand(parsed.filter, error.message, "");
            }
          } else {
            yield* showErrorMessage(`jq error: ${error.message}`, "Dismiss");
          }

          return yield* Effect.fail(error);
        })
      )
    );

    // Render output
    yield* renderer.renderDebug(stderr);
    yield* renderer.render(stdout, parsed.outputTarget, cwd);
  });

export const queryRunner = (openResult: "output" | "editor") =>
  Effect.fnUntraced(function* () {
    yield* Effect.log(`Running jq query (${openResult})`);
    const editor = activeTextEditor();

    if (Option.isNone(editor)) {
      yield* showWarningMessage("No active text editor found.");
      return;
    }

    const ed = editor.value;
    const jqQueryLine = findPreviousJqQueryLine(
      ed.document,
      ed.selection.start.line
    );

    if (Option.isNone(jqQueryLine)) {
      yield* showWarningMessage(
        "Current line does not contain jq query string"
      );
    } else {
      const line = jqQueryLine.value;
      const range = new Range(
        new Position(line, 0),
        new Position(line, ed.document.lineAt(line).text.length)
      );
      yield* executeJqCommand({
        document: ed.document,
        range,
        openResult,
      });
    }
  });
