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
