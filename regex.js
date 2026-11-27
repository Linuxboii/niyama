// A small tokenizer for JavaScript regular expressions that explains each token in plain English.
// Works in the browser (window.Niyama) and in Node (require("./regex.js")).
(function (root) {
"use strict";

const SHORTHAND = {
  d: ["class", "a digit (0-9)", "any digit"],
  D: ["class", "any character that is not a digit", "any non-digit"],
  w: ["class", "a word character (letter, digit or underscore)", "any word character"],
  W: ["class", "any character that is not a word character", "any non-word character"],
  s: ["class", "a whitespace character (space, tab, line break...)", "any whitespace"],
  S: ["class", "any character that is not whitespace", "any non-whitespace"],
  b: ["anchor", "a word boundary (between a word character and a non-word character)"],
  B: ["anchor", "a position that is not a word boundary"],
};
const CONTROL = { n: ["\n", "a line feed (newline)"], r: ["\r", "a carriage return"], t: ["\t", "a tab"], f: ["\f", "a form feed"], v: ["\v", "a vertical tab"] };

function quoteChar(ch) {
  if (ch === " ") return "a space";
  if (ch === "\n") return "a line feed";
  if (ch === "\t") return "a tab";
  return `"${ch}"`;
}

function quoteText(s) {
  if (s.length === 1) return quoteChar(s);
  return `the text "${s}"`;
}

/** Read an escape sequence starting at src[i] === "\\". */
function readEscape(src, i, inClass) {
  const n = src[i + 1];
  if (n === undefined) return { end: i + 1, kind: "error", desc: "a trailing backslash with nothing to escape" };
  if (inClass && n === "b") return { end: i + 2, kind: "literal", desc: "a backspace character", char: "\b" };
  if (n in SHORTHAND) {
    const [kind, desc, short] = SHORTHAND[n];
    return { end: i + 2, kind, desc, short: short || desc, isSet: true };
  }
  if (n in CONTROL) return { end: i + 2, kind: "literal", desc: CONTROL[n][1], char: CONTROL[n][0] };
  if (n === "0" && !/[0-9]/.test(src[i + 2] || "")) return { end: i + 2, kind: "literal", desc: "a null character", char: "\0" };
  if (/[1-9]/.test(n) && !inClass) {
    let j = i + 1;
    while (/[0-9]/.test(src[j] || "")) j++;
    const num = src.slice(i + 1, j);
    return { end: j, kind: "backref", desc: `the same text that group ${num} matched`, ref: Number(num) };
  }
  if (n === "k" && src[i + 2] === "<") {
    const close = src.indexOf(">", i + 3);
    if (close > 0) {
      const name = src.slice(i + 3, close);
      return { end: close + 1, kind: "backref", desc: `the same text that the group named "${name}" matched`, refName: name };
    }
  }
  if (n === "x" && /^[0-9a-fA-F]{2}$/.test(src.slice(i + 2, i + 4))) {
    const ch = String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16));
    return { end: i + 4, kind: "literal", desc: `the character with code 0x${src.slice(i + 2, i + 4).toUpperCase()} (${quoteChar(ch)})`, char: ch };
  }
  if (n === "u") {
    if (src[i + 2] === "{") {
      const close = src.indexOf("}", i + 3);
      const hex = close > 0 ? src.slice(i + 3, close) : "";
      if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
        const cp = parseInt(hex, 16);
        const ch = cp <= 0x10ffff ? String.fromCodePoint(cp) : "?";
        return { end: close + 1, kind: "literal", desc: `the code point U+${hex.toUpperCase().padStart(4, "0")} (${quoteChar(ch)})`, char: ch };
      }
    } else if (/^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
      const hex = src.slice(i + 2, i + 6);
      const ch = String.fromCharCode(parseInt(hex, 16));
      return { end: i + 6, kind: "literal", desc: `the character U+${hex.toUpperCase()} (${quoteChar(ch)})`, char: ch };
    }
  }
  if (n === "c" && /[A-Za-z]/.test(src[i + 2] || "")) {
    const L = src[i + 2].toUpperCase();
    return { end: i + 3, kind: "literal", desc: `the control character Ctrl+${L}`, char: String.fromCharCode(L.charCodeAt(0) % 32) };
  }
  if ((n === "p" || n === "P") && src[i + 2] === "{") {
    const close = src.indexOf("}", i + 3);
    if (close > 0) {
      const prop = src.slice(i + 3, close);
      const desc = n === "p" ? `a character with the Unicode property ${prop}` : `a character without the Unicode property ${prop}`;
      return { end: close + 1, kind: "class", desc, short: desc.replace(/^a character/, "any character"), isSet: true };
    }
  }
  return { end: i + 2, kind: "literal", desc: quoteChar(n), char: n };
}

/** Read a character class starting at src[i] === "[". */
function readClass(src, i) {
  let j = i + 1;
  let neg = false;
  if (src[j] === "^") { neg = true; j++; }
  const parts = [];
  const readItem = () => {
    if (src[j] === "\\") {
      const e = readEscape(src, j, true);
      const item = { text: src.slice(j, e.end), char: e.char, label: e.isSet ? e.short : e.char !== undefined ? quoteChar(e.char) : e.desc };
      j = e.end;
      return item;
    }
    const ch = src[j++];
    return { text: ch, char: ch, label: quoteChar(ch) };
  };
  while (j < src.length && src[j] !== "]") {
    const a = readItem();
    if (src[j] === "-" && j + 1 < src.length && src[j + 1] !== "]" && a.char !== undefined) {
      j++;
      const b = readItem();
      if (b.char !== undefined) parts.push(`${a.char} to ${b.char}`);
      else parts.push(a.label, '"-"', b.label);
    } else {
      parts.push(a.label);
    }
  }
  if (src[j] !== "]") return { end: src.length, kind: "error", desc: "a character set that is never closed with ]" };
  if (!parts.length) return { end: j + 1, kind: "class", desc: neg ? "any single character at all" : "nothing (an empty set never matches)" };
  const list = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " or " + parts[parts.length - 1];
  return { end: j + 1, kind: "class", desc: neg ? `one character that is not ${list}` : `one character: ${list}` };
}

const QUANT_RE = /^\{(\d+)(,(\d*))?\}/;

function quantDesc(q) {
  let m;
  if (q[0] === "*") return "zero or more times";
  if (q[0] === "+") return "one or more times";
  if (q[0] === "?") return "zero or one time (optional)";
  if ((m = QUANT_RE.exec(q))) {
    const a = Number(m[1]);
    if (!m[2]) return a === 1 ? "exactly once" : `exactly ${a} times`;
    if (m[3] === "") return `${a} or more times`;
    return `between ${a} and ${m[3]} times`;
  }
  return "";
}

/**
 * Tokenize a pattern. Returns { tokens, groups, errors }.
 * Each token: { start, end, text, kind, depth, desc }.
 */
function tokenize(src, flags = "") {
  const tokens = [];
  const groups = [];
  const errors = [];
  const stack = [];
  const multiline = flags.includes("m");
  const dotAll = flags.includes("s");
  let depth = 0;
  let groupCount = 0;
  let i = 0;

  const push = (start, end, kind, desc) => {
    const t = { start, end, text: src.slice(start, end), kind, depth, desc };
    tokens.push(t);
    if (kind === "error") errors.push(desc);
    return t;
  };
  const nextIsQuant = (k) => /[*+?]/.test(src[k] || "") || QUANT_RE.test(src.slice(k));

  while (i < src.length) {
    const c = src[i];
    const start = i;

    if (c === "\\") {
      const e = readEscape(src, i, false);
      if (e.kind === "literal" && e.char !== undefined && src[i + 1] !== undefined && /[^A-Za-z0-9]/.test(src[i + 1])) {
        // Escaped punctuation reads best merged with neighbouring literal text.
        i = e.end;
        addLiteral(start, i, e.char);
        continue;
      }
      push(start, e.end, e.kind, e.kind === "literal" || e.kind === "error" ? e.desc : e.kind === "anchor" ? `Assert ${e.desc}` : `Match ${e.desc}`);
      i = e.end;
      continue;
    }
    if (c === "[") {
      const r = readClass(src, i);
      push(start, r.end, r.kind, r.kind === "error" ? r.desc : `Match ${r.desc}`);
      i = r.end;
      continue;
    }
    if (c === "(") {
      let len = 1, desc, cap = false, name = null;
      const rest = src.slice(i);
      let m;
      if (rest.startsWith("(?:")) { len = 3; desc = "Start a group (not captured)"; }
      else if (rest.startsWith("(?=")) { len = 3; desc = "Look ahead: the following must come next, without consuming it"; }
      else if (rest.startsWith("(?!")) { len = 3; desc = "Look ahead: the following must not come next"; }
      else if (rest.startsWith("(?<=")) { len = 4; desc = "Look behind: the following must come just before this point"; }
      else if (rest.startsWith("(?<!")) { len = 4; desc = "Look behind: the following must not come just before this point"; }
      else if ((m = /^\(\?<([A-Za-z_$][\w$]*)>/.exec(rest))) { len = m[0].length; cap = true; name = m[1]; }
      else if ((m = /^\(\?([imsx-]+):/.exec(rest))) { len = m[0].length; desc = `Start a group with inline flags "${m[1]}"`; }
      else if (rest.startsWith("(?")) { len = 2; push(start, start + 2, "error", "Unknown group type after (?"); i += 2; stack.push({ label: "the group" }); depth++; continue; }
      else { cap = true; }
      let label = "the group";
      if (cap) {
        groupCount++;
        groups.push({ num: groupCount, name, start });
        label = name ? `group ${groupCount} ("${name}")` : `group ${groupCount}`;
        desc = name ? `Start capture group ${groupCount}, named "${name}"` : `Start capture group ${groupCount}`;
      } else if (desc.startsWith("Look")) {
        label = "the lookaround";
      }
      push(start, start + len, "group", desc);
      stack.push({ label });
      depth++;
      i += len;
      continue;
    }
    if (c === ")") {
      if (!stack.length) {
        push(start, start + 1, "error", "A closing ) with no matching (");
      } else {
        const g = stack.pop();
        depth--;
        push(start, start + 1, "group", `End of ${g.label}`);
      }
      i++;
      continue;
    }
    if (c === "|") {
      push(start, start + 1, "alt", "Or: alternatively, match everything after this bar instead");
      i++;
      continue;
    }
    if (c === "*" || c === "+" || c === "?" || (c === "{" && QUANT_RE.test(src.slice(i)))) {
      let len = 1;
      if (c === "{") len = QUANT_RE.exec(src.slice(i))[0].length;
      const q = src.slice(i, i + len);
      const lazy = src[i + len] === "?";
      const prev = tokens[tokens.length - 1];
      if (!prev || prev.kind === "alt" || prev.kind === "quant" || (prev.kind === "group" && prev.text !== ")") || prev.kind === "anchor" && /^[\^$]$/.test(prev.text)) {
        push(start, start + len + (lazy ? 1 : 0), "error", `The quantifier ${q} has nothing to repeat`);
      } else {
        const what = prev.text === ")" ? "the group before it" : "the previous item";
        const how = q === "?" ? "" : lazy ? ", as few times as possible (lazy)" : ", as many times as possible";
        push(start, start + len + (lazy ? 1 : 0), "quant", `Repeat ${what} ${quantDesc(q)}${how}`);
      }
      i += len + (lazy ? 1 : 0);
      continue;
    }
    if (c === ".") {
      push(start, start + 1, "class", dotAll ? "Match any character, including line breaks" : "Match any character except a line break");
      i++;
      continue;
    }
    if (c === "^") {
      push(start, start + 1, "anchor", multiline ? "Assert the start of a line" : "Assert the start of the text");
      i++;
      continue;
    }
    if (c === "$") {
      push(start, start + 1, "anchor", multiline ? "Assert the end of a line" : "Assert the end of the text");
      i++;
      continue;
    }
    i++;
    addLiteral(start, i, c);
  }

  function addLiteral(start, end, ch) {
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === "literal" && prev.end === start && !nextIsQuant(end) && prev._chars !== undefined) {
      prev.end = end;
      prev.text = src.slice(prev.start, end);
      prev._chars += ch;
      prev.desc = `Match ${quoteText(prev._chars)}`;
      return;
    }
    const t = push(start, end, "literal", `Match ${quoteText(ch)}`);
    t._chars = ch;
  }

  // Escapes like \n were pushed with a bare description; prefix them.
  for (const t of tokens) {
    if (t.kind === "literal" && !t.desc.startsWith("Match")) t.desc = `Match ${t.desc}`;
    delete t._chars;
  }
  if (stack.length) errors.push(`${stack.length} group${stack.length > 1 ? "s are" : " is"} never closed with )`);
  return { tokens, groups, errors };
}

/** Expand a String.prototype.replace template for one match. */
function expandTemplate(tpl, m, named) {
  let out = "";
  for (let i = 0; i < tpl.length; i++) {
    const c = tpl[i];
    if (c !== "$" || i === tpl.length - 1) { out += c; continue; }
    const n = tpl[i + 1];
    if (n === "$") { out += "$"; i++; }
    else if (n === "&") { out += m[0]; i++; }
    else if (n === "`") { out += m.input.slice(0, m.index); i++; }
    else if (n === "'") { out += m.input.slice(m.index + m[0].length); i++; }
    else if (/[0-9]/.test(n)) {
      const two = tpl.slice(i + 1, i + 3);
      if (/^[0-9]{2}$/.test(two) && Number(two) >= 1 && Number(two) < m.length) { out += m[Number(two)] ?? ""; i += 2; }
      else if (Number(n) >= 1 && Number(n) < m.length) { out += m[Number(n)] ?? ""; i++; }
      else out += c;
    } else if (n === "<" && named) {
      const close = tpl.indexOf(">", i + 2);
      if (close < 0) { out += c; continue; }
      out += named[tpl.slice(i + 2, close)] ?? "";
      i = close;
    } else out += c;
  }
  return out;
}

const api = { tokenize, expandTemplate, quantDesc };
if (typeof module !== "undefined" && module.exports) module.exports = api;
root.Niyama = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
