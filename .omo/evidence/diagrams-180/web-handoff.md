# Web diagram handoff

Date: 2026-10-23. Local web implementation and self-check complete, including
the parent-requested skip-level routing correction. Actual browser/source/
copy/reference QA remains with the parent.
Owned tree: `~/Developer/zigmini-diagrams-78cbbf36`.
Branch: `feat/chat-diagrams-180`.
Base: `55fd077a29e5084f84123f5c6cd498918d93a984`.
The fixed `implementation-contract.md` was followed without contract changes.

## Skip-level correction

The current `web/diagram.js` routes an edge that skips a level through
`gutter = right + 12`, outside the rightmost measured native node box.
The grid reserves 24px of right padding. Horizontal entry/exit segments stay
in row gaps; the source exit uses the maximum bottom of its source row.
The concrete A-to-C plus A-to-B-to-C graph and expected behavior are in
`web-skip-level.md`.

A new guard runs the actual createDiagram source with deterministic geometry
at normal and 1.5 text sizes and tests segment intersection against all node
boxes. Three source mutants disable the gutter, move it into a box, or move
the entry bend through the target box; all three were killed by this guard.
Current results: 46 unit cases pass, repaired typecheck exits 0, and all
25 source mutants are killed with seed `1125640486`.

The diagram module API/declaration, app call boundary, dataset.raw and
reference code were not changed by this correction. The parent retains
actual source/copy/reference and browser QA ownership.

## Files

- `web/diagram.js`: strict bounded JSON parser; Kahn maximum-parent-depth
  traversal; actual top-level marked token recognition; inert native DOM
  figure, native selectable labels, SVG connectors and source foldout.
- `web/diagram.d.ts`: narrow module declarations for existing TS tests.
- `web/app.js`: one import and one renderer delegation. `dataset.raw`, existing
  link decoration, source/reference transport and message callers remain intact.
- `web/style.css`: intrinsic grid, inherited text sizing, existing theme tokens,
  bounded 24rem scroll viewport, focus styles and native source summary.
- `web/DESIGN.md`: component, spacing, scroll, text, accessibility and QA contract.
- `test/unit/diagram-web.guards.ts`, `test/unit/diagram-web.test.ts`: 46 cases.
- `test/mutation/diagram-web.test.ts`: seeded bounded real-source mutations using
  the existing supervised runner.
- `web-mutation.md` in this evidence directory: seed, all executed mutations,
  exclusions and first-failure/repair evidence.
- `web-skip-level.md`: the concrete parent QA graph and regression explanation.

No commits, pushes, dependency changes, engine changes, version changes,
production processes, paid provider requests or phone operations were made.
Other lanes' files in this shared tree were not edited.

## Mechanism and compatibility

The actual installed web parser is vendored marked 18.0.14. The renderer uses
its whole-message lexer, inspects only top-level code tokens, and checks their
complete exact raw triple-backtick fences. It does not select HTML code nodes.
Indented/nested/tilde/four-backtick/unknown/unfinished inputs retain their
ordinary source rendering. Complete invalid JSON, unknown versions, cyclic
graphs and oversized bodies also remain visible as ordinary code.

Ordinary token runs still pass through the same marked parser options
(`gfm: true`, `breaks: true`) and DOMPurify. The lexer resolves reference links
for the whole message before token runs are separated. Unit guards compare
ordinary table/code/image/HTML/link parsing with the existing parser output.
CRLF source spans are recovered from the original text before body-size
validation; source foldouts retain that original complete fence.

Graph layout was inspected in the real implementation and exercised through
the traversal guard: roots/disconnected nodes at level zero, maximum parent
depth, and original input order within each level. Native max-content grid
cells own label dimensions. ResizeObserver measures the actual native text
boxes to draw inert numeric SVG paths. Labels never enter HTML/SVG markup.
The viewport is focusable and named; hidden native relationship text exposes
edge direction. Source details keep their local open state on rerender.
Observers disconnect on rerender or detached-stage notification.

## Commands and observed results

All commands below ran from the owned tree and used shared slots.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- sh -c 'bun test test/unit/diagram-web.test.ts && bun run typecheck'
```

The corrected routing run passed 46 unit cases, 0 failed, in 37 ms.
Its combined command exited 1 because TypeScript reported TS7022 for the
new guard's inferred `crosses` variable. An explicit `boolean` annotation
repaired that type error; it changes no emitted runtime code.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run typecheck
```

The repaired `tsc --noEmit` run exited 0. The 46-case runtime evidence above
and the mutation evidence below remain valid after the type-only annotation.
Earlier implementation checks passed 44, then 45 cases; no assertion was
removed or weakened.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_COUNT=32 bun run heavy mutation -- bun run test:mutation diagram-web
```

Final exit 0: seed `1125640486`, 25/25 actual source mutations killed,
zero survivors/timeouts. Mutation test: 1 pass, 0 fail. This includes all
three routing mutations and the 22 previous parser/traversal mutations.
The first mutation failure and its repair are retained in `web-mutation.md`.

`git --no-pager diff --check` exited 0. Source inspection found no TODO,
FIXME, skipped/only tests, fixed sleeps or timer-dependent new unit guards.
LSP could not initialize: workspace TypeScript 7.0.2 has no `tsserver.js`;
the CSS Biome server is not installed. No new tooling was installed.
The existing compiler command supplied the available type-check evidence.

## Resource checks and cleanup

Disk checks before/after the routing runs showed approximately 45 GiB available.
Visible Bun process RSS was small in the final process check (about 46 MiB
maximum); no large Bun/Node process appeared in the filtered snapshots.
`fseventsd` was not visible in the process listing available to this task,
so its CPU/RSS cannot be claimed as measured. Shared-slot admission waited
for other lanes and enforced total/test/mutation limits.

All owned test and mutation commands finished. The existing mutation runner
removed its temporary copies. This lane opened no gateway, browser, emulator
or persistent watcher. An owned Git pager that blocked a read-only diff probe
was terminated; a subsequent no-pager diff check completed successfully.

## Parent verification still required

This is a local web self-check handoff, not a browser QA or release approval.
The parent owns actual UI inspection and the single final reviewer:

- Real chat at 1440, 390 and 320 widths, existing light/dark themes, normal
  and enlarged text; inspect native label bounds and SVG connector alignment.
- Streaming completion, final/history rendering, source foldout/copy,
  ordinary table/code/image compatibility, selection and message references.
- Keyboard scroll/focus, source summary target, scroll chaining, edge
  descriptions and observer cleanup during real conversation changes.
- Integrated `test:all`, transport/persistence/authorization checks and fixed
  repository security commands over source/evidence/build artifacts.

No remaining local parser/test blocker is known. Actual DOM geometry,
screen-reader behavior, clipboard interaction and browser screenshots were
not exercised in this lane and must not be reported as passed from these tests.
