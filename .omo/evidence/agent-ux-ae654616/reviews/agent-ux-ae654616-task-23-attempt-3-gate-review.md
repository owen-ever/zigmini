# Task 23 independent AdversarialVerify, attempt 3

## recommendation

**APPROVE** for todo 23 at commit `64cf28e45997c148e50e788b275c97285c50a36b`.

## blockers

`[]` - no reproduced failure of a stated acceptance criterion. There are no needs-fix findings.

- Reviewer task: `st_01a1ab41`, November 5, 2026.
- Reviewed branch: `feat/agent-ux-ae654616-t23`.
- Source root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t23`.
- Report root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`.
- Source remained read-only. This report is the only authored file. No browser tabs, server processes, production APIs, or databases were opened.

## originalIntent

The operator wanted a short, clear, interactive first-use introduction to the whole app, shown once per browser and replayable from Settings. Todo 23 orders seven steps: composer, main/agent sidebar, New session, inbox, Agents, + Agent with knowledge-file context, then Settings. Users interact with the real controls; risky or unavailable actions offer Next. Keyboard progression, Skip, Escape, progress, localization, temporary phone-sidebar disclosure, and clean return to ordinary use are explicit requirements.

## desiredOutcome

A desktop or phone user can complete or leave the walkthrough without sending a message or starting a new engine session inadvertently. A disabled target becoming available must remain usable, and an available target becoming unavailable must gain a working fallback. Switching modes must preserve focus on Skip when the user is there and release the previous mode's temporary interaction state.

## userOutcomeReview

The previously rejected T23-B3 is corrected at the shared mode-transition boundary, `web/tour.js:306-317`. `switchMode()` releases old marks before rendering the new mode, then moves focus only if the previous focus is outside the new cycle. The original disabled-composer reproduction now hides Next, removes inert, focuses the composer, and advances to step 2 on typing. The inverse transition now offers Next and advances safely.

Independent probes exercised both directions on every switchable step, rapid changes within one queued frame, focus on Skip during changes, and advance/Skip/Escape afterward. New session correctly remains in Next mode regardless of disabled state. The previously fixed T23-B1 and T23-B2 remain passing. No live tour focus/inert marks or drawer class remained after the tested exits or completion. No additional acceptance blocker was found; earlier passed items are not reopened as findings.

## Independent verification

### Required commands

Executed once from the source root:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/ui-language.test.ts test/unit/settings-text.test.ts
bunx tsc --noEmit -p .
```

Result: **520 pass, 0 fail, 3,221 expect calls across 33 files; test exit 0; TypeScript exit 0 without diagnostics**. The combined shell command used `&&` and completed successfully. These short commands returned directly; no background result is pending. The worker's recorded 528 count covers 34 files, not this requested 33-file selection.

`git diff --check 64cf28e4^ 64cf28e4` and `git diff --check 4e942c34^ HEAD` passed. Source status before and after verification showed only the pre-existing untracked `node_modules` symlink.

### Adversarial matrix

The file-free probe imported the actual production `installTour`, using the inspected `test/fixtures/tour-dom.ts` fixture. It explicitly delivered mutation notifications and drained queued frames/timers; no sleeps, polling delays, retries, or source substitutions were used.

| Class | Executed cases and outcome |
| --- | --- |
| Both mode directions, every step | Desktop and phone, steps 1-7. Each case went unavailable -> available -> unavailable -> available with a paint after each change. Sidebar used row removal/reinsertion; other targets used disabled state. New session stayed protected in both states. Pass. |
| Rapid toggles | Each matrix case then queued seven availability updates without flushing between them, ending either available or unavailable. The final frame reflected the final state, with a usable progression control and correct shield/inert state. Pass. |
| Focus on Skip | Repeated the matrix with focus on Skip before transitions and before the rapid burst. Skip retained focus after each change. Pass. |
| Both focus directions | At each observed state, Tab and Shift+Tab visited exactly the independently expected controls and wrapped. The real target was focusable when available. Pass. |
| Advance, Skip, Escape | Each combination ended by advancing and completing the remaining steps, clicking Skip, or pressing Escape. This is 2 widths x 7 steps x 2 focus placements x 2 final availability states x 3 exits = 168 cases. Pass. |
| Exit with repaint pending | At each step and width, queued unavailability, exited by Skip or Escape before painting, then flushed. 28 cases; no exception or remaining live marks. Pass. |
| Original T23-B3 | Started with a disabled composer; enabled it mid-step. Next hidden, inert absent, focus in composer, typing advanced to step 2, no send. One separate case. Pass. |
| T23-B1 regression | At step 3 the cycle excludes New session. Direct Enter, Space, legacy Spacebar, and standalone keyup aimed at the protected button are prevented; rotation count remains zero. Included in the matrix. Pass. |
| T23-B2 regression | Main/agent rows remain reachable in both tab directions after fallback recovery; keyboard activation advances. Included in matrix and the required suite. Pass. |
| Cleanup and ordinary key handling | After every exit: tour inactive/hidden, completion flag `1`, no live `[data-tour-focus]`, `[data-tour-inert]`, or `[inert]`, no drawer class, and Tab no longer intercepted. Send and rotation counters remain empty/zero. Pass. |

Observed summary:

```json
{"probe":"original-T23-B3","result":"PASS","inputInertAfterEnable":false,"progressedTo":2}
{"probe":"summary","matrixAndPendingFrameExits":196,"originalB3":1,"result":"PASS"}
```

The 197 cases are controller evidence, not 197 browser runs. The fake DOM explicitly models focusability, inert ancestry, event phases, and native button activation. It does not establish real browser scheduling, trusted-event behavior, or rendering. Removed rows can retain attributes while detached, as already noted in attempt 2; the cleanup assertion concerns the live document and does not claim reclamation of arbitrary retained detached nodes.

### Reproduction script

Run the following JavaScript as a file-free `bun -e` argument in the source root. This is the independently executed matrix, including the original B3 case.

```js
import assert from "node:assert/strict";
import { installTour } from "./web/tour.js";
import { tourPage, press, typeText, FakeEvent } from "./test/fixtures/tour-dom.ts";
let cases = 0;
const q = (p, s) => { const el = p.doc.querySelector(s); assert.ok(el, s); return el; };
const actual = (p, i) => [p.input, p.rows()[0], p.rotate, p.toggleInbox, p.toggleAgents, p.doc.querySelector("#pe-new"), p.toggleSettings][i];
function act(p, tour, key = "Enter") {
 const i = tour.step(); const next = q(p, ".tour-next");
 const el = next.hidden ? actual(p, i) : next;
 assert.ok(el && el.focusable(), `unusable progression at ${i + 1}`);
 el.focus(); assert.equal(p.doc.activeElement, el);
 if (i === 0 && next.hidden) typeText(p.doc, el, "x"); else press(p.doc, el, key);
 p.win.flush(); assert.equal(tour.step(), i === 6 ? -1 : i + 1);
}
function setup(phone, i) {
 const p = tourPage({phone}); const tour = installTour(p.doc, p.win, p.storage); tour.start();
 for (let n = 0; n < i; n++) act(p, tour);
 assert.equal(tour.step(), i); return {p, tour};
}
function controller(p, i) {
 const rows = p.rows().map(el => ({el, parent: el.parent}));
 const target = actual(p, i);
 return (available) => {
  if (i === 1) { for (const {el, parent} of rows) { if (available) parent.append(el); else el.remove(); p.win.mutate(parent); } }
  else { target.disabled = !available; p.win.mutate(target); }
 };
}
function check(p, tour, i, available, preserveSkip = false) {
 const next = q(p, ".tour-next"), skip = q(p, ".tour-skip");
 const fallback = i === 2 || !available;
 assert.equal(tour.step(), i); assert.equal(next.hidden, !fallback);
 assert.equal(q(p, ".tour-shield").hidden, !fallback);
 const targets = i === 1 ? [q(p,"#conv-list"), q(p,"#agent-group")] : [actual(p,i)];
 for (const target of targets) assert.equal(target.hasAttribute("inert"), fallback);
 if (preserveSkip) assert.equal(p.doc.activeElement, skip);
 const expected = fallback ? [next, skip] : [...(i === 1 ? p.rows() : [actual(p,i)]), skip];
 assert.ok(expected.includes(p.doc.activeElement));
 assert.ok(p.doc.activeElement.focusable());
 for (const backwards of [false,true]) {
  expected[0].focus();
  for (let n = 1; n <= expected.length; n++) {
   const index = backwards ? (expected.length - n % expected.length) % expected.length : n % expected.length;
   const e = press(p.doc, p.doc.activeElement, "Tab", backwards);
   assert.equal(e.down.defaultPrevented,true); assert.equal(p.doc.activeElement, expected[index]);
  }
 }
}
function clean(p, tour) {
 assert.equal(tour.active(),false); assert.equal(q(p,"#zgw-tour").hidden,true);
 assert.equal(p.doc.querySelectorAll("[data-tour-focus], [data-tour-inert], [inert]").length,0);
 assert.equal(p.app.classList.contains("tour-drawer"),false);
 assert.equal(p.storage.getItem("zgw.tour.done"),"1");
 assert.equal(press(p.doc,p.doc.activeElement,"Tab").down.defaultPrevented,false);
 assert.equal(p.rotated(),0); assert.deepEqual(p.sent(),[]);
}
for (const phone of [false,true]) for (let i=0;i<7;i++) {
 for (const preserveSkip of [false,true]) for (const finalAvailable of [false,true]) for (const exit of ["advance","skip","Escape"]) {
  const {p,tour}=setup(phone,i); const set=controller(p,i);
  for (const available of [false,true,false,true]) {
   if (preserveSkip) q(p,".tour-skip").focus();
   set(available); p.win.flush(); check(p,tour,i,available,preserveSkip);
  }
  if (preserveSkip) q(p,".tour-skip").focus();
  for (const available of [false,true,false,true,false,true,finalAvailable]) set(available);
  p.win.flush(); check(p,tour,i,finalAvailable,preserveSkip);
  if (i===2) for (const key of ["Enter"," ","Spacebar"]) {
   const events=press(p.doc,p.rotate,key); assert.equal(events.down.defaultPrevented,true); assert.equal(events.up.defaultPrevented,true);
   assert.equal(p.doc.dispatch(p.rotate,new FakeEvent("keyup",{key})).defaultPrevented,true);
   assert.equal(p.rotated(),0);
  }
  if(exit==="advance") { act(p,tour,phone?" ":"Enter"); while(tour.active()) act(p,tour); }
  else if(exit==="skip") q(p,".tour-skip").click();
  else press(p.doc,p.doc.activeElement,"Escape");
  p.win.flush(); clean(p,tour); cases++;
 }
 console.log(JSON.stringify({probe:"mode-switch-matrix",phone,step:i+1,cases:12,result:"PASS"}));
}
for (const phone of [false,true]) for(let i=0;i<7;i++) for(const exit of ["skip","Escape"]) {
 const {p,tour}=setup(phone,i); const set=controller(p,i); set(false);
 if(exit==="skip") q(p,".tour-skip").click(); else press(p.doc,p.doc.activeElement,"Escape");
 p.win.flush(); clean(p,tour); cases++;
}
const p=tourPage(); p.input.disabled=true; const tour=installTour(p.doc,p.win,p.storage); tour.start();
assert.equal(q(p,".tour-next").hidden,false); assert.equal(p.input.hasAttribute("inert"),true);
p.input.disabled=false; p.win.mutate(p.input); p.win.flush();
assert.equal(q(p,".tour-next").hidden,true); assert.equal(p.input.hasAttribute("inert"),false); assert.equal(p.doc.activeElement,p.input);
act(p,tour); assert.equal(tour.step(),1); tour.skip(); clean(p,tour);
console.log(JSON.stringify({probe:"original-T23-B3",result:"PASS",inputInertAfterEnable:false,progressedTo:2}));
console.log(JSON.stringify({probe:"summary",matrixAndPendingFrameExits:cases,originalB3:1,result:"PASS"}));
```

## Executor evidence audit

`task-23-b3-before.txt` records real failures for unavailable-to-available composer and late-sidebar recovery against `95d6c8c2`. Its enabled-to-disabled test initially fails earlier on a Korean-particle assertion while the test language differs; that particular historical failure is not proof of the inverse-transition defect. The committed guard now checks the changed name rather than assuming that language. The inverse behavior was independently exercised in this review.

`task-23-b3-after.txt` is consistent with the current guards and independent successful run. The new guards test installed-controller focus and actual progression, not only a mode value.

`task-23-mutation.txt` names final seeds `823588747` and `797784309`. I inspected the referenced JSON metadata, sampled results, full-run transition-related entries and survivor field, and counted 153 killed verdicts in the full-run artifact. The artifacts record 153/153 and 16/16 killed, with no survivors. The regions now include `hitMode`, `switchMode`, and `paint`. This is inspected mutation evidence, not a newly executed mutation run; totals alone were not used to approve behavior. Duplicate copies under `.omo/evidence/mutation/` were inventoried but not independently compared byte for byte.

The existing `task-23-qa.txt` matrix and `task-23-qa-keyboard.json`, together with the actual browser QA runner, establish what the earlier Aside run attempted. It uses real page keyboard calls for desktop progression, whereas this review uses a modeled controller fixture. I visually opened the main-row focus, protected-step Next focus, phone sidebar, and finished Settings captures. They show readable framing and focus without an obvious overlap. These captures predate `64cf28e4`; they corroborate existing layout and prior keyboard behavior, not fresh browser recovery under the B3 fix.

## Direct remove-ai-slops and programming review

Loaded both actual skills from the installed `omo-ai/plugin/skills/` directory, plus `programming/references/typescript/README.md`. Applied their criteria directly to the fix diff, full tour controller, tests, guards, fixture, and QA runner. The user explicitly permits only the report write. Thus the skill instruction "When found, do NOT just flag it. Execute a full modular refactoring" in `remove-ai-slops/SKILL.md` does not authorize source changes here. Likewise style or alternative architecture is a NOTE under this gate's explicit approval rule, not an invented acceptance blocker.

- **Root cause and scope:** The fix is at the common mode-change seam, not repeated at individual controls. It covers both directions. No unrelated production parser, normalization, compatibility layer, dependency, or feature was introduced.
- **Excessive/useless tests:** The new three guards cover genuine transitions. Their cases are long and combine focus, visual attributes, and progression; the inverse guard also combines name refresh with fallback. This makes failures less focused, but the tests observe relevant behavior and are not useless. NOTE: `test/unit/tour-web.guards.ts:238-295`.
- **Deletion-only/removal tests:** None added. Asserting removal of inert is coupled to the user being able to focus and progress, rather than merely celebrating a deletion. Statement-deletion mutation operators are not deletion-only acceptance tests.
- **Tautology and implementation mirroring:** The expected progression/focus outcomes are independent of the implementation output. The fake DOM has its own selector parsing and event/focus model, with type assertions adapting it to browser interfaces (`test/unit/tour-web.guards.ts:28`). This creates maintenance cost and limits the proof to modeled behavior. Existing source-text wiring tests at `test/unit/tour-web.test.ts:40-70` also pin spelling, counts, markup formatting, and CSS placement rather than interactions. These are NOTES, not new blockers.
- **Prose and copy:** The new name check asserts dynamic identity substitution, not an exact instruction sentence. Existing dictionary checks compare keys/placeholders and shipped copy. The bilingual sentences were read directly rather than treating those checks as proof of language quality.
- **Unnecessary extraction:** `switchMode` is a small single-caller helper; inlining would be a reasonable simplification. It has a clear local lifecycle purpose and introduces no broad abstraction. NOTE at `web/tour.js:307` only.
- **Comments, duplication, complexity, dead code:** No new dead production path, duplicate per-target workaround, broad catch, redundant normalization, or speculative boundary defense was found. The controller and custom test fixture are large modules and the guards contain multi-action assertions, which exceed the skills' preferred module/test shape. Those are maintenance notes, not stated todo-23 outcome failures.
- **Type/async discipline:** The existing DOM casts/non-null assertions remain; the fix adds no suppression or widened public type. Frame cancellation was exercised by 28 exits with repaint pending. The changed tests use explicit event delivery/queue flushing rather than timing luck. The mutation sampler is intentionally seeded and records its seed; it is not retry-to-green.
- **False confidence:** Green broad tests, mutation totals, and old screenshots were not substituted for the original reproduction or all-step transition probes. Browser timing and trusted activation remain separately identified evidence gaps.

Both prior gate reports explicitly cover the requested skill perspectives, including excessive tests, implementation mirroring, tautology, deletion-only tests, unnecessary extraction, determinism, and false confidence. Their direct checks were read, not substituted for this review. No separate task-23 code-review report was supplied or found in the inspected review directories/searches, so separate code-review coverage cannot be confirmed. The prior reviewers reported the skills unavailable; this session located and loaded them. That difference does not change the reproduced behavioral evidence.

## Checked artifact paths

Paths are under the source root unless marked report root. Reading scope is explicit where partial.

- Report root: `.omo/plans/agent-ux-ae654616.md`, IS-23, must-have/boundary clauses, verification strategy, and complete todo 23 at lines 440-448.
- Report root: `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-23-gate-review.md` and `agent-ux-ae654616-task-23-attempt-2-gate-review.md`, complete reports.
- Complete `web/tour.js`, `web/tour.d.ts`, `web/i18n/tour.js`; integration diff for `web/app.js`, `web/index.html`, `web/style.css`, and `web/i18n/main.js` across the feature's three commits.
- Complete `test/fixtures/tour-dom.ts`, `test/unit/tour-web.guards.ts`, `test/unit/tour-web.test.ts`, `test/mutation/tour-web.test.ts`; `test/fixtures/tour-web-qa.ts:1-330`, including its browser interaction and keyboard matrix.
- `.omo/evidence/agent-ux-ae654616/task-23-b3-before.txt`, `task-23-b3-after.txt`, `task-23-mutation.txt`, `task-23-qa.txt`, and the summary/visible portions of `task-23-qa-keyboard.json` returned by the reader. The text QA matrix supplies the detailed checks where the JSON reader elided entries.
- `.omo/evidence/agent-ux-ae654616/2026-11-05T102750.342Z-tour-web-seed797784309.json`, complete; `2026-11-05T102721.236Z-tour-web-seed823588747.json`, metadata, final results, relevant transition entries, all killed-verdict count, and survivor field.
- Visually inspected `.omo/evidence/agent-ux-ae654616/task-23-fix-2-row-focus.png`, `task-23-fix-3-shield-focus.png`, `task-23-mobile-2-sidebar.png`, and `task-23-fix-7-done.png`. Other task-23 captures were inventoried, not individually viewed.
- Installed skill files: `omo-ai/plugin/skills/remove-ai-slops/SKILL.md`, `omo-ai/plugin/skills/programming/SKILL.md`, `omo-ai/plugin/skills/programming/references/typescript/README.md`, and the provided Bun skill.
- Git metadata, changed-path inventory, current fix production/test diffs, feature integration diff, whitespace checks, and source status.

## Provenance and exact evidence gaps

All three feature/fix commits (`4e942c34`, `95d6c8c2`, `64cf28e4`) name `owen-ever <215776236+owen-ever@users.noreply.github.com>` as author and committer. Their full messages have no Co-authored-by trailer. Scoped text search of the tour modules, declarations, test/QA files, task-23 evidence, and tour mutation JSON found no absolute home paths or Co-authored-by text. The separately inspected integration diff contains neither. Binary PNGs were skipped by text search. This is not the repository-wide private-string gate.

Exact unverified items:

1. No fresh browser, screen-reader, or tab-close/reopen run, per the no-tabs instruction. There is no B3 browser capture in the supplied artifacts. The B3 reproduction and expanded matrix are controller-level evidence.
2. Mutation execution was not rerun; referenced final artifacts were inspected. No full `test:all`, repository-wide security scan, lint run, or LSP diagnostic run was performed. The requested compiler and focused unit checks passed.
3. No dedicated task-23 notepad path or separate code-review report was supplied or found in the inspected locations. No missing prose artifact is treated as a feature failure without a stated criterion requiring it.
4. This tool surface supplies no JS eval/toolkit-status or todo tool. The user's explicit report-only destination was used rather than inventing a currentAttemptDir.
5. The fake DOM does not automatically issue browser mutation records or native focus adjustment; the probe explicitly notifies its observer and checks focusability. The real browser's complete event-loop behavior remains outside this run.

These gaps are NOTES, not evidence of a failed success criterion. The independent checks close T23-B3 while retaining B1/B2, and no in-scope needs-fix remains.

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "recommendation": "APPROVE",
  "goalId": "agent-ux-ae654616-task-23",
  "attempt": 3,
  "commit": "64cf28e45997c148e50e788b275c97285c50a36b",
  "blockers": [],
  "findings": [],
  "checks": {
    "unitTests": { "passed": 520, "failed": 0, "files": 33, "exitCode": 0 },
    "typecheckExitCode": 0,
    "controllerCases": { "passed": 197, "failed": 0 },
    "T23-B1": "PASS",
    "T23-B2": "PASS",
    "T23-B3": "PASS",
    "liveMarksAfterExit": "none"
  },
  "freshBrowserRun": false
}
```
