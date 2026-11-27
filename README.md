# Niyama

A regex workbench that highlights matches as you type and explains your pattern one token at a time.

## The name

*Niyama* (नियम) is Sanskrit for a rule, law or fixed pattern. A regular expression is exactly that: a rule that text either follows or doesn't.

## Features

- Live match highlighting in the test text, with each capture group shaded in its own colour and alternating shades for adjacent matches.
- Flag toggles for `g i m s u v y`.
- A plain-English explanation of the pattern, produced by a small hand-written tokenizer (`regex.js`). It understands literals, escapes (`\d \w \s \b \xHH \u{...} \p{...} \cX`), character sets with ranges and negation, all group kinds (capturing, named, non-capturing, lookahead, lookbehind, inline flags), quantifiers including lazy ones, alternation and back-references. Hovering or focusing a line highlights that token in the coloured pattern strip.
- Capture groups table: every match with its index range and each group's value, named groups labelled.
- Replace preview supporting `$1`, `$<name>`, `$&`, `` $` ``, `$'` and `$$`, with replaced text marked.
- Runaway patterns are run in a Web Worker and stopped after 1.5 seconds, so `(a+)+$` won't freeze the tab.
- Cheat sheet: select a token to insert it at the cursor.
- Saved patterns (with flags, replacement and test text) in `localStorage`. The current session is also restored on reload. All storage access is guarded, so private windows and blocked storage still work, just without persistence.
- Light and dark themes, keyboard accessible, responsive down to 375px.

## Run locally

Open `index.html` in a browser. No build step and no dependencies. Or serve the folder:

```sh
python -m http.server 8000
# visit http://localhost:8000
```

It's a static site and GitHub Pages ready.

## Usage

The page opens with a date pattern against a few log lines:

```
Pattern:     (?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})   flags: g
Replacement: $<day>/$<month>/$<year>
```

Result summary: `4 matches, 3 groups`. Replace preview:

```
14/03/2026 deploy api-gateway v4.2.0 ok
15/03/2026 rollback billing v1.9.3 (error rate 4.1%)
Invoice due 01/04/2026, paid 29/03/2026.
Not a date: 2026-3-7 or 26-03-14
```

The tokenizer also works from Node:

```sh
$ node -e "const R=require('./regex.js'); for (const t of R.tokenize(String.raw\`colou?r\b\`).tokens) console.log(t.text.padEnd(6), t.desc)"
colo   Match the text "colo"
u      Match "u"
?      Repeat the previous item zero or one time (optional)
r      Match "r"
\b     Assert a word boundary (between a word character and a non-word character)
```

A longer example, `^[\w.+-]+@[a-z]+\.com$`, explains as:

```
^           Assert the start of the text
[\w.+-]     Match one character: any word character, ".", "+" or "-"
+           Repeat the previous item one or more times, as many times as possible
@           Match "@"
[a-z]       Match one character: a to z
+           Repeat the previous item one or more times, as many times as possible
\.com       Match the text ".com"
$           Assert the end of the text
```

Matching itself always uses the browser's own `RegExp`, so what you see highlighted is exactly what your JavaScript will do. The tokenizer is only used for the explanation.

## License

MIT, see [LICENSE](LICENSE).
