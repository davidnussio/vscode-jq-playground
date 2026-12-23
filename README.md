# jq Playground for VS Code

> An interactive jq notebook inside your editor. Write filters, pick your data source, see results instantly.

[![Version](https://img.shields.io/visual-studio-marketplace/v/davidnussio.vscode-jq-playground)](https://marketplace.visualstudio.com/items?itemName=davidnussio.vscode-jq-playground)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/davidnussio.vscode-jq-playground)](https://marketplace.visualstudio.com/items?itemName=davidnussio.vscode-jq-playground)
[![GitHub Issues](https://img.shields.io/github/issues/davidnussio/vscode-jq-playground)](https://github.com/davidnussio/vscode-jq-playground/issues)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![General demo](https://raw.githubusercontent.com/davidnussio/vscode-jq-playground/master/images/general-demo.gif)

---

## What’s New in 6.2

Write filters, run jq and trace your data in the [same panel](#filter-and-trace-panel). Right-click a JSON file in Explorer and choose **Open in jq Playground**.

The walkthrough opens once per VS Code profile on first activation of this release, including new installs. Reopen it from the Command Palette with **JQPG: What's New**. Try the sample filter or step into a nested map. For a keyboard-driven JSON explorer, try [lazyjq](https://github.com/davidnussio/lazyjq).

## Debug a query (preview)

Open [debug.jqpg](examples/debug.jqpg) and click **Debug** above the query, or run **JQPG: Debug Query** with the cursor in its input block.

```jq
jq '.users[] | select(.active == "true") | .name'
{"users":[{"name":"Ada","active":true},{"name":"Lin","active":false},{"name":"Max","active":true}]}
```

The debugger opens on the step where three records become zero. Inspect the input, then click **Apply fix** to edit the filter. The same step now shows Ada and Max passing and Lin marked **Dropped**. Click **"Max"** in **Final output** and press **←** twice to trace it to the third source record. Use **→** to follow it forward again. The record path lists each step and its output number. It stops at **Dropped**. For one-to-many steps, it follows the first output until you choose another. The inspector shows eight rows per page. For results beyond the first eight, select the last step and page through its records. Editing the document closes its trace.

Open [nested.jqpg](examples/nested.jqpg) and click **Debug** on the orders query. Select a stage marked ↘ and click **Step into map**. Inspect the cancelled order B202 or select Pen in **Inner emissions** and follow it back to C303. **Step out** or Escape restores the parent selection. The second example shows how **Apply fix** returns to the corrected inner step.

The debugger records up to eight levels of standalone `map(f)`, array constructors and grouped pipelines in a single run. Each view combines invocations in execution order. Selecting a row shows the parent input number. Pipelines embedded in arbitrary expressions, predicates and ungrouped bindings can remain opaque. Entries and emissions share the event budget.

Debug uses [jqtrace](https://github.com/davidnussio/jqtrace) with jaq in a local WASM worker. Regular runs still use jq. Results can differ, including numeric precision in the preview. Use small, trusted filters with one inline JSON value. Flags, redirects, external inputs and streams are unsupported. Limits include 1 MiB for filter plus input, 10,000 emissions, 1 MiB of final output and a five-second timeout. Intermediate values are sampled (20 per step, 512 KiB total). Links survive missing samples.

The preview bundles jqtrace [`736c601`](https://github.com/davidnussio/jqtrace/commit/736c601ff62ba80871052e1038219ada3bc478c6) (WASM SHA-256 `0d8b15c7f94c5224a2c1326ff4109c70323469d186f520d714abb6a919be8bb5`). To rebuild with a nested-capable checkout of jqtrace, run `cargo build --locked --release --target wasm32-unknown-unknown --lib` and copy `target/wasm32-unknown-unknown/release/jqtrace.wasm` and `LICENSE` to `resources/jqtrace/`.

## Features

- **Notebook-style editing** — multiple jq filters in a single `.jqpg` file, each with its own data source
- **Zero config** — auto-detects your system `jq`; can download it for you if missing
- **Rich data inputs** — inline JSON, local files, workspace buffers, URLs, shell commands
- **Smart autocomplete** — IntelliSense powered by the official jq builtins, with docs and examples
- **Output flexibility** — results to the output console, a side editor, or redirected to a file
- **Variables** — define `KEY=value` lines and reference `$KEY` in filters and commands
- **Multiline filters** — write complex queries across multiple lines using quotes
- **Syntax highlighting** — full TextMate grammar for jq and embedded JSON
- **AI-powered assistance** — explain, fix, and generate jq filters with GitHub Copilot integration
- **Structured error handling** — clear, actionable error messages with optional AI-powered fix suggestions
- **Chat participant** — ask `@jq` in the Copilot chat for jq help, filter writing, and debugging
- **Filter panel** — a dedicated webview panel to pick JSON files, write filters, and see results side by side

---

## Quick start

1. Install the extension from the [Marketplace](https://marketplace.visualstudio.com/items?itemName=davidnussio.vscode-jq-playground)
2. Create a file with the `.jqpg` extension
3. Write a filter and press `Cmd+Enter` (macOS) / `Ctrl+Enter` (Windows/Linux)

```jq
jq '.name'
{"name": "Ada Lovelace", "year": 1815}
```

The result appears in the output panel. Use `Shift+Enter` to open it in a side editor instead.

Messages from jq's `debug` go to a separate **jqpg debug** channel in the output panel.

---

## Data sources

Each filter block can pull data from a different source.

**Inline JSON**

```jq
jq '[.[] | select(.active)]'
[{"id": 1, "active": true}, {"id": 2, "active": false}]
```

**Local or workspace files**

```jq
jq '.dependencies | keys'
./package.json
```

**URLs**

```jq
jq '.[0].commit.message'
https://api.github.com/repos/stedolan/jq/commits?per_page=5
```

**Shell commands**

```jq
jq -R -s 'split("\n") | map(select(length > 0))'
$ ls -la
```

**Raw string input**

```jq
jq -R 'split(" ")'
Lorem ipsum dolor sit amet
```

---

## Variables and output redirection

Define variables before your filter and use them in commands or URLs:

```jq
TOKEN = "abc123"
ENDPOINT = "users"

jq '.results'
$ curl -s -H "Authorization: Bearer $TOKEN" "https://api.example.com/$ENDPOINT"
```

Redirect output to a file with `>` (overwrite) or `>>` (append):

```jq
jq '[.[] | .url]'
> urls.json
$ curl -s 'https://api.github.com/repos/stedolan/jq/commits?per_page=5'
```

---

## Filter and trace panel

Use the **jq** icon in the Activity Bar, run **JQPG: Open in jq Playground**, or right-click a JSON file in Explorer and choose **Open in jq Playground**.

- Paste JSON or choose **Open file…** to browse disk, workspace files and open editors, including unsaved JSON buffers. Switch between inline input and up to four file snapshots. **Reload** reads the latest editor or file contents. Edits in the panel never write to disk.
- **Trace** (Cmd/Ctrl+Enter) replays the filter with jqtrace. Click the highlighted filter or **Edit** to select the active step for editing. Press Esc before typing to return to replay. Editing a trace opened from a notebook detaches a draft. **Apply fix** in the linked view still updates the notebook.
- **Run jq** uses the configured jq binary. For JSON Lines, tracing collects the lines into an array, while jq reads a stream. File snapshots are limited to 16 MiB and traces to 1 MiB including the filter.
- Drafts stay in memory while the panel is open. Copy edits you want to keep before closing it.

---

## AI features

> Requires [GitHub Copilot](https://marketplace.visualstudio.com/items?itemName=GitHub.copilot). Can be disabled via `jqPlayground.ai.enabled`.

### Explain filter

Click the **✨ Explain** code lens above any `jq` line to get a step-by-step explanation of what the filter does, which builtins are used, and why.

### Fix errors with AI

When a jq filter fails, the extension shows the error and offers an **✨ Explain & Fix** button. Clicking it opens a side panel with:
- Why the error occurred
- A corrected filter you can copy back

### Generate filter

Run **JQPG: Generate filter with AI** from the Command Palette, describe what you want in plain language (e.g. _"extract all names where active is true"_), and the extension generates a valid jq filter and inserts it into your playground.

### Chat participant

Type `@jq` in the GitHub Copilot chat to ask questions about jq syntax, get help writing filters, or debug existing ones. The participant is context-aware — it picks up the active filter and input sample from your editor.

---

## Error handling

The extension provides structured, typed error messages for common failure scenarios:

- **jq not found** — prompts to configure the path manually or download the binary automatically
- **Invalid JSON input** — validates input before execution and reports parsing issues
- **Execution errors** — displays jq stderr output in the output channel with an optional AI fix
- **File not found** — clear message when a referenced input file doesn't exist
- **Command timeout** — jq processes are killed after 10 seconds by default to prevent hangs
- **Input resolution errors** — explains when a data source (URL, file, shell command) can't be resolved
- **Unsupported platform** — reports when the current OS/architecture isn't supported for binary download

---

## Commands and keybindings

| Keybinding | Action |
|---|---|
| `Cmd+Enter` / `Ctrl+Enter` | Run filter → output console |
| `Shift+Enter` | Run filter → side editor |

All commands are available via the Command Palette under the `JQPG` prefix:

| Command | Description |
|---|---|
| JQPG: Examples | Browse executable examples from the jq manual |
| JQPG: Manual | Open the official jq manual |
| JQPG: Tutorial | Open the jq tutorial |
| JQPG: Run query in output | Run the current jq filter to the output console |
| JQPG: Run query in editor | Run the current jq filter to a side editor |
| JQPG: Execute jq filter | Run a jq filter from an input box |
| JQPG: Create playground from filter | Scaffold a `.jqpg` file from a filter and the active editor content |
| JQPG: Configure jq path | Set a custom path to the jq binary |
| JQPG: Download jq binary | Download jq if not installed |
| JQPG: Explain filter with AI | Explain the current jq filter step by step |
| JQPG: Generate filter with AI | Generate a jq filter from a natural language description |
| JQPG: Open in jq Playground | Open the interactive filter panel in a webview tab |

---

## Configuration

| Setting | Default | Description |
|---|---|---|
| `jqPlayground.binaryPath` | `""` | Path to the `jq` binary. Leave empty for auto-detection. |
| `jqPlayground.shortcutLabelConsole` | `""` | Custom label for the "console" code lens. Leave empty to auto-detect from keybindings. |
| `jqPlayground.shortcutLabelEditor` | `""` | Custom label for the "editor" code lens. Leave empty to auto-detect from keybindings. |
| `jqPlayground.ai.enabled` | `true` | Enable AI-powered features (Explain, Fix, Generate). Requires GitHub Copilot. Disable if you work with sensitive data. |

---

## VS Code input variables

Use jq results as input variables in tasks and launch configs:

```json
{
  "inputs": [
    {
      "id": "apiUrl",
      "type": "command",
      "command": "extension.executeJqInputCommand",
      "args": {
        "filter": ".endpoints.api",
        "input": "./config.json"
      }
    }
  ]
}
```

The `input` field accepts a file path (relative to workspace root) or inline JSON. If omitted, the active editor content is used.

---

## More examples

![Autocomplete](https://media.giphy.com/media/eHFSm80lXQnxQe2D64/giphy.gif)

![Multiple data sources](https://github.com/davidnussio/vscode-jq-playground/raw/master/images/buffers-examples.gif)

![Multiline filters](https://github.com/davidnussio/vscode-jq-playground/raw/master/images/multiline-demo.gif)

[See the interactive examples gallery →](https://davidnussio.github.io/vscode-jq-playground/)

---

## Contributing

Issues and pull requests are welcome on [GitHub](https://github.com/davidnussio/vscode-jq-playground).

Thanks to all contributors:
[Joseph Andersen](https://github.com/jpandersen87),
[Yoz Grahame](https://github.com/yozlet),
[Jeff Mercado](https://github.com/JeffreyMercado),
[Leonel Galán](https://github.com/leonelgalan).

Inspired by [vscode-jq](https://marketplace.visualstudio.com/items?itemName=dandric.vscode-jq).

## License

[MIT](LICENSE)

---

Made by [David Nussio](https://github.com/davidnussio) · [dambox Sagl](https://dambox.ch) — also building [bizCARD](https://bizcard.ch), digital business cards for companies.
