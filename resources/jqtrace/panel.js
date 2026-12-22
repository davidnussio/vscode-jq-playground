const host = window.acquireVsCodeApi();
const el = (id) => document.getElementById(id);
const pageSize = 8;
let report;
let rows;
let original;
let stage;
let selected;
let path = [];

function valueAt(id, index, compact = false) {
  if (id < 0) {
    return compact ? "Original JSON" : original;
  }
  const sample = report.stages[id].links[index].sample;
  if (id === report.stages.length - 1) {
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
  button.className = "record";
  button.setAttribute("aria-current", String(index === selected));
  const dropped = row.output === null;
  const first = stage === 0 && !dropped;
  const preview = first
    ? valueAt(stage, row.output, true)
    : valueAt(stage - 1, row.input, true);
  const label = dropped ? "Dropped" : `→ Output ${row.output + 1}`;
  const state = node("span", label);
  state.className = dropped ? "warn" : "pass";
  button.append(
    node("small", `#${(first ? row.output : row.input) + 1}`),
    node("code", preview.slice(0, 250)),
    state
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
  el("details").hidden = !row;
  el("parent").hidden = !(stage && row);
  if (!row) {
    el("records").textContent = "No input reached this step.";
    return;
  }
  el("origin").textContent = stage
    ? `Input ${row.input + 1} · From step ${stage}`
    : "Original input";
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
  const area = el("path");
  area.replaceChildren();
  el("trail").hidden = !path.length;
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
  host.postMessage({ action: "select", stage });
}
function warning() {
  const area = el("warning");
  area.replaceChildren();
  for (const d of report.diagnostics.filter((item) => item.stage === stage)) {
    const p = document.createElement("p");
    p.textContent = `${d.code} · ${d.message}`;
    area.append(p);
    if (d.suggestion) {
      const fix = document.createElement("button");
      fix.textContent = `Replace with ${d.suggestion.replacement} and rerun`;
      fix.onclick = () => host.postMessage({ action: "fix", stage });
      area.append(fix);
    }
  }
}
function stepButton(item, id) {
  const button = document.createElement("button");
  button.className = "stage";
  const code = document.createElement("code");
  code.textContent = `${id + 1}  ${item.expression}`;
  const counts = document.createElement("span");
  counts.textContent = `${item.inputs} → ${item.outputs}`;
  if (item.inputs && !item.outputs) {
    counts.className = "warn";
  }
  button.append(code, counts);
  button.onclick = () => navigate(id);
  return button;
}
function results() {
  const last = rows.length - 1;
  const count = report.output.length;
  el("total").textContent = `${count} result${count === 1 ? "" : "s"}`;
  el("hint").textContent = count ? "Select a value to trace its input" : "";
  el("results").textContent = count ? "" : "∅ Empty stream";
  for (const [i, value] of report.output.slice(0, 8).entries()) {
    const button = document.createElement("button");
    button.append(node("code", JSON.stringify(value).slice(0, 120)));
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
  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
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
window.addEventListener("message", ({ data }) => {
  report = data.report;
  original = data.input;
  rows = data.rows;
  el("stages").replaceChildren(...report.stages.map(stepButton));
  results();
  const initial =
    Number.isInteger(data.initialStage) && report.stages[data.initialStage]
      ? data.initialStage
      : (report.diagnostics[0]?.stage ?? 0);
  navigate(initial);
});
host.postMessage({ action: "ready" });
