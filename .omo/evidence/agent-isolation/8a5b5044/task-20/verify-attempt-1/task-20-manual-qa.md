# Todo 20 independent verification, attempt 1 (manual QA matrix)

Verifier: omo senpi-task child st_01a22b7a (claude-opus-5-5), 2026-11-30. Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t20,
HEAD 3d7344f8, todo 20 uncommitted. The 11 changed files hash the same before and after this verification (sha256 prefixes 6120af99d0d2 69be4e6f7b6f
b9d66c3fe5aa 303a347a0e26 98d051933f21 685acabfcce3 f1fa8c0efb0b 9800bfe2d046 a6cba39761c0 2bc9c92d23c1 eec20f6d4736 = doneclaim.json sourceSha256).

Verdict: **needs-fix** (confidence 0.8). Every todo-20 QA case the executor claimed reproduces fail-first on 3d7344f8 and passes on the final bytes with the
same effects, and every gate holds. Two bypasses stay open, and both fall inside the plan's own QA-T20-A and B03/B05 wording: a DNS name that resolves to
loopback reaches the unauthenticated gateway admin page (V20-1), and three common markup patterns get around the click-destination binding on the real
browser (V20-2).

## Setup
- Owned scratch root ~/Developer/zigmini-gateway-wt/t20-verify-root (OWNER marker), removed at the end. Engines built there with the gateway's own
  buildPatched from the read-only shared stock 5.1.79 (probes/build-engine.ts.txt): rev-3 5.1.79-zgw.3 (patches of 47607f41, cache key 4bd5aba13b689e01)
  as AGENT_TOOL_ENGINE_SOURCE, and rev-7 5.1.79-zgw.7 (the tree's manifest, key a08207ad32a97e5e) for the rev-7 gate. ZGW_CONTRACT_ENGINE_CACHE = the owned
  zgw-contract-engine folder.
- Copies: `prefix` = git archive 3d7344f8 plus only the 7 new/changed test and fixture files (the executor's fail-first method); `fin` = git archive
  3d7344f8 plus the 11 changed files (diff -rq against the worktree: identical); `fing` = a `git clone --shared` of the worktree at 3d7344f8 plus the
  11 files, for the tests that need .git; `m1`-`m3` = manual mutants; `t16p` = fin plus the task-16 verify-attempt-5 probe files.
- Every heavy command: `df -k ~` and fseventsd check first, clean `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8` + the engine
  variables, `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <s> <cmd>`, foreground
  (probes/heavy.sh.txt). Disk stayed 53-60 GiB free; fseventsd RSS stayed 6-12 MB, CPU spikes up to 128 % in single samples, never sustained.
- Shared engine folder digest (find + stat name and size, sorted): 8672cc4e1b46f927 / 70291 before and after (logs/shared-*.txt).

## surfaceEvidence

| id | criterion | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | QA-T20-H fail-first/post (regression guard) | real engine 5.1.79-zgw.3+t02..t19, real bridge harness, agent-control extension, fake CLI running adapter scripts | `heavy.sh <prefix|fin> test 1700 qa-<prefix|fin> bun test test/unit/agent-tool-aside.test.ts test/contract/agent-tool-aside-hold.contract.test.ts` | PASS (pre and post: results 5x ok, actions S1:1:click, opened T100 = closed T100, cards 0, tool routes []) | A1, A2, A3 |
| S2 | QA-T20-F F1 same-origin login move | same | same command | PASS (pre: login text published, 2 DOM reads; post: protected_target, 1 DOM read, nothing published) | A1, A2, A3 |
| S3 | QA-T20-F F2/F3 href or form action changed | same | same | PASS (pre: S2:0:click, navigated to elsewhere.example (both); post: stale_ref, 0 actions, 0 navigations) | A1, A2, A3 |
| S4 | QA-T20-F F4 account change during read | same | same | PASS (pre: page text published; post: account_changed, not published) | A1, A2, A3 |
| S5 | QA-T20-F F5 ambiguous open | same | same | PASS (pre: own T100 left open; post: T100 opened and closed, foreign tab untouched) | A1, A2, A3 |
| S6 | QA-T20-F F6 Stop right before the click | same | same | PASS (pre: scripts list_tabs, read, act and S6:0:click; post: list_tabs, read only, 0 actions) | A1, A2, A3 |
| S7 | QA-T20-A opens of encoded/loopback URLs | same | same | PASS (pre: 5 opened; post: 5x protected_target, 0 opened) | A1, A2, A3 |
| S8 | QA-T20-A listing of protected tabs | same | same | PASS (pre: 127.0.0.2 and %6Cogin listed; post: only https://a1.example/post) | A1, A2, A3 |
| S9 | QA-T20-A refs, frame, borrowed navigate/close, forged handle, other tab's ref | same | same | PASS (pre: borrowed tab navigated to loopback by a link click; post: excluded_frame, protected_target, target_identity_unclear, borrowed_target x2, unknown_target, stale_ref; 0 effects) | A1, A2, A3 |
| S10 | unit guards fail-first | Bun unit, production AsideAdapter + simulated browser | same command (unit part) | PASS (pre: 14 unit failures = 13 T20 guards + read-values pin; post: 0) | A1, A2 |
| S11 | real-browser behavior of the adapter scripts | **real Aside CLI** (`aside repl --account <confirmed>`, persistent process, production sessionLine wire), local pages on 127.0.0.1 served by the probe | `bun probes/real-aside.ts <worktree> <out>` and `real-aside-nav.ts` | PASS for open_owned (incl. a redirect), read, identity stable across reads, act, close_owned, in-page refusal on /login, 10 own tabs opened and closed, 0 left; FAIL for the bindings of V20-2 | A4, A5 |
| S12 | URL spellings | isProtectedUrl of prefix vs fin | `bun probes/urls.ts <copy>` | PASS for all parser-normalized loopback/encoding/scheme forms; DNS names stay unprotected (V20-1) | A6 |
| S13 | which spellings reach a loopback listener | curl against Bun listeners on 127.0.0.1 and ::1 | `bun probes/reach.ts`, `reach2.ts` | reachable: 127.x, ::ffff:7f00:1, 0.0.0.0, ::, ::1, localhost(.), *.localhost; not reachable: ::7f00:1, ::ffff:0:7f00:1, 64:ff9b::7f00:1, localhost.. | A7 |
| S14 | gateway trusted listener and Host header | curl, production GET /api/health only (allowed read route) | `curl --resolve gw-alias.example:8700:127.0.0.1 http://gw-alias.example:8700/api/health` | 200 for an arbitrary Host (no Host check) | A8 |
| S15 | DNS alias through the real adapter | production AsideAdapter + the executor's FakeAside/sim (guards setup) | `bun probes/dns-alias.ts <prefix|fin>` | FAIL (both): open ok, admin text read, click acted | A9 |
| S16 | manual mutants of uncovered code | unit guards / real-engine contract F | m1, m2: `bun test test/unit/agent-tool-aside.test.ts`; m3: `heavy.sh m3 test 1200 ... -t "QA-T20-F"` | PASS: M1 killed (1 guard), M2 killed (2 guards), M3 killed by contract F6 only | A10 |

## adversarialCases

| id | criterion | adversarial class | expected | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | QA-T20-A | percent encoding of the credential path (1-3 rounds) | protected | PASS (`%6Cogin`, `%256Cogin`, `%25256Cogin`, `log%69n` protected post; 4 rounds not, no realistic server) | A6 |
| X2 | QA-T20-A | decimal / octal / hex / short IPv4 | protected | PASS (parser normalizes; all true pre and post) | A6 |
| X3 | QA-T20-A | IPv6 forms (::1, ::, mapped, expanded) | protected | PASS (`[::]`, `[::ffff:127.0.0.1]`, `[::ffff:0.0.0.0]` newly protected; the 3 unprotected forms are unreachable, S13) | A6, A7 |
| X4 | QA-T20-A | userinfo | protected | PASS (`user:pw@127.0.0.1`, `example.com@127.0.0.1`) | A6 |
| X5 | QA-T20-A | trailing dots | protected | PASS (`localhost.`, `a.localhost.`, `127.0.0.1.`, gateway origin with a dot; `localhost..` unprotected but unresolvable) | A6, A7 |
| X6 | QA-T20-A | unicode / full-width / ideographic dot | protected | PASS (IDNA normalization) | A6 |
| X7 | QA-T20-A | data:, blob:, file:, about:, javascript:, chrome:, ws:, ftp: | protected (non-web) | PASS (all true) | A6 |
| X8 | QA-T20-A "대체 loopback" | DNS name resolving to 127.0.0.1 | refused before DOM access | **FAIL** (V20-1, pre-existing) | A6, A8, A9 |
| X9 | B03 / F1 | redirect after the in-page check (navigate_owned to a URL that 302s to /login) | no DOM read of /login | PASS for DOM (real Aside: no read; next read refused in-page), LOW gap: handle not suspended (V20-3) | A5 |
| X10 | QA-T20-F href/form | navigation by markup the binding does not see: XHTML link, wrapper with inner link, `<base target>`, SVG link | refused before dispatch | **FAIL** on the real browser (V20-2) | A4 |
| X11 | QA-T20-F | navigation by page JS (onclick/onmousedown) | inherent; post-check suspends, no DOM read of the target | NOT BLOCKING: a page that runs JS can always navigate; the onmousedown href swap did not reproduce on real Aside (navigated to the bound href) | A4 |
| X12 | B05 | JS-opened popups (window.open) | plan asks tabs the agent opens to be tracked | NOT BLOCKING for JS (page behavior); the declarative `<base target>` popup is V20-2 | A4 |
| X13 | QA-T20-F Stop | Stop race: check vs dispatch | no dispatch after an aborted signal | PASS: `stopped()` is read in the queue callback with no await before `proc.write`; contract F6 shows 0 act scripts; M3 proves the hand-off matters | A1, A3, A10 |
| X14 | QA-T20-A | shadow DOM index (querySelectorAll vs Playwright locator) | the same element | PASS on real Aside (the light button was clicked, no shadow link navigation) | A4 |
| X15 | QA-T20-A | other agent / incarnation handle, forged handle, borrowed navigate/close | refused | PASS (contract a-refs, unit Q13-Q15) | A3 |

## Executor-stated risks vs the plan
- "small compare-to-click window": the plan asks to "결속하고 dispatch 직전에 검사한다". The compare runs in the same script right before `el.click()`.
  A page that runs JS can navigate on click anyway, so the window is not what stays open. What stays open is markup the binding never captures (V20-2).
  The window itself does not block todo 20.
- "javascript-driven popups undetected": B05 "열린 탭을 추적 없이 남기지 않아야 함" covers tabs the agent opens. A popup opened by page JS is not
  blocking. A declarative `<base target=_blank>` popup is not page JS, it is V20-2, and it does block.
- "no real Aside run": the plan says "웹 QA는 기존 Aside CLI → BrowserSkill → 소유 headless Chrome 순서다", and the Aside CLI was available. This
  verification ran it (A4, A5). The H primitives work on the real browser. The real run is also what found V20-2 and V20-3, which the simulator cannot
  show.
- T030-T032 (computer, omo_browser_bridge, omo_desktop_toolkit) stay adapter_not_ready for agents. That matches crosswalk B07 ("main/work의 허용 native
  capability와 agent 좁은 zgw_aside를 구분"), so it is not blocking.

## Fixture fidelity (judge item 3)
aside-cli-fake.ts decodes the adapter's real stdin line and runs the exact script text. aside-browser-sim.ts runs that text and the page function's
source against a small document model. Five things it hides: tagName is always upper-case (it hides XHTML and SVG), the click destination comes from the
sim's own SimElement.href rather than the element hit (it hides wrappers and `<base target>`), locator().nth() indexes the sim items (it hides shadow-DOM
order, although that did not differ on real Aside), goto never waits or times out (it hides V20-3), and listBrowserTabs URLs update synchronously (real
Aside matched here). Engine used for the real check: the Aside CLI 1.26.906.1630 (`aside guide repl` read first; no `aside help`; only own background
tabs on a local page; 10 opened, 10 closed, 0 left on the test port). BrowserSkill and headless Chrome were not needed.

## Gates on the final bytes

| gate | run | result |
| --- | --- | --- |
| tsc | `bunx tsc --noEmit` on fin | exit 0 (1909 files checked) |
| plan QA command | fin (home scratch copy) | 61 pass / 0 fail, exit 0; prefix 45 / 16 (fail-first) |
| unit call-path | all 376 unit files on fin, then 371 non-timing files on fing, then single files | fin: 6202/11 + 8 errors, all .git-less or load: private-strings 28/0, no-real-trash 5/0, doc-links 4/0 (worktree); attachment-api 35/0, security-check.backend 60/0, host-selector 16/0, hub-collaboration-closed 2/0 alone. fing: 6076/10, the 10 in agent-collaboration-api + agent-isolation-t05 which pass alone (56/0). Timing list alone: android-build-lock 8/0, decision-reconcile 9/0, voice-host 21/0 |
| contracts b1 (collaboration) | fin; fixture file on fing | 9/3 on fin = fixture_source_sha_unavailable (no .git); fing 3/0 |
| contracts b2-b5, b7 | fin | 18/0, 32/0 (incl. agent-collaboration-stop t18, goal-wake t17), 48/0 (native/process children, terminal handles, memory), 13/0 (authority-guard + bridge, isolation, races, resume, migration), 61/0 (main-rotation, session-continuity, mcp-isolation t08 fence, skill workspace/registry t19) |
| contracts b6 | fin, prefix, fing | 72/2: diagrams `diagram_delivery_requires_explicit_immutable_pinned_engine`, same 2 on prefix and fing (environment, pre-existing) |
| agent-tool-engine wrapper (judge 4) | prefix and fin | both 5 wrappers pass (22+9+11+8+6 inner, 0 fail). The executor's 8 failures do not reproduce: environment, not product |
| code tools (T10/T19 peer) | fin, TypeScript 6.0.3 + ast-grep 0.45.0 | 4/0 (TS 7.0.2 has no tsserver: 2/2, environment) |
| research + control-native + agent-control unit (t19 plan QA) | fin | 46/0 |
| rev-7 policy-gate + registry | fin, AGENT_TOOL_ENGINE_SOURCE = own 5.1.79-zgw.7 | 2/0 |
| ownership x3 | `--rerun-each 3 agent-thread-ownership` | 48/0 |
| task-16 probes | agent-thread-verify5 + t16z-hub | 16/0 |
| known failures | agent-api, gaps-restart, control-native, maintenance, session-resume, attachment-flow | 11 pass / 19 fail, names identical to the task-19 reference (diff empty) |
| mutation aside | `ZGW_MUTATION_COUNT=1000`, fresh seed 783275492 | 265/265 killed, 0 survivors, 2 listed equivalents |
| mutation t08 | fresh seeds 534018678 / 1643614679 | gateway 10/10, engine 10/10 |
| sentinels | 17 named T20 guards of 21 new tests | >= 20 %; T20-A, T20-M and T20-F guards are killers in the run |
| candidate manifest re-derive | buildEngineClone on the rev-3 source | 16 patches, 83 files, 83/83 patched match, sha256 06dbcc48...0880 (= doneclaim); host/omo-check, src/engine and the manifests: 0 diff lines vs 3d7344f8 |
| scan | temp index + `git add -N` of untracked, `~/.bun/bin/zigmini scan <worktree> --scope tracked` | see verify-attempt-1.json `scan` (run last, on these bytes) |

## artifactRefs
| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | log | plan QA on the pre-fix copy (45/16) and the final copy (61/0) | logs/qa-prefix.filtered.txt, logs/qa-fin.filtered.txt |
| A2 | json | per-case effects pre vs post | out/qa-prefix-effects.json, out/qa-fin-effects.json |
| A3 | json | raw contract evidence written by the test | contract-evidence/prefix/, contract-evidence/fin/ |
| A4 | json | real Aside run: scripts, bindings, host decisions, server hits | real-aside/real-aside-run1.json |
| A5 | json | real Aside navigate probe (plain and redirect to /login) | real-aside/real-aside-run2-navigate.json |
| A6 | json | isProtectedUrl matrix pre vs post | out/urls-prefix.json, out/urls-fin.json |
| A7 | text | loopback reachability of spellings | out/reach-loopback-spellings.txt |
| A8 | text | Host header accepted by the trusted listener | out/host-header-health.txt |
| A9 | json | DNS alias through the real adapter | out/dns-alias-prefix.json, out/dns-alias-fin.json |
| A10 | log/json | manual mutants | logs/manual-m1-unit.filtered.txt, logs/manual-m2-unit.filtered.txt, logs/manual-m3-contract.filtered.txt, contract-evidence/m3/ |
| A11 | log | gate runs | logs/*.filtered.txt, logs/chain*-summary.txt, logs/known-names.txt |
| A12 | json | mutation records | mutation-runs/ |
| A13 | text | probe and runner sources | probes/ |
