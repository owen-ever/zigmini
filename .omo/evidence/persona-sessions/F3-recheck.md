# F3 manual compaction recheck

## Verdict: PASS

CONFIRMED: F3-08 through F3-14 pass. The browser sends `/compact` to the actual isolated gateway and pinned native engine. The gateway publishes `session.compaction` with `status:completed`, `accepted:true`, and `reason:manual`, followed by `compaction-completed`. No lifecycle frame or session state was injected.

Evidence directory: `.omo/evidence/persona-sessions/F3-recheck/`. The browser run finished on October 30, 2026, at 19:30:54 UTC. Screenshots display October 31 in local time. Source baseline: `f99eb325` on `feat/persona-sessions-59305b88-f3`, plus the fixture changes in this commit.

## Classification and cause

CONFIRMED: **(b) QA fixture gap: insufficient summarizable history**, not a persona product defect or an unsupported summary request shape.

The original post-rotation QA session contained one short user message and one short fake reply. The engine keeps a recent suffix of 20,000 tokens. With no older source outside that suffix, `prepareCompaction` returns `undefined`. `_executeCompaction` then throws `Nothing to compact (session too small)` before the summary extension or HTTP provider runs. The engine reports that early rejection through its generic provider-failure outcome. Thus the observed `failureKind:provider` did not establish an HTTP provider failure.

Source evidence in the installed, unchanged `5.1.48-zgw.3` engine:

- `~/.zigmini/omo/5.1.48-zgw.3/node_modules/@code-yeongyu/senpi/dist/core/compaction/compaction-settings.js:5`: `keepRecentTokens: 20000`.
- The same package's `dist/core/compaction/compaction.js:928-962`: select the retained suffix; return no preparation when there are no messages or turn-prefix messages to summarize.
- The same package's `dist/core/agent-session.js:8131-8139`: reject an empty preparation with `Nothing to compact (session too small)` before `session_before_compact`.
- `test/fixtures/persona-web-qa.ts:164-182`: the fixed browser fixture sends actual source and retained turns, then requires successful `/compact`.
- `test/fixtures/fake-model.ts:153-157`: the existing `tool_choice === "none"` branch already returns a valid summary. Its response logic was not changed.
- `test/contract/persona-compaction.harness.ts:101-106`: the passing contract fixture seeds native history before manual compaction. The browser fixture previously did not.

### Runtime discrimination

All comparisons use `startInboxServer` with the same `fake/fake-1` fixture and unchanged engine settings. The comparison driver uses actual WebSocket input; it does not edit native history.

| Input | Main result | Persona result | Summary HTTP requests |
|---|---|---|---|
| Original short history | failed/provider, accepted false | failed/provider, accepted false | 0 in both |
| Actual long source turn plus retained turn | completed, accepted true | completed, accepted true | 1 in each |

Receipts: `before/comparison.json`, `before/native.json`, `large/comparison.json`, and `large/native.json`. The diagnostic repeat in `probed/` also failed without reaching its `session_before_compact` observer. That temporary observer was removed. An initial driver invocation rejected a missing persona `description`; teardown completed, the driver was corrected, and that setup error is not counted as compaction evidence.

The short-history run produced **no summary request**, so there was no persona-specific summary shape to compare in the failing case. After supplying eligible history, both requests used `stream:true`, `toolChoice:"none"`, and roles `["developer","user"]`. Main had 38 tool schemas and a 39,100-character system prompt. Persona had five scoped tools (`read`, `write`, `edit`, `ask_user_question`, `zgw_persona_history_search`) and a 22,659-character system prompt containing the persona role. Both received the existing fake summary and completed. The added request-log fields record `toolChoice` and `stream` without changing response selection.

The misleading too-small-history diagnostic remains an engine issue outside this fixture-only fix. No gateway or persona-control product code was changed.

## F3-08 through F3-14

The screenshots were opened and judged from their pixels. Screenshot-time persona API JSON accompanies each screenshot. `03-uploaded-events.json:1428-1455` records the successful native outcome at `2026-10-30T19:30:44.077Z`, request `78012b3c-e44d-4410-9843-1b93034ed08a`, conversation `cmvvdahvt4`.

| Step | Verdict | Observed result | Evidence |
|---|---|---|---|
| 08 `/compact` | PASS | The chat displays summarization completion in the same session. Native outcome is completed and accepted. | `18-desktop-compact.png`, `18-desktop-compact-api.json`, `02-rotated-events.json`, `03-uploaded-events.json` |
| 09 Upload `source/resume.md` | PASS | Real file input upload succeeds. The knowledge tree and HTTP file list show 30 bytes. | `19-desktop-upload-resume.png`, matching API JSON, `03-uploaded-api-3.http` |
| 10 Wrong deletion name | PASS | `면접` leaves the deletion confirmation disabled. The persona remains active. | `08-desktop-delete-wrong-name.png`, matching API JSON |
| 11 Correct name and delete | PASS | `면접관` enables confirmation. Deletion removes the active persona and reports 30-day trash retention. | `09-desktop-delete-right-name.png`, `10-desktop-after-delete.png`, matching API JSON |
| 12 Trash | PASS | The trash contains the deleted persona and a restore action. The active list is empty. | `11-desktop-trash.png`, matching API JSON |
| 13 Restore conversation | PASS | The same persona and conversation return, including prior chat history and the compaction completion. | `12-desktop-restored.png`, matching API JSON, `04-restored-events.json`, `04-restored-api-0.http` |
| 14 Mobile 390 | PASS | List and editor fit 390x844 CSS pixels. `면접관X` leaves deletion disabled. The persona header stays above the actions. The restored chat still displays compaction completion. | `14-mobile-persona-list.png`, `15-mobile-editor.png`, `16-mobile-delete-wrong-name.png`, `17-mobile-persona-conversation.png`, matching API JSON |

Desktop viewport was exactly 1280x900 CSS pixels. Browser engine was Aside CLI REPL, first in the required browser order. No fallback was needed. Five driver groups passed; their raw checks are in `report.json` and the five `*-actions.txt` files. The compact action moved into the base QA fixture, so the recheck driver removes only the obsolete second `/compact` invocation before upload. The successful-compaction check remains mandatory.

## Verification

- `bunx tsc --noEmit`: exit 0.
- `cleanrun.sh test <worktree> bun test test/contract/persona-compaction.contract.test.ts test/contract/compaction-policy.contract.test.ts`: exit 0, **14 pass, 0 fail**, 56.13 seconds.
- `cleanrun.sh test <worktree> bun .omo/evidence/persona-sessions/F3-recheck/launch.ts`: exit 0; five driver groups passed.
- No unit test file was changed. The existing browser acceptance supplied the failing proof and the successful recheck.
- LSP initialization could not run because the installed TypeScript 7.0.2 package has no `tsserver.js`. The required TypeScript CLI check passed.
- The base fixture now uses the same MutationObserver-based bounded DOM wait that F3 applied during the successful run. After making the recheck driver standalone, all four emitted create/edit-compact/delete/mobile browser scripts were byte-identical to the actual saved `*-invocation.js` files. This preserves the completed browser proof without repeating an unchanged run.

The standalone `launch.ts` and `run.ts` preserve the same transformations used in the completed run, without depending on untracked original F3 drivers. To reproduce the comparison:

```sh
cd ~/Developer/zigmini-gateway-wt/persona-sessions-59305b88-f3
~/Developer/zigmini-gateway-wt/persona-sessions-59305b88/.omo/ulw-execute/cleanrun.sh test "$PWD" bun .omo/evidence/persona-sessions/F3-recheck/compare.ts
~/Developer/zigmini-gateway-wt/persona-sessions-59305b88/.omo/ulw-execute/cleanrun.sh test "$PWD" bun .omo/evidence/persona-sessions/F3-recheck/compare.ts .omo/evidence/persona-sessions/F3-recheck/large large
~/Developer/zigmini-gateway-wt/persona-sessions-59305b88/.omo/ulw-execute/cleanrun.sh test "$PWD" bun .omo/evidence/persona-sessions/F3-recheck/launch.ts
```

## Cleanup

CONFIRMED: `cleanup.json` reports gateway exit, isolated-root removal, harness-home removal, observer close, and completed fixture stop. `owned-cleanup.txt` reports no remaining native/bridge descendants. Independent PID checks found none of the gateway or four native/bridge descendants alive. The isolated HTTP port 61512 refused connections after shutdown. Aside returned `pageNull:true` and `ownedTabCount:0`; every driver action log confirms viewport clearing and owned-tab closure.

All started commands have exited. Production gateway APIs and production data were not accessed. No push, merge, service update, or deployment was performed. PNG files remain local because the repository ignores them.
