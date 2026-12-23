const host = window.acquireVsCodeApi();
const el = (id) => document.getElementById(id);
const pageSize = 8;
let report;
let scopes;
const saved = new Map();
function activateScope(id, preferred, selection = []) {
  report = scopes[id];
  rows = report.rows;
  path = selection;
  el("scope").hidden = !report.parent;
  el("outputTitle").textContent = report.parent
    ? "Inner emissions"
    : "Final output";
  const parts = [];
  for (let parent = report.parent; parent; parent = scopes[parent.id].parent) {
    parts.unshift(`${parent.kind} · step ${parent.stage + 1}`);
  }
  el("crumbs").textContent = parts.join(" / ");
  el("stages").classList.toggle(
    "compact",
    report.stages.length > 3 ||
      report.stages.some((item) => item.expression.length > 34)
  );
  el("stages").replaceChildren(...report.stages.map(stepButton));
  results();
  const fallback =
    report.firstIssue ??
    report.stages.findIndex((_, i) => report.children[i] !== undefined);
  navigate(
    Number.isInteger(preferred) && report.stages[preferred]
      ? preferred
      : Math.max(0, fallback)
  );
}
function updateScope() {
  const child = scopes[report.children[stage]];
  el("enter").hidden = !child;
  if (child) {
    el("into").textContent = `Step into ${child.parent.kind} ↓`;
    el("innerCounts").textContent =
      `${child.entries.length} in → ${child.stages.at(-1).outputs} out`;
    el("issue").textContent =
      child.diagnostics[0]?.code ??
      (child.firstIssue === undefined ? "" : "Nested issue");
  }
  const input = rows[0][path[0]]?.input;
  const entry = report.entries[input];
  el("owner").textContent = entry ? `Parent input #${entry.input + 1}` : "";
}
el("into").onclick = () => {
  saved.set(report.id, path);
  activateScope(report.children[stage]);
};
function stepOut() {
  const parent = report?.parent;
  if (parent) {
    activateScope(parent.id, parent.stage, saved.get(parent.id));
  }
}
el("out").onclick = stepOut;

let rows;
let original;
let filter;
const decoder = new TextDecoder();
function fragment(start, end) {
  return decoder.decode(filter.subarray(start, end));
}
function highlight({ start, end }) {
  const active = node("mark", fragment(start, end));
  const area = el("filter");
  area.hidden = false;
  el("edit").hidden = false;
  el("query").hidden = true;
  area.replaceChildren(fragment(0, start), active, fragment(end));
  area.scrollTop = active.offsetTop - 16;
}
el("clear").onclick = () => {
  path = [];
  navigate(stage);
};
let stage;
let selected;
let path = [];

function valueAt(id, index, compact = false) {
  if (id < 0 && report.parent) {
    const entry = report.entries[index];
    return entry.sample === null
      ? "Sample not retained"
      : JSON.stringify(report.samples[entry.sample], null, compact ? 0 : 2);
  }
  if (id < 0) {
    return compact ? "Original JSON" : original;
  }
  const sample = report.stages[id].links[index].sample;
  if (!report.parent && id === report.stages.length - 1) {
    return JSON.stringify(report.output[index], null, compact ? 0 : 2);
  }
  if (sample === null) {
    return "Sample not retained";
  }
  return JSON.stringify(report.events[sample].value, null, compact ? 0 : 2);
}
function node(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}
function recordButton(row, index) {
  const button = document.createElement("button");
  button.className = "row";
  button.setAttribute("aria-current", String(index === path[stage]));
  const dropped = row.output === null;
  const preview = valueAt(stage - 1, row.input, true);
  const result = node(
    "span",
    dropped ? "× Dropped" : valueAt(stage, row.output, true).slice(0, 250)
  );
  result.className = dropped ? "warn" : "pass";
  button.append(
    node("span", row.input + 1),
    node("span", preview.slice(0, 250)),
    result
  );
  button.onclick = () => choose(index);
  return button;
}
function renderPage() {
  const data = rows[stage];
  const start = Math.floor(selected / pageSize) * pageSize;
  const end = Math.min(data.length, start + pageSize);
  el("records").replaceChildren(
    ...data.slice(start, end).map((row, i) => recordButton(row, i + start))
  );
  el("pages").hidden = data.length <= pageSize;
  el("earlier").disabled = start === 0;
  el("later").disabled = end === data.length;
  el("page").textContent = `${start + 1}–${end} of ${data.length}`;
}
function inspect() {
  const row = rows[stage][selected];
  el("details").hidden = !(row && path.length);
  el("parent").hidden = !(stage && row);
  if (!row) {
    el("records").textContent = "No input reached this step.";
    return;
  }
  const first = report.parent
    ? `Inner input #${row.input + 1}`
    : "Original input";
  el("origin").textContent = stage
    ? `Input ${row.input + 1} · From step ${stage}`
    : first;
  el("input").textContent = valueAt(stage - 1, row.input);
  el("target").textContent =
    row.output === null ? "No output" : `Output ${row.output + 1}`;
  el("output").textContent =
    row.output === null
      ? "This input produced no value."
      : valueAt(stage, row.output);
}
function follow(index) {
  path = [];
  path[stage] = index;
  for (let i = stage; i > 0; i--) {
    const parent = rows[i][path[i]].input;
    path[i - 1] = rows[i - 1].findIndex((row) => row.output === parent);
  }
  // A single input can fan out. Follow its first emission until the user picks another.
  for (let i = stage + 1; i < rows.length; i++) {
    const previous = rows[i - 1][path[i - 1]];
    if (previous.output === null) {
      break;
    }
    path[i] = rows[i].findIndex((row) => row.input === previous.output);
  }
}
function renderPath() {
  updateScope();
  const area = el("path");
  area.replaceChildren();
  el("trail").hidden = !path.length;
  el("hint").hidden = Boolean(path.length);
  el("next").disabled = stage === (path.length || rows.length) - 1;
  const last = rows.length - 1;
  const final = rows[last][path[last]]?.output;
  for (const [i, button] of Array.from(el("results").children).entries()) {
    button.setAttribute("aria-current", String(final === i));
  }
  for (const [id, index] of path.entries()) {
    const row = rows[id][index];
    const text = row.output === null ? "Dropped" : `#${row.output + 1}`;
    const button = node("button", `${id + 1} · ${text}`);
    if (row.output === null) {
      button.className = "warn";
    }
    button.title = report.stages[id].expression;
    button.setAttribute("aria-current", String(id === stage));
    button.onclick = () => navigate(id);
    if (id) {
      area.append(node("small", "→"));
    }
    area.append(button);
  }
}
function choose(index) {
  selected = index;
  follow(index);
  renderPath();
  renderPage();
  inspect();
  el("trail").scrollIntoView({ block: "nearest" });
  el("records")
    .querySelector('[aria-current="true"]')
    .focus({ preventScroll: true });
}
function navigate(id, preferred = path[id]) {
  if (!report.stages[id]) {
    return;
  }
  if (preferred === undefined) {
    path = [];
  }
  stage = id;
  highlight(report.stages[id]);
  selected = rows[id][preferred] ? preferred : 0;
  renderPath();
  const { inputs, outputs } = report.stages[id];
  for (const [i, button] of Array.from(el("stages").children).entries()) {
    button.setAttribute("aria-current", String(i === stage));
  }
  el("step").textContent = `Step ${stage + 1} of ${report.stages.length}`;
  el("prev").disabled = stage === 0;

  const dropped = rows[id].filter((row) => row.output === null).length;
  el("summary").textContent =
    `${inputs} in → ${outputs} out${dropped ? ` · ${dropped} dropped` : ""}`;
  renderPage();
  inspect();
  warning();
  host.postMessage({ action: "select", scope: report.id, stage });
}
function warning() {
  const area = el("warning");
  area.replaceChildren();
  for (const d of report.diagnostics.filter((item) => item.stage === stage)) {
    const box = document.createElement("aside");
    const text = document.createElement("div");
    text.append(node("strong", d.code), node("div", d.message));
    box.append(text);
    if (d.suggestion) {
      const { start, end, replacement } = d.suggestion;
      const change = `${fragment(start, end)} → ${replacement}`;
      text.append(node("div", change));
      const fix = node("button", "Apply fix ↗");
      fix.title = linked
        ? `${change} in the notebook and rerun`
        : `${change} in this draft and rerun`;
      fix.onclick = () => {
        if (linked) {
          host.postMessage({ action: "fix", scope: report.id, stage });
        } else {
          el("query").value = fragment(0, start) + replacement + fragment(end);
          execute("trace", { scope: report.id, stage });
        }
      };
      box.append(fix);
    }
    area.append(box);
  }
}
function stepButton(item, id) {
  const button = document.createElement("button");
  button.className = "stage";
  const counts = node("span", `${item.inputs} in → ${item.outputs} out`);
  if (rows[id].some((row) => row.output === null)) {
    counts.className = "warn";
  }
  button.append(
    node("small", `Step ${String(id + 1).padStart(2, "0")}`),
    node(
      "code",
      item.expression + (report.children[id] === undefined ? "" : " ↘")
    ),
    counts
  );
  button.onclick = () => navigate(id);
  return button;
}
function results() {
  const last = rows.length - 1;
  const count = report.stages[last].outputs;
  el("total").textContent = `${count} result${count === 1 ? "" : "s"}`;

  el("results").textContent = count ? "" : "∅ Empty stream";
  for (let i = 0; i < Math.min(count, 8); i++) {
    const button = document.createElement("button");
    button.append(
      node("small", `#${i + 1}`),
      node("code", valueAt(last, i, true).slice(0, 120))
    );
    button.title = `Trace output ${i + 1}`;
    button.onclick = () => {
      const index = rows[last].findIndex((row) => row.output === i);
      navigate(last, index);
      choose(index);
    };
    el("results").append(button);
  }
  if (count > 8) {
    el("results").append(node("small", `+${count - 8} more in the last step`));
  }
}
el("parent").onclick = () => {
  if (!path.length) {
    follow(selected);
  }
  const input = rows[stage][selected].input;
  navigate(
    stage - 1,
    rows[stage - 1].findIndex((row) => row.output === input)
  );
};
el("prev").onclick = () => navigate(stage - 1);
el("next").onclick = () => navigate(stage + 1);
el("earlier").onclick = () =>
  choose(selected - (selected % pageSize) - pageSize);
el("later").onclick = () => choose(selected - (selected % pageSize) + pageSize);
window.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    execute("trace");
    return;
  }
  if (el("replay").hidden || event.target.matches("textarea,input,select")) {
    return;
  }
  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
    return;
  }
  if (event.key === "Escape") {
    stepOut();
    return;
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    if (event.key === "ArrowRight" && el("next").disabled) {
      return;
    }
    navigate(stage + (event.key === "ArrowRight" ? 1 : -1));
  }
});
let linked = el("work").dataset.linked === "true";
let busy = false;
let words = [];
let active = 0;
const sources = new Map([
  [0, { name: linked ? "Editor" : "Inline", text: "", lines: false }],
]);
function status(message, error = false) {
  el("status").textContent = message;
  el("status").classList.toggle("warn", error);
}
function setBusy(value) {
  busy = value;
  el("work").inert = value;
  el("replay").inert = value;
}
function invalidate() {
  if (linked) {
    linked = false;
    host.postMessage({ action: "detach" });
  }
  el("suggest").hidden = true;
  el("replay").hidden = true;
  el("native").hidden = true;
  el("filter").hidden = true;
  el("edit").hidden = true;
  el("query").hidden = false;
  status("");
}
function expand(open) {
  el("json").hidden = !open;
  el("toggle").textContent = open ? "Collapse" : "Show JSON";
  el("toggle").setAttribute("aria-expanded", String(open));
}
el("toggle").onclick = () => expand(el("json").hidden);
function sourceInfo() {
  el("sample").hidden =
    linked || active !== 0 || !["", "."].includes(el("query").value.trim());
  const source = sources.get(active);
  const note = [];
  if (linked) {
    note.push("Linked to editor · Editing here creates a draft.");
  } else if (active > 0 || source.name === "Editor") {
    if (source.label) {
      note.push(source.label);
    }
    if (source.dirty) {
      note.push("Unsaved editor");
    }
    note.push(
      source.edited
        ? "Draft · Original unchanged"
        : "Snapshot · Original unchanged"
    );
  }
  if (source.lines) {
    note.push("Trace uses an array. Run jq reads each line.");
  }
  el("sourceInfo").textContent = note.join(" · ");
}
function switchTo(id) {
  const source = sources.get(id);
  active = id;
  el("data").value = source.text;
  el("lines").checked = source.lines;
  el("reload").hidden = id <= 0;
  el("format").disabled = source.lines;
  el("sources").replaceChildren();
  for (const [key, item] of sources) {
    const chip = node("div", "");
    const button = node("button", item.name);
    button.title = item.label ?? "Paste or edit JSON";
    button.setAttribute("aria-pressed", String(key === id));
    button.onclick = () => {
      if (key !== active) {
        invalidate();
        switchTo(key);
      }
      expand(true);
    };
    chip.append(button);
    if (key !== 0) {
      const close = node("button", "×");
      close.setAttribute("aria-label", `Close ${item.name}`);
      close.onclick = () => {
        if (item.edited && !item.confirmClose) {
          item.confirmClose = true;
          status(`Close again to discard edits to ${item.name}.`);
          return;
        }
        sources.delete(key);
        host.postMessage({ action: "remove", id: key });
        if (active === key) {
          invalidate();
        }
        switchTo(active === key ? 0 : active);
      };
      chip.append(close);
    }
    el("sources").append(chip);
  }
  sourceInfo();
}
function editInput() {
  invalidate();
  const source = sources.get(active);
  source.text = el("data").value;
  source.lines = el("lines").checked;
  source.edited = true;
  source.confirmClose = false;
  source.confirmReload = false;
  el("format").disabled = source.lines;
  sourceInfo();
}
el("data").oninput = editInput;
el("lines").onchange = editInput;
el("format").onclick = () => {
  try {
    const parsed = JSON.parse(el("data").value, (_key, value, context) => {
      if (typeof value !== "number") {
        return value;
      }
      if (context?.source && JSON.rawJSON) {
        return JSON.rawJSON(context.source);
      }
      if (!Number.isSafeInteger(value)) {
        throw new Error(
          "Cannot safely format this number in this version of VS Code."
        );
      }
      return value;
    });
    el("data").value = JSON.stringify(parsed, null, 2);
    editInput();
  } catch (error) {
    status(error.message, true);
  }
};
function requestFile(action) {
  if (busy) {
    return;
  }
  setBusy(true);
  host.postMessage({ action, id: active });
}
el("sample").onclick = () => {
  if (!sources.has(-1)) {
    sources.set(-1, {
      name: "Orders",
      text: JSON.stringify(
        {
          orders: [
            { id: "A101", paid: true, total: 24 },
            { id: "B202", paid: false, total: 15 },
            { id: "C303", paid: true, total: 48 },
          ],
        },
        null,
        2
      ),
      lines: false,
    });
  }
  invalidate();
  switchTo(-1);
  el("query").value = ".orders | map(select(.paid) | .total)";
  expand(false);
  execute("trace");
};
el("pick").onclick = () => requestFile("pick");
el("reload").onclick = () => requestFile("reload");
function sizeFilter() {
  const field = el("query");
  field.rows = Math.min(10, Math.max(2, field.value.split("\n").length));
}
function editFilter() {
  el("filter").hidden = true;
  el("query").hidden = false;
  el("edit").hidden = true;
  const field = el("query");
  const { start, end } = report.stages[stage];
  // Spans count UTF-8 bytes. Textareas count UTF-16 units and normalize CRLF.
  const offset = (bytes) => fragment(0, bytes).replaceAll("\r\n", "\n").length;
  sizeFilter();
  field.setSelectionRange(offset(start), offset(end));
  field.focus();
}
el("edit").onclick = editFilter;
el("filter").onclick = editFilter;
const prefixPattern = /[a-zA-Z_]+$/u;
el("query").oninput = () => {
  sizeFilter();
  invalidate();
  sourceInfo();
  const field = el("query");
  const end = field.selectionStart;
  const prefix = field.value.slice(0, end).match(prefixPattern)?.[0];
  const list = el("suggest");
  list.replaceChildren();
  if (prefix && field.value[end - prefix.length - 1] !== ".") {
    for (const word of words
      .filter((w) => w.startsWith(prefix) && w !== prefix)
      .slice(0, 5)) {
      const choice = node("button", word);
      choice.onclick = () => {
        field.setRangeText(word, end - prefix.length, end, "end");
        list.hidden = true;
        field.focus();
      };
      list.append(choice);
    }
  }
  list.hidden = !list.childElementCount;
};
el("query").onkeydown = (event) => {
  if (event.key === "Escape") {
    event.stopPropagation();
    if (!el("replay").hidden) {
      highlight(report.stages[stage]);
      el("edit").focus();
    }
    el("suggest").hidden = true;
  }
};
function execute(action, resume) {
  sizeFilter();
  if (busy) {
    return;
  }
  invalidate();
  sourceInfo();
  el("suggest").hidden = true;
  setBusy(true);
  status(action === "trace" ? "Tracing…" : "Running jq…");
  host.postMessage({
    action,
    filter: el("query").value,
    input: el("data").value,
    lines: el("lines").checked,
    resume,
  });
}
el("run").onclick = () => execute("run");
el("trace").onclick = () => execute("trace");
el("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(el("stdout").textContent);
    status("Copied.");
  } catch {
    status("Select the output and copy it manually.", true);
  }
};
window.addEventListener("message", ({ data }) => {
  if (data.type === "keywords") {
    words = data.words;
    return;
  }
  setBusy(false);
  status("");
  if (data.type === "cancel") {
    return;
  }
  if (data.type === "error") {
    status(data.message, true);
    return;
  }
  if (data.type === "file") {
    const previous = sources.get(data.id);
    if (
      previous?.edited &&
      previous.text !== data.text &&
      !previous.confirmReload
    ) {
      previous.confirmReload = true;
      status(
        "Choose this file again to replace your draft with its latest contents."
      );
      return;
    }
    invalidate();
    sources.set(data.id, data);
    switchTo(data.id);
    expand(true);
    return;
  }
  if (data.type === "output") {
    el("stdout").textContent = data.output;
    el("native").hidden = false;
    if (!data.output) {
      status("jq produced no output.");
    }
    return;
  }
  if (!data.scopes) {
    return;
  }
  if (linked) {
    sources.get(0).text = data.input;
    switchTo(0);
    expand(false);
  }
  el("query").value = data.filter;
  el("replay").hidden = false;
  scopes = data.scopes;
  original = data.input;
  filter = new TextEncoder().encode(data.filter);
  saved.clear();
  const resume = data.resume;
  activateScope(
    Number.isInteger(resume?.scope) && scopes[resume.scope] ? resume.scope : 0,
    resume?.stage
  );
});
switchTo(0);
host.postMessage({ action: "ready" });
