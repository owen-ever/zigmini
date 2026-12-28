"""Bug 832, the oracle for Python: for each file named on stdin, every "name.name" range (UTF-16 offsets) and whether Python's own
tokenize has it in a string or a comment. The holes of an f-string count as its text, as codeReader has it."""
import io, json, re, sys, tokenize
NAME = re.compile(r"(?<![\w.$-])[A-Za-z]\w*\.[A-Za-z]\w*")
for path in sys.stdin.read().split("\n"):
    if not path: continue
    try:
        text = open(path, encoding="utf-8", newline="").read()
        compile(text, path, "exec", dont_inherit=True)
        tokens = list(tokenize.generate_tokens(io.StringIO(text, newline="").readline))
    except (SyntaxError, ValueError, tokenize.TokenError, RecursionError):
        print(json.dumps({"path": path, "skip": True})); continue
    lines, at = [], 0
    for line in text.split("\n"): lines.append(at); at += len(line) + 1
    place = lambda pos: lines[pos[0] - 1] + pos[1]
    spans, opened = [], []
    for t in tokens:
        kind = tokenize.tok_name[t.type]
        if kind in ("FSTRING_START", "TSTRING_START"): opened.append(place(t.start))
        elif kind in ("FSTRING_END", "TSTRING_END"): spans.append((opened.pop(), place(t.end)))
        elif kind in ("STRING", "COMMENT"): spans.append((place(t.start), place(t.end)))
    wide = [0]
    for ch in text: wide.append(wide[-1] + (2 if ord(ch) > 0xffff else 1))
    print(json.dumps({"path": path, "ranges": [[wide[m.start()], wide[m.end()], any(a <= m.start() < b for a, b in spans)] for m in NAME.finditer(text)]}))
