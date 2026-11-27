(function () {
"use strict";
const { tokenize, expandTemplate } = window.Niyama;

const $ = (s) => document.querySelector(s);
const patternEl = $("#pattern");
const textEl = $("#text");
const replaceEl = $("#replace");
const hlEl = $("#hl");
const backdrop = document.querySelector(".backdrop");
const flags = new Set();

const MATCH_LIMIT = 2000;
const TIMEOUT_MS = 1500;
const STORE_SAVED = "niyama:saved";
const STORE_CURRENT = "niyama:current";

const SAMPLE = {
  src: String.raw`(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})`,
  flags: "g",
  repl: "$<day>/$<month>/$<year>",
  text: [
    "2026-03-14 deploy api-gateway v4.2.0 ok",
    "2026-03-15 rollback billing v1.9.3 (error rate 4.1%)",
    "Invoice due 2026-04-01, paid 2026-03-29.",
    "Not a date: 2026-3-7 or 26-03-14",
  ].join("\n"),
};

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- storage (always guarded) ---------- */
function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

/* ---------- matching (runs in a worker so runaway patterns can be stopped) ---------- */
function runMatch(src, flagStr, text, repl, limit) {
  const re = new RegExp(src, flagStr.includes("d") ? flagStr : flagStr + "d");
  const matches = [];
  let truncated = false;
  const record = (m) => ({
    index: m.index,
    end: m.index + m[0].length,
    text: m[0],
    groups: Array.from({ length: m.length - 1 }, (_, k) =>
      m[k + 1] === undefined ? null : { text: m[k + 1], s: m.indices[k + 1][0], e: m.indices[k + 1][1] }),
  });
  if (re.global) {
    let m;
    while ((m = re.exec(text))) {
      matches.push(record(m));
      if (m[0] === "") {
        const wide = (re.unicode || re.unicodeSets) && text.codePointAt(re.lastIndex) > 0xffff;
        re.lastIndex += wide ? 2 : 1;
      }
      if (matches.length >= limit) { truncated = true; break; }
    }
  } else {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m) matches.push(record(m));
  }
  const parts = [];
  let last = 0;
  const re2 = new RegExp(src, flagStr.replace("d", ""));
  text.replace(re2, (...args) => {
    const named = typeof args[args.length - 1] === "object" && args[args.length - 1] !== null ? args.pop() : undefined;
    const input = args.pop();
    const pos = args.pop();
    const m = args;
    m.index = pos;
    m.input = input;
    const r = expandTemplate(repl, m, named);
    parts.push([text.slice(last, pos), 0], [r, 1]);
    last = pos + m[0].length;
    return r;
  });
  parts.push([text.slice(last), 0]);
  return { matches, truncated, parts };
}

let worker = null;
let workerOk = true;
let seq = 0;
let pending = null;

function makeWorker() {
  try {
    const code = `${expandTemplate.toString()}\n${runMatch.toString()}\n` +
      `onmessage = (e) => { const d = e.data; try { postMessage({ id: d.id, result: runMatch(d.src, d.flags, d.text, d.repl, d.limit) }); }` +
      ` catch (err) { postMessage({ id: d.id, error: String(err && err.message || err) }); } };`;
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    const w = new Worker(url);
    w.onmessage = (e) => {
      if (!pending || e.data.id !== pending.id) return;
      clearTimeout(pending.timer);
      const p = pending; pending = null;
      p.resolve(e.data);
    };
    w.onerror = (e) => { e.preventDefault(); workerOk = false; };
    return w;
  } catch {
    workerOk = false;
    return null;
  }
}

function match(src, flagStr, text, repl) {
  if (workerOk && !worker) worker = makeWorker();
  if (!workerOk || !worker) {
    try { return Promise.resolve({ result: runMatch(src, flagStr, text, repl, MATCH_LIMIT) }); }
    catch (err) { return Promise.resolve({ error: err.message }); }
  }
  if (pending) { clearTimeout(pending.timer); pending.resolve({ stale: true }); }
  return new Promise((resolve) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      worker.terminate();
      worker = null;
      pending = null;
      resolve({ timeout: true });
    }, TIMEOUT_MS);
    pending = { id, resolve, timer };
    worker.postMessage({ id, src, flags: flagStr, text, repl, limit: MATCH_LIMIT });
  });
}

/* ---------- rendering ---------- */
let lastTokens = [];

function renderStrip(tokens, src) {
  let html = "", pos = 0;
  tokens.forEach((t, i) => {
    if (t.start > pos) html += esc(src.slice(pos, t.start));
    html += `<span class="k-${t.kind}" data-i="${i}">${esc(t.text)}</span>`;
    pos = t.end;
  });
  $("#strip").innerHTML = html + esc(src.slice(pos));
}

function renderExplain(tokens) {
  const ol = $("#explain");
  if (!tokens.length) {
    ol.innerHTML = `<li class="empty-row"><span class="empty">Type a pattern above. Each piece of it is explained here.</span></li>`;
    return;
  }
  ol.innerHTML = tokens.map((t, i) =>
    `<li tabindex="0" data-i="${i}" style="--d:${t.depth}"><code class="k-${t.kind}">${esc(t.text)}</code><span class="d">${esc(t.desc)}</span></li>`).join("");
}

function highlightToken(i, on) {
  const el = document.querySelector(`#strip [data-i="${i}"]`);
  if (el) el.classList.toggle("on", on);
}
$("#explain").addEventListener("mouseover", (e) => { const li = e.target.closest("li[data-i]"); if (li) highlightToken(li.dataset.i, true); });
$("#explain").addEventListener("mouseout", (e) => { const li = e.target.closest("li[data-i]"); if (li) highlightToken(li.dataset.i, false); });
$("#explain").addEventListener("focusin", (e) => { const li = e.target.closest("li[data-i]"); if (li) highlightToken(li.dataset.i, true); });
$("#explain").addEventListener("focusout", (e) => { const li = e.target.closest("li[data-i]"); if (li) highlightToken(li.dataset.i, false); });

function renderHighlight(text, matches) {
  let html = "", pos = 0;
  matches.forEach((m, mi) => {
    if (m.index < pos) return;
    html += esc(text.slice(pos, m.index));
    if (m.end === m.index) { html += `<mark class="empty"></mark>`; pos = m.index; return; }
    const len = m.end - m.index;
    const map = new Uint16Array(len);
    m.groups.forEach((g, k) => {
      if (!g) return;
      const s = Math.max(g.s, m.index), e = Math.min(g.e, m.end);
      for (let p = s; p < e; p++) map[p - m.index] = k + 1;
    });
    html += `<mark class="${mi % 2 ? "alt" : ""}">`;
    let run = 0;
    for (let p = 1; p <= len; p++) {
      if (p === len || map[p] !== map[run]) {
        const chunk = esc(text.slice(m.index + run, m.index + p));
        const g = map[run];
        html += g ? `<b class="g${((g - 1) % 5) + 1}">${chunk}</b>` : chunk;
        run = p;
      }
    }
    html += "</mark>";
    pos = m.end;
  });
  hlEl.innerHTML = html + esc(text.slice(pos)) + "\n";
  backdrop.scrollTop = textEl.scrollTop;
}

function renderGroups(matches, groupInfo) {
  const table = $("#groups");
  const n = matches.length ? matches[0].groups.length : groupInfo.length;
  if (!matches.length) {
    table.innerHTML = `<tbody><tr><td class="muted">No matches yet. Adjust the pattern or the test text.</td></tr></tbody>`;
    return;
  }
  const head = ["#", "Match", "Index"].concat(Array.from({ length: n }, (_, k) => {
    const info = groupInfo[k];
    const label = info && info.name ? `${k + 1} ${info.name}` : `Group ${k + 1}`;
    return `<span class="gc g${(k % 5) + 1}"></span>${esc(label)}`;
  }));
  const rows = matches.slice(0, 300).map((m, i) =>
    `<tr><th scope="row">${i + 1}</th><td class="v">${m.text === "" ? '<span class="none">empty</span>' : esc(m.text)}</td><td>${m.index}&ndash;${m.end}</td>` +
    m.groups.map((g) => g ? `<td class="v">${esc(g.text)}</td>` : `<td class="none">unmatched</td>`).join("") + "</tr>").join("");
  const more = matches.length > 300 ? `<tr><td class="muted" colspan="${3 + n}">Showing 300 of ${matches.length} matches.</td></tr>` : "";
  table.innerHTML = `<thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${rows}${more}</tbody>`;
}

function renderReplaced(parts) {
  $("#replaced").innerHTML = parts.map(([t, isRep]) => (isRep ? `<ins>${esc(t)}</ins>` : esc(t))).join("");
}

function setStatus(msg, bad) {
  const s = $("#status");
  s.textContent = msg;
  s.classList.toggle("bad", !!bad);
}

/* ---------- main update ---------- */
async function update() {
  const src = patternEl.value;
  const flagStr = [...flags].sort().join("");
  const text = textEl.value;
  const repl = replaceEl.value;
  persistCurrent();

  const tk = tokenize(src, flagStr);
  lastTokens = tk.tokens;
  renderStrip(tk.tokens, src);
  renderExplain(tk.tokens);

  if (!src) {
    setStatus("Empty pattern. It matches the empty string at the start of the text.");
  }
  try {
    new RegExp(src, flagStr);
  } catch (err) {
    setStatus(err.message.replace(/^Invalid regular expression: /, ""), true);
    renderHighlight(text, []);
    renderGroups([], tk.groups);
    $("#replaced").textContent = text;
    $("#count").textContent = "";
    return;
  }

  const res = await match(src, flagStr, text, repl);
  if (res.stale) return;
  if (res.timeout) {
    setStatus(`Stopped after ${TIMEOUT_MS / 1000}s. The pattern is likely backtracking catastrophically, often from nested quantifiers like (a+)+.`, true);
    renderHighlight(text, []);
    renderGroups([], tk.groups);
    $("#count").textContent = "";
    return;
  }
  if (res.error) { setStatus(res.error, true); return; }

  const { matches, truncated, parts } = res.result;
  renderHighlight(text, matches);
  renderGroups(matches, tk.groups);
  renderReplaced(parts);
  const nm = matches.length;
  const ng = tk.groups.length;
  $("#count").textContent = `${nm}${truncated ? "+" : ""} match${nm === 1 ? "" : "es"}, ${ng} group${ng === 1 ? "" : "s"}`;
  if (src) {
    const warn = tk.errors.length ? ` Note: ${tk.errors[0]}.` : "";
    setStatus((nm ? `/${src}/${flagStr} is valid.` : `/${src}/${flagStr} is valid but matches nothing in the test text.`) +
      (!flags.has("g") && nm ? " Turn on g to find every match." : "") + (truncated ? ` Stopped at ${MATCH_LIMIT} matches.` : "") + warn);
  }
}

let debounce;
const schedule = () => { clearTimeout(debounce); debounce = setTimeout(update, 90); };

/* ---------- flags ---------- */
function syncFlags() {
  document.querySelectorAll(".flags button").forEach((b) => b.setAttribute("aria-pressed", String(flags.has(b.dataset.flag))));
}
document.querySelectorAll(".flags button").forEach((b) => b.addEventListener("click", () => {
  const f = b.dataset.flag;
  if (flags.has(f)) flags.delete(f); else flags.add(f);
  syncFlags();
  update();
}));

/* ---------- inputs ---------- */
patternEl.addEventListener("input", schedule);
textEl.addEventListener("input", schedule);
replaceEl.addEventListener("input", schedule);
textEl.addEventListener("scroll", () => { backdrop.scrollTop = textEl.scrollTop; });
// Keep the backdrop the same size as the textarea when the user resizes it.
if ("ResizeObserver" in window) new ResizeObserver(() => { backdrop.scrollTop = textEl.scrollTop; }).observe(textEl);

/* ---------- persistence ---------- */
function persistCurrent() {
  save(STORE_CURRENT, { src: patternEl.value, flags: [...flags].join(""), repl: replaceEl.value, text: textEl.value.slice(0, 50000) });
}

function applyState(s) {
  patternEl.value = s.src || "";
  flags.clear();
  for (const f of s.flags || "") flags.add(f);
  replaceEl.value = s.repl || "";
  if (typeof s.text === "string") textEl.value = s.text;
  syncFlags();
  update();
}

function renderSaved() {
  const list = load(STORE_SAVED, []);
  const ul = $("#saved");
  if (!list.length) {
    ul.innerHTML = `<li class="empty">Nothing saved yet. Name the current pattern and save it to reuse it later.</li>`;
    return;
  }
  ul.innerHTML = list.map((p, i) =>
    `<li><button class="load" data-i="${i}"><strong>${esc(p.name)}</strong><code>/${esc(p.src)}/${esc(p.flags)}</code></button>` +
    `<button class="del" data-i="${i}" aria-label="Delete ${esc(p.name)}">Delete</button></li>`).join("");
}

$("#saved").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const list = load(STORE_SAVED, []);
  const i = Number(b.dataset.i);
  if (b.classList.contains("load") && list[i]) applyState(list[i]);
  if (b.classList.contains("del")) {
    list.splice(i, 1);
    save(STORE_SAVED, list);
    renderSaved();
  }
});

$("#save-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#save-name").value.trim();
  if (!name) return;
  const list = load(STORE_SAVED, []).filter((p) => p.name !== name);
  list.unshift({ name, src: patternEl.value, flags: [...flags].join(""), repl: replaceEl.value, text: textEl.value.slice(0, 20000) });
  if (!save(STORE_SAVED, list.slice(0, 100))) {
    setStatus("Could not save: browser storage is unavailable or full.", true);
    return;
  }
  $("#save-name").value = "";
  renderSaved();
  setStatus(`Saved "${name}".`);
});

/* ---------- cheat sheet ---------- */
const CHEAT = [
  ["Characters", [[".", "any character but newline"], ["\\d", "digit"], ["\\w", "word character"], ["\\s", "whitespace"], ["\\D", "not a digit"], ["\\W", "not a word character"], ["\\S", "not whitespace"]]],
  ["Sets", [["[abc]", "a, b or c"], ["[^abc]", "anything but a, b, c"], ["[a-z]", "a through z"], ["[A-Za-z0-9]", "letters and digits"], ["\\p{L}", "any letter (u flag)"]]],
  ["Anchors", [["^", "start of text or line"], ["$", "end of text or line"], ["\\b", "word boundary"], ["\\B", "not a word boundary"]]],
  ["Quantifiers", [["*", "0 or more"], ["+", "1 or more"], ["?", "0 or 1"], ["{3}", "exactly 3"], ["{2,}", "2 or more"], ["{2,5}", "2 to 5"], ["+?", "1 or more, lazy"]]],
  ["Groups", [["(abc)", "capture group"], ["(?:abc)", "group, no capture"], ["(?<name>abc)", "named group"], ["\\1", "back-reference"], ["\\k<name>", "named back-reference"], ["a|b", "a or b"]]],
  ["Lookaround", [["(?=abc)", "followed by"], ["(?!abc)", "not followed by"], ["(?<=abc)", "preceded by"], ["(?<!abc)", "not preceded by"]]],
  ["Escapes", [["\\n", "newline"], ["\\t", "tab"], ["\\.", "a literal dot"], ["\\\\", "a literal backslash"], ["\\u{1F600}", "code point (u flag)"]]],
];
$("#cheat").innerHTML = CHEAT.map(([title, rows]) =>
  `<div><h3>${title}</h3><ul>${rows.map(([tok, d]) => `<li><button data-tok="${esc(tok)}"><code>${esc(tok)}</code><span>${esc(d)}</span></button></li>`).join("")}</ul></div>`).join("");
$("#cheat").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tok]");
  if (!b) return;
  const tok = b.dataset.tok;
  const s = patternEl.selectionStart ?? patternEl.value.length;
  const en = patternEl.selectionEnd ?? s;
  patternEl.value = patternEl.value.slice(0, s) + tok + patternEl.value.slice(en);
  patternEl.focus();
  patternEl.setSelectionRange(s + tok.length, s + tok.length);
  update();
});

/* ---------- theme ---------- */
const root = document.documentElement;
try { const t = localStorage.getItem("niyama:theme"); if (t) root.dataset.theme = t; } catch { /* ignore */ }
$("#theme").addEventListener("click", () => {
  const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("niyama:theme", root.dataset.theme); } catch { /* ignore */ }
});

/* ---------- boot ---------- */
renderSaved();
applyState(load(STORE_CURRENT, null) || SAMPLE);
})();
