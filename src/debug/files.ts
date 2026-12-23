import { basename } from "node:path";
import * as vscode from "vscode";

const jsonFile = /\.(?:json|jsonl|ndjson)$/iu;
const linesFile = /\.(?:jsonl|ndjson)$/iu;

export async function pickFile() {
  type Item = vscode.QuickPickItem & { uri?: vscode.Uri };
  const items: Item[] = [{ label: "$(folder-opened) Browse…" }];
  const seen = new Set<string>();
  function add(uri: vscode.Uri, category: string) {
    if (seen.has(uri.toString())) {
      return;
    }
    seen.add(uri.toString());
    items.push({
      label: basename(uri.path),
      description: `${category} · ${vscode.workspace.asRelativePath(uri)}`,
      uri,
    });
  }
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      if (!(tab.input instanceof vscode.TabInputText)) {
        continue;
      }
      const uri = tab.input.uri;
      const doc = vscode.workspace.textDocuments.find(
        (d) => d.uri.toString() === uri.toString()
      );
      if (jsonFile.test(uri.path) || doc?.languageId === "json") {
        add(uri, doc?.isDirty ? "Unsaved editor" : "Open editor");
      }
    }
  }
  for (const uri of await vscode.workspace.findFiles(
    "**/*.{json,jsonl,ndjson}",
    "**/{node_modules,.git}/**",
    100
  )) {
    add(uri, "Workspace");
  }
  const choice = await vscode.window.showQuickPick(items, {
    placeHolder: "Choose JSON or JSON Lines",
    matchOnDescription: true,
  });
  if (!choice || choice.uri) {
    return choice?.uri;
  }
  const uris = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { JSON: ["json", "jsonl", "ndjson"] },
  });
  return uris?.[0];
}

// The webview gets an opaque index, never permission to request arbitrary paths.
export async function readSource(uri: vscode.Uri) {
  const doc = vscode.workspace.textDocuments.find(
    (d) => d.uri.toString() === uri.toString()
  );
  const limit = 16 * 1_048_576;
  if (!doc && (await vscode.workspace.fs.stat(uri)).size > limit) {
    throw new Error("File exceeds 16 MiB. Choose a smaller JSON sample.");
  }
  const text = doc
    ? doc.getText()
    : new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  if (Buffer.byteLength(text) > limit) {
    throw new Error("Input exceeds 16 MiB. Choose a smaller JSON sample.");
  }
  return {
    name: basename(uri.path),
    label: vscode.workspace.asRelativePath(uri),
    dirty: doc?.isDirty ?? false,
    lines: linesFile.test(uri.path),
    text,
  };
}
