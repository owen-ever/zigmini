# Bug 503 verification

- Base: `ba9b1c13403e63aa4e7d774952e4806235bccc7c`. Bun 1.4.2.
- Actual implementation session: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6.2-sol-ultrafast`, checked directly in the running session.
- Red: `bun test ./test/unit/diagram-web.test.ts -t "bug 503"` exited 1 before the tokenizer change. The table test received `2<del>15, 17</del>19` and `1, 16, 20<del>22, 최종 확인 F1</del>F4`.
- Green: `bun test ./test/unit/diagram-web.test.ts ./test/unit/question-card-markdown-web.test.ts` passed 63 tests. Both reported cells showed the literal ranges. Cases also covered prose, home paths, intentional strikethrough, escapes, code spans and fences.
- Browser: the official Aside REPL did not offer a verified no-focus tab path. BrowserSkill had no running daemon. An owned headless Chrome profile loaded the shipped renderer, vendored Marked, DOMPurify and CSS on a local fixture. The table DOM retained both ranges; its only `<del>` contained `완료` and had computed `line-through`. DOMPurify removed the sample event attribute. A diagram still rendered. The browser checks passed; the wrapper exited 1 when profile cleanup failed. A separate cleanup removed the owned profile and fixture after confirming Chrome had stopped.

## Mutation evidence

`ZGW_MUTATION_SEED=3942509614 bun run test:mutation diagram-web question-card-markdown-web`, inside the mutation heavy slot and a clean environment. Exit 0; 2 files passed; 0 survivors. All six new cases were in the watcher suite.

- Shared renderer: 19/19 killed from 28 candidates (plus four pre-existing exclusions). The seeded diagram mutant suffixes were `15, 2, 12, 1, 4, 3, 16, 13, 9, 0, 24, 14, 28, 20, 8, 19`. The three tokenizer mutants were all run:
  - Always defer to Marked: killed by the reported table cells.
  - Never defer to Marked: killed by the intentional double-tilde case.
  - Defer on one tilde: killed by the reported table cells.
- Question-card runner: 16/16 killed from 39 candidates. Selected operator and line pairs: `app.js` 724 statement-drop, 4624 logical-flip, 4217 parts-to-title, 709 class-drop, 4277 statement-drop, 710 statement-drop, 722 header-bracket-drop and statement-drop, 1010 condition-flip and statement-drop, 711 statement-deletion, 716 permission-flip; `decisions.js` 398 two boolean-flips and equality-flip, 397 equality-flip.
- The pre-existing diagram exclusion 25 refers to an assignment already removed. It does not target bug 503. No new equivalence exclusion was added.

## Guard reinforcement (line breaks and more tilde cases)

- Base: origin/dev `1991df8f1c06b16721de6a9e153f4a80ecbde61d`, branch `test/bug503-guards`. Bun 1.4.2. Tests only; `web/diagram.js` unchanged.
- Gap: no guard had a single newline inside a paragraph, so `breaks: true` to `breaks: false` survived every guard.
- New cases in the bug 503 table (`test/unit/diagram-web.guards.ts`). Expected HTML came from the current renderer and matches the intended behavior:
  - `a ~~~x~~~ b` -> `<p>a ~~~x~~~ b</p>` (inline three-tilde run stays literal, no `<del>`).
  - `**2~15, 17~19**` -> `<p><strong>2~15, 17~19</strong></p>`.
  - `2~15\n17~19` -> `<p>2~15<br>17~19</p>`.
  - `~~a\nb~~` -> `<p><del>a<br>b</del></p>`.
  - With `breaks: false` the last two render `\n` instead of `<br>`.
- Mutation test (`test/mutation/diagram-web.test.ts`): the tokenizer group became `MARKED_REPLACEMENTS` and gained `['breaks: true', 'breaks: false']`. Every seed runs this whole group, so mutant ids changed from `diagram-web-tilde-N` to `diagram-web-marked-N`; the new mutant is `diagram-web-marked-3` (line 85).
- Unit: `bun test ./test/unit/diagram-web.test.ts ./test/unit/question-card-markdown-web.test.ts` passed 67 tests (63 before plus 4). `bun run typecheck` exit 0.

### Breaks mutant before and after

Both runs: `ZGW_MUTATION_SEED=344915503 bun test ./test/mutation/diagram-web.test.ts`, mutation heavy slot, clean environment.

- Before the new guards (mutation test already changed, guards unchanged): exit 1, `killed=19/20`. Only survivor: `diagram-web-marked-3` `breaks: true` -> `breaks: false`, `killedBy: null`.
- After the new guards: exit 0, `killed=20/20`. `diagram-web-marked-3` killed by `bug 503 preserves single tildes across a line break`.

### Mutation run with a new random seed

`ZGW_MUTATION_SEED=1957456528 bun run test:mutation diagram-web question-card-markdown-web`, mutation heavy slot, clean environment. Exit 0, `MUTATION_RUN files=2 passed=2 failed=0 timedOut=0 notRun=0`. 0 survivors.

- Shared renderer: 20/20 killed from 29 candidates (four pre-existing exclusions, none new). All four `marked` mutants ran: 0 and 2 killed by the reported table cells, 1 by the intentional strikethrough case, 3 by the line-break case. Seeded diagram suffixes: `15, 1, 4, 5, 19, 21, 7, 14, 27, 2, 6, 13, 12, 28, 9, 23`.
- Question-card runner: 16/16 killed from 39 candidates. Operator and line pairs: `app.js` 722 statement-drop, 716 statement-deletion, 4282 condition-flip, 724 condition-flip, 711 statement-deletion, 724 hint-trim-drop, 4282 statement-drop, 4217 statement-drop, 4624 logical-flip, 716 permission-flip, 1010 permission-drop, 723 markdown-to-text, 724 statement-drop; `decisions.js` 396 ternary-swap, 398 boolean-flip, 417 statement-deletion.
- This change adds 4 guard cases and 1 mutant; the mutant is a real source change, run on every seed.
