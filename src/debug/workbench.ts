import { Effect } from "effect";
import * as vscode from "vscode";
import { builtins } from "../builtins";
import type { JqExecutionService } from "../services/jq-execution-service";
import { pickFile, readSource } from "./files";
import { buildScopes } from "./rows";
import { trace, traceInput } from "./trace";

export type Runner = typeof JqExecutionService.Service;

export function connect(
  view: vscode.Webview,
  root: string,
  jq: Runner,
  initial?: vscode.Uri
) {
  const files = new Map<number, vscode.Uri>();
  let sequence = 0;
  let busy = false;
  const post = (payload: unknown) => view.postMessage(payload);
  async function load(uri: vscode.Uri | undefined) {
    if (!uri) {
      await post({ type: "cancel" });
      return;
    }
    const data = await readSource(uri);
    let id = Array.from(files).find(
      ([, file]) => file.toString() === uri.toString()
    )?.[0];
    if (id === undefined) {
      if (files.size >= 4) {
        throw new Error("Close one of the four files before adding another.");
      }
      id = ++sequence;
      files.set(id, uri);
    }
    await post({ type: "file", id, ...data });
    return;
  }
  async function execute(message: {
    filter: string;
    input: string;
    lines: boolean;
    action: string;
    resume?: unknown;
  }) {
    const { filter, input, lines, action, resume } = message;
    if (
      typeof filter !== "string" ||
      typeof input !== "string" ||
      !filter.trim() ||
      !input.trim()
    ) {
      throw new Error("Enter a jq filter and a JSON value.");
    }
    if (
      action === "trace" &&
      Buffer.byteLength(input) + Buffer.byteLength(filter) > 1_048_576
    ) {
      throw new Error(
        "Trace supports up to 1 MiB. Try Run jq or use a smaller sample."
      );
    }
    if (action === "run") {
      const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? ".";
      const output = await Effect.runPromise(
        jq.execute([filter.startsWith("-") ? ` ${filter}` : filter], input, {
          cwd,
        })
      );
      await post({ type: "output", output });
      return;
    }
    const json = traceInput(input, lines === true);
    const report = await trace(root, filter, json);
    await post({
      type: "trace",
      scopes: buildScopes(report),
      input: json,
      filter,
      resume,
    });
  }
  return view.onDidReceiveMessage(async (message) => {
    const action = message?.action;
    if (action === "remove") {
      files.delete(message.id);
      return;
    }
    if (busy || !["ready", "pick", "reload", "run", "trace"].includes(action)) {
      return;
    }
    busy = true;
    try {
      if (action === "ready") {
        await post({ type: "keywords", words: Object.keys(builtins) });
        if (initial) {
          await load(initial);
        }
        return;
      }
      switch (action) {
        case "pick":
          await load(await pickFile());
          break;
        case "reload":
          await load(files.get(message.id));
          break;
        default:
          await execute(message);
      }
    } catch (error) {
      await post({
        type: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      busy = false;
    }
  });
}
