# Local implementation verification

Work 78cbbf36. Highest instruction: command 4. Base `55fd077a`.
The local change is not committed, dev-integrated, published or installed in production.

## Checks

| Gate | Actual result |
| --- | --- |
| TypeScript | `tsc --noEmit` exit 0, including integrated new test declarations |
| Normal units | 2477 passed in the original full run; 2 security cases failed under incomplete environment |
| Corrected tracked-file security | Passed with real parent USER/LOGNAME preserved |
| Original clone Git-object security | Still fails on 4 locations in one copied, non-dev reference; preserved, not waived |
| Prior beta.7 release history input | Main-confirmed 39 refs: dev/main/release heads and 36 tags; prior pass is not a full-origin pass |
| Actual-origin mirror Git-object security | Complete/HEAD-covered input; 0 pass/1 fail, 14922 existing-history findings, 59.66 seconds; NOT waived |
| Contract stage | 150 pass, 0 fail, 2253 assertions, 47 files, 382.06 seconds, exit 0 |
| Android complete gate | Final production source: exit 0; core 115 pass/1 existing live-only skip, app 420 pass |
| Strengthened narrow-label test | Subsequent test-only refinement: `ChatDiagramTest` target exit 0; production unchanged |
| Web source mutation | Fresh seed 1573305410: 16/16 killed, 0 survivors, bounded |
| Delivery source mutation | M20-corrected fresh seed 2127636664: 4/4 killed, all four existing cases ran on each mutant (16 executions), 0 survivors |
| Android production-code mutation | Fresh seed 2386355070735928: 8/8 real bytecode mutations killed, 0 survivors |
| Changed files/evidence security | Earlier fixed scan: 82 inputs, exit 0 and 0 findings. Final input inventory and result are in security-inputs.txt and security-final.json. Binary PNG/APK entries are skipped by this text scanner, not certified clean by it. |
| Real web UI | PASS; `parent-web-qa.md` and its listed actual captures |
| Real Android UI | PASS; `parent-android-qa.md` and its listed actual emulator captures |
| Independent final review | APPROVE for local implementation after M20 correction; initial REJECT preserved; follow-up: ../diagrams-180-m20-follow-up-gate-review.md |

The original `test:all` exit 1 is retained. Its successful same-input type/unit
steps were reused as explicitly instructed. Failed security cases and the
previously unexecuted contract stage were run separately. Do not describe this
as a second successful monolithic `test:all` invocation.

New ordinary cases: web 46, delivery 18, Android 13. The web guards execute on
actual source mutants. The first independent review rejected the initial delivery
claim: the shared child stopped after its first failure, so only three distinct
delivery cases ran on mutants (3/18, 16.7%). Seed 846306719 and the original REJECT
report remain preserved; four declared cases were not proof of four executed cases.

Only `test/fixtures/diagram-mutation.ts` was corrected. Its existing `only` guard
selector now runs each of the four unchanged cases separately for every mutant.
The common runner and existing assertions were not changed. The corrected receipt
`delivery-mutation-m20.json` proves four distinct cases and 16 executions on four
real source mutants, with zero surviving mutants. Typecheck also exited 0.
The delivery ratio is now 4/18 (22.2%); Android is 4/13 (30.8%).
`final-mutation.json` retains the earlier web/delivery run and points to the
Android receipt; the M20 receipt supersedes only its delivery acceptance claim.
Earlier failures and corrected results remain in lane reports.
Mutation is outside ordinary tests and CI. No prose/prompt wording snapshot was added.

## Real-surface matrix

| Behavior | Evidence and boundary |
| --- | --- |
| Flow/structure delivery | Real native fixture adapter → bridge → gateway → web and registered Android; no seeded-success bypass |
| Streaming completion | Web partial/final and actual emulator held-source/final captures |
| History/reconnect | Web gateway restart preserves five exact source strings; actual app force-stop/relaunch restores diagram |
| Invalid/unsupported/incomplete | Parser/Compose guards plus all eight actual web fixture finals; useful source retained |
| Hostile input | Literal native/DOM text, zero executable/resource elements in rendered web figures; Android image-loader guard for valid/invalid/unfinished source |
| Narrow/enlarged layout | Web 1440/390/320 and 24px text; Android about 411dp and 320dp/1.5 font, real captures |
| Themes | Actual light/dark system preference; both products retain their existing fixed dark palette |
| Selection/copy | Full-fence web clipboard equality; actual Android selected JSON word pasted into composer; exact full source in accessibility value |
| References | Real web reference reaches native input unchanged; actual Android swipe yields exact-source chip; contract denies foreign conversation source |
| Authorization/isolation | Unregistered app HTTP/WS/image denial, valid paired client, separate simultaneous gateway credential/history isolation |
| Plain content | Actual mixed text/code/table/local PNG/diagram plus existing regression tests |
| Request instruction | One conditional sentence, ASD unchanged; existing real request-rule contracts in the passing contract stage |

No new engine revision, dependency, CDN, remote font, asset service, telemetry
service, editor, user setting or protocol was introduced. Engine `.8`, existing
compaction/common-rule/TPS source and prior publication artifacts remain intact.

The unresolved full-remote history gate is outside the authorized diagram edits.
The final review must distinguish local implementation acceptance from permission
to integrate or publish. Neither the original failed input nor the corrected
full-remote failed input may be reported as passing.

## Integration dependency

The four beta.7 post-publication record edits in
`~/Developer/zigmini-release-prep-52ea26a7` are unchanged. This feature edits only
Unreleased and item 180 plus an explicit current-baseline note in the overlapping
CHANGELOG/patch-note files. Integrating those records requires a scoped hunk
comparison, not replacing whole files. The paired beta.7 release-note files are
not changed by this feature.

Target release remains `0.9.0-beta.1`. Local package/Android manifests still say
beta.7/code 26. A later authorized integration/release must assign the target
version and next unused increasing Android code; no engine increment is needed.
