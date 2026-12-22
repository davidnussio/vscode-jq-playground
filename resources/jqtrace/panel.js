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
  area.replaceChildren(fragment(0, start), active, fragment(end));
  area.scrollTop = active.offsetTop - 16;
}
el("toggle").onclick = () => {
  const area = el("json");
  area.hidden = !area.hidden;
  if (!(area.hidden || area.textContent)) {
    area.textContent = original;
  }
  el("toggle").textContent = area.hidden ? "Show JSON" : "Collapse";
  el("toggle").setAttribute("aria-expanded", String(!area.hidden));
};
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
      fix.title = `${change} and rerun`;
      fix.onclick = () =>
        host.postMessage({ action: "fix", scope: report.id, stage });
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
window.addEventListener("message", ({ data }) => {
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
host.postMessage({ action: "ready" });
