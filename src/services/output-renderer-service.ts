import * as fs from "node:fs";
import * as path from "node:path";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as vscode from "vscode";
import {
  createOutputChannel,
  openTextDocument,
  showTextDocument,
} from "../adapters/vscode-adapter";
import type { OutputTarget } from "../domain/models";

export class OutputRendererService extends Context.Service<OutputRendererService>()(
  "@jqpg/OutputRendererService",
  {
    make: Effect.gen(function* () {
      const outputChannel = yield* Effect.acquireRelease(
        createOutputChannel("jqpg", "json"),
        (ch) => Effect.sync(() => ch.dispose())
      );
      const debugChannel = yield* Effect.acquireRelease(
        createOutputChannel("jqpg debug", "json"),
        (ch) => Effect.sync(() => ch.dispose())
      );

      const render = Effect.fn("OutputRendererService.render")(function* (
        result: string,
        target: OutputTarget,
        cwd: string
      ) {
        switch (target._tag) {
          case "ConsoleOutput": {
            outputChannel.clear();
            outputChannel.append(result);
            outputChannel.show(true);
            break;
          }
          case "EditorOutput": {
            const doc = yield* openTextDocument({
              content: result,
              language: "json",
            });
            yield* showTextDocument(doc, {
              viewColumn: vscode.ViewColumn.Beside,
            });
            break;
          }
          case "FileOutput": {
            const filePath = path.isAbsolute(target.path)
              ? target.path
              : path.resolve(cwd, target.path);
            yield* Effect.sync(() => fs.writeFileSync(filePath, result));
            yield* Effect.log(`Output written to: ${filePath}`);
            break;
          }
          case "FileAppendOutput": {
            const filePath = path.isAbsolute(target.path)
              ? target.path
              : path.resolve(cwd, target.path);
            yield* Effect.sync(() => fs.appendFileSync(filePath, result));
            yield* Effect.log(`Output appended to: ${filePath}`);
            break;
          }
          default: {
            yield* Effect.log(
              `Unknown output target: ${(target as { _tag: string })._tag}`
            );
            break;
          }
        }
      });

      const renderError = Effect.fn("OutputRendererService.renderError")(
        function* (message: string) {
          yield* Effect.sync(() => {
            outputChannel.clear();
            outputChannel.append(message);
            outputChannel.show(true);
          });
        }
      );

      // Not brought to the front, so that the result stays visible
      const renderDebug = Effect.fn("OutputRendererService.renderDebug")(
        function* (messages: string) {
          yield* Effect.sync(() => {
            debugChannel.clear();
            debugChannel.append(messages);
          });
        }
      );

      return { render, renderError, renderDebug };
    }),
  }
) {
  static readonly layer = Layer.effect(this, this.make);
}
