import { equal, ok } from "node:assert/strict";
import {
  commands,
  extensions,
  Selection,
  window,
  workspace,
} from "vscode";

const DEBUG_CHANNEL = /^workbench\.action\.output\.show\..*jqpg debug$/;

const waitFor = async <A>(read: () => Promise<A | undefined> | A | undefined) => {
  for (let attempt = 0; attempt < 50; attempt++) {
    const value = await read();
    if (value) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

suite("jq debug output", () => {
  test("shows the messages of debug in the jqpg debug channel (#71)", async () => {
    await extensions
      .getExtension("davidnussio.vscode-jq-playground")
      ?.activate();
    const document = await workspace.openTextDocument({
      language: "jqpg",
      content: [
        "jq '.[] | debug | .bar'",
        '{ "foo": { "bar": true, "baz": false } }',
      ].join("\n"),
    });
    const editor = await window.showTextDocument(document);
    editor.selection = new Selection(0, 0, 0, 0);
    await commands.executeCommand("extension.runQueryOutput");

    const show = await waitFor(async () =>
      (await commands.getCommands()).find((id) => DEBUG_CHANNEL.test(id))
    );
    ok(show, "the jqpg debug channel exists");
    await commands.executeCommand(show);
    const text = await waitFor(() =>
      workspace.textDocuments
        .find(
          ({ uri }) => uri.scheme === "output" && uri.path.includes("jqpg debug")
        )
        ?.getText()
    );
    equal(text, '["DEBUG:",{"bar":true,"baz":false}]\n');
  });
});
