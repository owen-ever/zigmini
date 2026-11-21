# Port decisions: memory-receipts (patch 9 of 13), OMO 5.1.51 -> 5.1.79

Source bug: 300 (memory estimate without agreement receipts). Touches only
`omo-ai/plugin/extensions/omo.js`, a single minified line, inside one function.

## File: omo-ai/plugin/extensions/omo.js

### What upstream changed between 5.1.51 and 5.1.79

The byte-estimate function (`L1` in 5.1.51) was renamed by the 5.1.79 minifier to `z6`,
and its filter helper from `z1` to `F6` (pure cosmetic renames from a different build,
same logic, confirmed byte-for-byte identical bodies once names are normalized).

Upstream also added a new caching wrapper around it that did not exist in 5.1.51:

```
async function L6(e,t,n){let r=n.get(t);if(void 0!==r)return r;let i=await z6(e,t);return n.set(t,i),i}
```

`L6` calls `z6` once per `(commit, cache-map)` pair and remembers the result. This
matches the GUESS already on record in `context.md`/the README ("an estimate cached
under `system-token-estimate` for an unchanged memory revision may show the old value
until the memory changes") -- that caching layer is exactly this `L6` wrapper, now
confirmed by reading the 5.1.79 source rather than guessed.

### What the gateway patch does (5.1.51)

`omo-5.1.51-memory-receipts.patch` changes only the body of `L1`/`z6`: instead of
summing the raw byte length of every `system/*.md` file verbatim, the line for
`system/agreements.md` is first split on lines, the lines that the receipt-detector
`$F` recognizes (after trimming) are dropped, and only the remaining lines are
measured. `$F` is `function $F(e){if(e.startsWith(TF))return AF.exec(e)?.[1]}` with
`TF = "<!-- agreement-event:"` and `AF = /^<!-- agreement-event: ([0-9a-f]{64}) -->$/`
-- the hidden receipt-marker lines the memory tool appends after accepting an
agreement. This stops those receipt lines from inflating the "system memory exceeds
advisory" warning and the per-request memory-pressure note.

### Resolution

Keep the upstream caching wrapper `L6` untouched (it does not conflict with the
gateway behavior; it just memoizes whatever `z6` returns per commit). Apply the same
transformation the gateway patch applied to `L1`'s body, to `z6`'s body, renaming only
the two identifiers that changed name under 5.1.79's minifier:

- `$F` (5.1.51) -> `NW` (5.1.79): confirmed identical implementation,
  `function NW(e){if(e.startsWith(MW))return RW.exec(e)?.[1]}` with
  `MW = "<!-- agreement-event:"` and
  `RW = /^<!-- agreement-event: ([0-9a-f]{64}) -->$/` -- byte-identical prefix and
  regex to 5.1.51's `TF`/`AF`, only the generated names differ. Checked that `NW` is
  defined exactly once in the 5.1.79 bundle and both are top-level function
  declarations in the same flat module scope as `z6`, so no shadowing or scope issue.
- `z1` (5.1.51) -> `F6` (5.1.79): upstream's own rename, already present and used by
  `z6`'s existing filter call; untouched by the gateway patch itself, so just kept as
  `F6` in the resolved body.

Resolved body (`resolved/omo-ai/plugin/extensions/omo.js`, via a `.replace.json`
block since the file is one 1.5 MB minified line):

```
async function z6(e,t){let n=(await e.lsTree(t)).filter(F6);if(0===n.length)return 0;let r=(await Promise.all(n.map(async n=>{let r=await e.show(t,n);return"system/agreements.md"===n?r.split(/\r?\n/).filter(e=>void 0===NW(e.trim())).join("\n"):r}))).reduce((e,t)=>e+Buffer.byteLength(t,"utf8"),0);return Math.floor(r/4)}
```

This keeps both behaviors at once: upstream's per-commit caching (`L6` wraps `z6`
unchanged) AND the gateway's receipt-line exclusion (now inside `z6`'s body). The
cache stores whatever `z6` returns, so a cached value already reflects the
receipt-stripped byte count -- same cache-staleness characteristic noted in the
README's GUESS, not changed by this port.

No other hunk in this patch; no file was moved; nothing is absorbed by upstream
(upstream's caching addition is a different concern from the receipt exclusion, so it
does not implement the fix itself -- the receipt-stripping logic is still only present
once the gateway patch is applied).

### Why this is correct and not just a clean text merge

`git merge-file --diff3` reported a real conflict on this single hunk because the
whole 1.5 MB line differs between `base`/`current` (upstream changed far more than
this one function elsewhere in the same line) even though this function's own
substring is otherwise untouched aside from the rename. The fix required reading both
versions by meaning (locating the renamed function and its renamed dependencies by
structure, not by name) rather than trusting a textual 3-way merge of a single
minified line.

Round trip verified by `bun port.ts emit 9` (`ok: true`); no conflict markers remain
in `resolved/`.
