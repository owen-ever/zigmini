# Task 19 attempt 2 gate review

recommendation: **APPROVE**

blockers: `[]`

Reviewed on 2026-11-05. Target: `0935f345193d11ae6814bf73fd1c12ede3050ca6`, branch `feat/agent-ux-ae654616-web`, worktree `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-web`. Production/test paths below resolve to this worktree. This report is in the parent checkout. The previous rejection report remains intact.

## Original intent and user outcome

originalIntent: Fix bug 284 so custom-agent conversations identify their own speaker, with the bubble name taking priority over the avatar and sidebar profile. Main must retain its own name and picture. Attempt 2 specifically addresses the stale transcript left behind when metadata arrives after history or after an offline rename.

desiredOutcome: Accepting an agent-list refresh updates visible bot names, icons, assistant reference labels, and the profile. A response completing after a conversation switch must use the currently displayed conversation. Missing/deleted metadata must not crash or blank the name. Updating identity must preserve message bodies.

userOutcomeReview: The former IS-16 failure is fixed. The original two response-order repros now pass using actual production functions in a real WebKit DOM. Pending-list switches in both directions, repeated switching, missing-agent fallback, reference labels, main isolation, and body preservation also pass. The required unit command reports 70 passes and no failures; TypeScript exits 0. No specific scoped success criterion was found to fail. Approval applies to this todo/fix, not deployment or the plan-wide final gate.

## Findings and notes

No needs-fix findings or blockers.

These notes do not establish failure of an IS-16/todo-19 success criterion:

- **N1 - Test overfitting:** `test/unit/agent-web.test.ts:375-377` pins exact `repaintSpeaker` calls after already exercising behavior. The original test at `:301-318` pins implementation spelling, caller counts, CSS text, and tooltip prose; `test/unit/profile-web.test.ts:53-65` repeats some pins. These create maintenance work and do not prove event ordering. The new behavioral assertions are useful: they exercise the real list/repaint/speaker functions and real row painters, and the recorded before run fails on the missing icon repaint. The new main branch at `agent-web.test.ts:360-367` leaves agent-shaped fake rows in place and proves only that main is not repainted; the independent browser probe below uses actual main rows.
- **N2 - QA timing claim:** `/tmp/zgw-agent-ux-qa/qa.ts:301-310` deliberately delays fetching by 4 seconds and polls the restart marker every 250 ms. The intermediate record has `delayed: 0`, so that capture does not establish an already-issued, pending list request. This is weaker than the report's deterministic-order claim. The final renamed capture is consistent with the intended result. Independent promise gates below establish the exact pending-response order without sleeps or polling. The scratch driver is not shipped production code.
- **N3 - Mutation coverage limit:** The 24 agent-web mutations exercise `web/agents.js` and `src/hub.ts`, not the changed `loadAgents`/`repaintSpeaker` integration in `web/app.js`. The four profile mutations all report killed; `count: 12` is the requested sample count, not 12 executed mutants. These reports do not alone prove this fix. No fresh mutation run is claimed.
- **N4 - Peer-review input gap:** No separate attempt-2 code-review report or notepad path was supplied or found in the relevant evidence. The previous gate report explicitly covers excessive/useless tests, deletion/removal assertions, tautologies/implementation mirroring, prose pins, production extraction/parsing/normalization, and programming concerns. That verifies the previous report's perspective coverage, not a fresh peer sign-off on `0935f345`. Plan-wide F2 is not this todo's acceptance condition.

## Criteria and independent evidence

The local labels below refer to the user's existing criteria, not additional requirements.

| Criterion | Result |
| --- | --- |
| IS-16 / delayed list after rows painted | PASS. Rows/reference/profile move from `Original Agent` / `O` to `Fresh Agent` / `X` after explicit promise release. |
| IS-16 / offline rename + reconnect refresh | PASS at the original repro boundary. Cached `Fresh Agent` / `X` rows and references become `Offline Rename` / `Y` after list completion, without `agent.updated`. Actual process restart was inspected in executor artifacts, not rerun. |
| Main never takes an agent name | PASS. Agent-to-main completion keeps `Zig`, its picture, and `Zig` references/profile. User rows and user reference labels remain `Me`. |
| Switch main to agent with list pending | PASS. Current agent rows/references become `Switched Agent` / `S`. |
| cancel/resume / repeated switching | PASS. Agent to main to agent to main while one response is pending ends with main's identity. |
| Missing/deleted open agent | PASS. An empty accepted list uses conversation title `Original Agent` and initial `O`; no exception or blank profile/reference/name. This does not claim preservation of the last cached definition name after deletion. |
| Reference labels | PASS. Existing assistant labels update in both repros and switching cases; user labels do not change. |
| Repaint cost / body preservation | PASS. 2,000 bot rows updated in 2 ms in the probe's WebKit DOM. All message-body elements and text descendants retained identity; zero observed content-subtree mutations; an existing button handler remained callable. This measures DOM mutation work, not complete production layout/frame time. |
| Required unit suites | PASS. 70 pass, 0 fail, 261 expect calls, four files, 66 ms, Bun 1.4.2. |
| Typecheck | PASS. `TSC_EXIT_CODE=0`. |
| Original todo-19 profile/text-icon/editor behavior | Source, unit guards, detailed QA records, and desktop/mobile captures are consistent. Both profile double-click branches select the current agent's editor (`web/app.js:308-327`). No change to these branches in the fix. |
| Scope | Fix changes production only in `web/app.js`; no Android, server, permissions, normalization, or parser change. |
| Commit identity | Author and committer of the fix are `owen-ever`, using the specified noreply address. No `Co-authored-by` trailer in the fix or the two preceding task commits. |
| Committed-file privacy | All nine files changed by `0935f345` scanned for home absolute paths and local account identifiers: zero matches. Tracked worktree equals HEAD (`TRACKED_DIFF_EXIT=0`); existing untracked `node_modules` remains. |

The correction is at the missing integration point: `web/app.js:4694` calls `repaintSpeaker()` after accepting the list. `web/app.js:4796-4804` determines the speaker at completion time, guards main, and updates only identity nodes. Realtime updates retain the optional agent-ID filter at `web/app.js:4786`.

## Commands and observed output

From the reviewed worktree:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-web.test.ts test/unit/profile-web.test.ts test/unit/chat-labels-web.test.ts test/unit/turn-stats-web.test.ts
```

```text
70 pass
0 fail
261 expect() calls
Ran 70 tests across 4 files. [66.00ms]
```

```sh
bunx tsc --noEmit -p .
```

```text
TSC_EXIT_CODE=0
```

The first background typecheck exposed no completion output through the available tools. A subsequent visible invocation supplied the exit status above. Likewise, an initial background browser probe exposed no result; it is not counted as evidence. The finite report-embedded probe below was then run with visible output and returned `PROBE_EXIT_CODE=0` and `BROWSER_PROCESS_EXIT=0`. The unit command was not repeated.

Independent browser results:

```json
[
  {"name":"deferred_list_after_rows_painted","pass":true,"detail":{"before":{"rows":[{"name":"Original Agent","icon":"O","image":null}],"reference":"Original Agent","profile":"Original Agent"},"after":{"rows":[{"name":"Fresh Agent","icon":"X","image":null}],"reference":"Fresh Agent","profile":"Fresh Agent"}}},
  {"name":"offline_rename_reconnect_refresh","pass":true,"detail":{"before":{"rows":[{"name":"Fresh Agent","icon":"X","image":null}],"reference":"Fresh Agent","profile":"Fresh Agent"},"after":{"rows":[{"name":"Offline Rename","icon":"Y","image":null}],"reference":"Offline Rename","profile":"Offline Rename"}}},
  {"name":"agent_to_main_while_list_pending","pass":true,"detail":{"rows":[{"name":"Zig","icon":"","image":"/web/zigmini-profile.svg"}],"reference":"Zig","profile":"Zig"}},
  {"name":"main_to_agent_while_list_pending","pass":true,"detail":{"rows":[{"name":"Switched Agent","icon":"S","image":null}],"reference":"Switched Agent","profile":"Switched Agent"}},
  {"name":"cancel_resume_repeated_switches","pass":true,"detail":{"rows":[{"name":"Zig","icon":"","image":"/web/zigmini-profile.svg"}],"reference":"Zig","profile":"Zig"}},
  {"name":"deleted_agent_missing_from_list","pass":true,"detail":{"rows":[{"name":"Original Agent","icon":"O","image":null}],"reference":"Original Agent","profile":"Original Agent"}},
  {"name":"non_list_error_body","pass":true},
  {"name":"user_rows_and_references_unchanged","pass":true},
  {"name":"repaint_2000_rows_preserves_bodies_and_handlers","pass":true,"detail":{"elapsedMs":2,"rows":2000,"bodyMutations":0,"clicks":1}}
]
```

## Direct skill-perspective review

Loaded `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` from the installed `omo-ai/plugin/skills` directory. Applied their review criteria directly to the fix diff, original identity diff, production paths, tests, guards, and scratch QA. Their implementation/refactoring procedures do not authorize edits in this read-only review.

- **Root cause and reuse:** The fix reuses the existing realtime repaint function at the accepted-list boundary. No unnecessary production extraction, parser, normalization, wrapper, fallback framework, dependency, or speculative layer was introduced.
- **Comments, defensive checks, complexity, boundaries, dead code:** Comments explain why list arrival matters. The optional ID represents two real callers. Existing array checking remains at the API boundary. No new dead branch, broad catch, suppression, or wrong-layer import was added. Existing large modules are not a reason to demand an unrelated refactor here.
- **Duplication and hidden cost:** Row names/icons are traversed linearly. Duplicate selector queries are small and do not justify a redesign. Real DOM observation confirms no body rebuild. Existing source-string test duplication is N1.
- **Excessive/useless, deletion-only, removal-only, tautological and implementation-mirroring tests:** The new behavioral test is not a tautology and does not just test removal: its expected names/icons differ from the initial state and it calls real production painters. It uses several sequential cases in one test and unnecessary source-call pins (N1). Original removal assertions are paired with positive identity assertions but still overfit spelling. No test was skipped, weakened, or deleted to obtain green output.
- **Type/async discipline:** The new test uses non-null assertions and an `as unknown` escape for malformed input (`agent-web.test.ts:332,345,371`). These are maintenance notes, not a production type failure. The new unit test has no sleeps. Its fake API resolves immediately on a microtask rather than exposing a controllable request, so it cannot independently prove in-flight switches; the reviewer probe does. No extra production trust-boundary requirement is inferred.
- **Peer comparison:** The previous gate's direct-review section explicitly discusses the same overfit/slop classes and programming concerns. There is no supplied attempt-2 peer report to confirm updated coverage; see N4. Report coverage did not substitute for this review.

## Adversarial classes and evidence integrity

- **stale_state:** Exact controlled-response repros pass. Missing metadata has a nonblank fallback. A malformed non-list response leaves the displayed identity intact.
- **cancel/resume:** Tested response completion after both switch directions and repeated switches. The original app's snapshot path starts `loadAgents()` before resumable selection (`web/app.js:1422-1423`); the fix resolves the speaker only after the awaited response. The browser probe controls selection directly, not WebSocket transport.
- **misleading_success_output:** Compared QA prose with JSON, PNGs, scratch driver, and source; recorded N1-N3 rather than accepting PASS labels or mutation totals. Unit/typecheck and the independent real-DOM results were observed directly. Historical red/green logs are not represented as rerun results.
- **dirty worktree / scope:** No source/test/worker file was edited. The only reviewer-written artifact is this report. No commit, merge, deployment, package installation, operating DB access, or request to the production gateway was made. Only owned WebKit views were created; no existing browser tab was opened or attached.
- **malformed input / prompt injection:** No new parser or model-content handling. Identity rendering uses `textContent`; no additional hardening requirement is inferred.

## Checked artifact paths

Requirements and prior review:

- `.omo/plans/agent-ux-ae654616.md`, especially IS-16 and todo 19 at lines 400-408.
- Parent checkout `.omo/evidence/agent-ux-ae654616-task-19-gate-review.md`, including original repro and skill-perspective notes.
- Git metadata and diff for `0935f345`; original identity diff `c0b19ce4`; metadata for `ebf4ce97`.

Production/tests inspected or executed:

- `web/app.js` identity, row creation, snapshot/reconnect, list load, update and repaint paths.
- `web/agents.js`, `web/agents.d.ts`, `web/profile.js`, `web/profile.d.ts`, `web/i18n/main.js`, `web/style.css` (relevant source/diff).
- `test/unit/agent-web.test.ts`, `agent-web.guards.ts`, `profile-web.test.ts`, `profile-web.guards.ts`, `settings-i18n-web.guards.ts`, `turn-stats-web.test.ts`; requested `chat-labels-web.test.ts` executed.

Executor evidence under `.omo/evidence/agent-ux-ae654616/`:

- `task-19-before.txt`, `task-19-after.txt`, `task-19-qa.txt`, `task-19-qa.json`.
- `task-19-fix-before.txt`, `task-19-fix-after.txt`, `task-19fix-qa.json`.
- Visually opened: `task-19-fix-01-before-restart.png`, `task-19-fix-02-reconnected-list-pending.png`, `task-19-fix-03-after-late-list.png`, `task-19-mobile-390-agent-chat.png`, `task-19-desktop-1440-back-to-main.png`, `task-19-desktop-1440-agent-no-icon.png`. These visibly support the identities and layout claimed; no blank or overlapping changed identity surface was observed. Other captures were listed, not independently opened in attempt 2.

Mutation reports:

- `.omo/evidence/mutation/2026-11-05T042310.224Z-agent-web-seed1668811798.json`.
- `.omo/evidence/mutation/2026-11-05T042310.555Z-profile-web-seed640420962.json`.

Scratch driver: `/tmp/zgw-agent-ux-qa/qa.ts`, relevant setup, browser steps, restart coordination and cleanup inspected; not executed.

## Exact evidence gaps and limits

1. Full isolated-gateway restart and offline on-disk edit were not rerun. The original gate's production-function repro was rerun with real browser DOM and deterministic promises. Executor restart evidence was inspected, including its timing limitation. No new full-app desktop/mobile capture is claimed.
2. The independent probe stubs group/header/list rendering and controls conversation selection directly; it tests real row/profile/speaker/repaint behavior, not the entire app or WebSocket stack. Its reference label nodes use the actual `roleLabels()` output, but it does not rerender a full sent-reference block.
3. Historical before runs, 13-file suite, and mutation runs were not rerun. Only the four requested suites and TypeScript check were independently executed for this gate.
4. No separate attempt-2 peer report/notepad was provided. No full `test:all`, private-baseline security scan, combined-lane integration, or plan-wide E2E was performed. The changed-file literal scan is not a substitute for those gates.
5. Git-ignored screenshots and the scratch QA script are not immutable commit-provenance evidence. The independently probed source matches the reviewed HEAD and has no tracked diff.
6. No JS eval tool or session-output/monitor tool is exposed. The prescribed SDK status query was executed in a Bun JS process and returned `ULW_LOOP_PLAN_MISSING`; this report therefore uses the fallback `.omo/evidence/<goal>-gate-review.md` path. No loop state was created or changed.
7. Markdown LSP diagnostics are unavailable (`No LSP server configured for extension: .md`). The report was read back; the production TypeScript command exited 0.

## AdversarialVerify JSON

```json
{
  "type": "AdversarialVerify",
  "goal": "agent-ux-ae654616-task-19-attempt-2",
  "todo": 19,
  "attempt": 2,
  "commit": "0935f345193d11ae6814bf73fd1c12ede3050ca6",
  "recommendation": "APPROVE",
  "verdict": "pass",
  "blockers": [],
  "findings": [],
  "checks": {
    "requestedUnitTests": "70 pass, 0 fail, 261 expect calls",
    "typecheckExitCode": 0,
    "independentRealDomProbes": "9 pass; process exit 0",
    "stale_state": "pass",
    "cancel_resume": "pass",
    "misleading_success_output": "reviewed; nonblocking limits N1-N4 recorded",
    "repaint": "2000 rows, 2 ms, zero body-content mutations, handler retained",
    "author": "owen-ever",
    "coauthoredByTrailer": false,
    "changedFileHomeAbsolutePathMatches": 0,
    "trackedWorktreeUnchanged": true
  },
  "evidenceLimits": [
    "Reconnect reproduced at the production-function boundary, not by a fresh gateway restart.",
    "No separate attempt-2 peer review or notepad was supplied.",
    "Historical mutation and full-app QA runs were inspected, not rerun."
  ],
  "report": ".omo/evidence/agent-ux-ae654616-task-19-attempt-2-gate-review.md"
}
```

## Reproduction program

Run the following JavaScript with Bun from the reviewed worktree. It starts only an ephemeral static server and its own WebKit view. It executes the actual app functions and imported speaker/avatar modules against a real DOM. API completion and conversation selection are controlled inputs; no gateway process, operating database, external browser tab, or production port is involved. No files are written by the program.

```javascript
import { appFunction } from "./test/unit/settings-i18n-web.guards.ts";
const source = await Bun.file("web/app.js").text();
const functions = ["currentConversation", "speaker", "botRow", "messageRow", "roleLabels", "renderAgentProfile", "loadAgents", "repaintSpeaker"];
const moduleCode = `
import {speakerView} from "/web/agents.js";
import {renderAgentAvatar,nameAgentRows,iconAgentRows,nicknameInitial} from "/web/profile.js";
import {t} from "/web/i18n.js";
const state={current:"c1",conversations:[{id:"main",title:"main",agentId:null},{id:"c1",title:"Original Agent",agentId:"a1"}]};
const agentState={list:[],loaded:false},agentView={open:false,view:"list"};
const agentName="Zig",agentIcon=null,nickname="Me",AGENTS_PATH="/api/agents",ROLE_LABELS={user:"Me",assistant:"Zig"};
const bubbleIconUrl=()=>"/web/zigmini-profile.svg",timeLabel=()=>"12:00";
const out=row=>document.getElementById("messages").append(row);
const renderAgentGroup=()=>{},renderAgentHeader=()=>{},renderAgentList=()=>{};
let deferred;
const agentApi=()=>deferred.promise;
${functions.map(name=>appFunction(source,name)).join("\n")}
const results=[];
const check=(name,pass,detail)=>{results.push({name,pass,detail});if(!pass)throw new Error(name+": "+JSON.stringify(detail));};
const rows=()=>[...document.querySelectorAll(".msg:not(.mine)")].map(row=>({name:row.querySelector(".msg-name.bot")?.textContent,icon:row.querySelector(".bot-avatar")?.textContent,image:row.querySelector(".bot-avatar img")?.getAttribute("src")??null}));
const summary=()=>({rows:rows(),reference:document.querySelector("[data-role=assistant]")?.textContent,profile:document.querySelector(".agent-name").textContent});
function paint(id,count=1){
 state.current=id;document.getElementById("messages").replaceChildren();document.getElementById("references").replaceChildren();
 for(let i=0;i<count;i++){const body=botRow({ts:0});const text=document.createElement("div");text.className="msg-text";text.innerHTML="<p>Retain this <strong>answer</strong></p><button>Action</button>";body.append(text);}
 messageRow({who:"Me",bot:false,ts:0}).append("user text");
 for(const role of ["assistant","user"]){const ref=document.createElement("span");ref.dataset.role=role;ref.textContent=roleLabels()[role];document.getElementById("references").append(ref);}
 renderAgentProfile();
}
function begin(){deferred=Promise.withResolvers();return {pending:loadAgents(),resolve:deferred.resolve};}
function retained(){
 const bodies=[...document.querySelectorAll(".msg-body")],contents=[...document.querySelectorAll(".msg-text")],nodes=contents.map(el=>el.firstChild);
 let mutationCount=0;const observer=new MutationObserver(records=>mutationCount+=records.length);
 for(const el of contents)observer.observe(el,{subtree:true,childList:true,characterData:true,attributes:true});
 return ()=>{mutationCount+=observer.takeRecords().length;observer.disconnect();return {unchanged:mutationCount===0&&bodies.every(el=>el.isConnected)&&contents.every((el,i)=>el.isConnected&&el.firstChild===nodes[i]),mutationCount};};
}
export async function run(){
 const fresh={id:"a1",name:"Fresh Agent",icon:"X",convId:"c1"};
 let gate=begin();paint("c1");let before=summary(),kept=retained();gate.resolve([fresh]);await gate.pending;
 check("deferred_list_after_rows_painted",rows()[0].name==="Fresh Agent"&&rows()[0].icon==="X"&&summary().reference==="Fresh Agent"&&summary().profile==="Fresh Agent"&&kept().unchanged,{before,after:summary()});
 gate=begin();before=summary();kept=retained();gate.resolve([{...fresh,name:"Offline Rename",icon:"Y"}]);await gate.pending;
 check("offline_rename_reconnect_refresh",rows()[0].name==="Offline Rename"&&rows()[0].icon==="Y"&&summary().reference==="Offline Rename"&&summary().profile==="Offline Rename"&&kept().unchanged,{before,after:summary()});
 gate=begin();paint("main");kept=retained();gate.resolve([{...fresh,name:"Must Not Leak",icon:"Z"}]);await gate.pending;
 check("agent_to_main_while_list_pending",rows()[0].name==="Zig"&&rows()[0].image==="/web/zigmini-profile.svg"&&summary().reference==="Zig"&&summary().profile==="Zig"&&kept().unchanged,summary());
 gate=begin();paint("c1");kept=retained();gate.resolve([{...fresh,name:"Switched Agent",icon:"S"}]);await gate.pending;
 check("main_to_agent_while_list_pending",rows()[0].name==="Switched Agent"&&rows()[0].icon==="S"&&summary().reference==="Switched Agent"&&kept().unchanged,summary());
 gate=begin();paint("main");paint("c1");paint("main");kept=retained();gate.resolve([fresh]);await gate.pending;
 check("cancel_resume_repeated_switches",rows()[0].name==="Zig"&&summary().reference==="Zig"&&kept().unchanged,summary());
 paint("c1");gate=begin();kept=retained();gate.resolve([]);await gate.pending;
 check("deleted_agent_missing_from_list",rows()[0].name==="Original Agent"&&rows()[0].icon==="O"&&summary().reference==="Original Agent"&&summary().profile==="Original Agent"&&kept().unchanged,summary());
 gate=begin();kept=retained();before=summary();gate.resolve({error:"bad"});await gate.pending;
 check("non_list_error_body",JSON.stringify(summary())===JSON.stringify(before)&&kept().unchanged,summary());
 check("user_rows_and_references_unchanged",document.querySelector(".mine .msg-name").textContent==="Me"&&document.querySelector("[data-role=user]").textContent==="Me");
 paint("c1",2000);gate=begin();kept=retained();let clicks=0;const button=document.querySelector(".msg-text button");button.addEventListener("click",()=>clicks++);
 const start=performance.now();gate.resolve([fresh]);await gate.pending;const elapsedMs=performance.now()-start,retention=kept();button.click();
 check("repaint_2000_rows_preserves_bodies_and_handlers",rows().length===2000&&rows().every(row=>row.name==="Fresh Agent"&&row.icon==="X")&&retention.unchanged&&clicks===1,{elapsedMs,rows:2000,bodyMutations:retention.mutationCount,clicks});
 return results;
}`;
const html="<!doctype html><html><body><div id=agent-profile><span class=agent-name></span><div class=agent-avatar></div><span class=me-sub></span></div><div id=messages></div><div id=references></div></body></html>";
const server=Bun.serve({hostname:"127.0.0.1",port:0,fetch(request){const path=new URL(request.url).pathname;if(path==="/")return new Response(html,{headers:{"content-type":"text/html"}});if(path==="/probe.js")return new Response(moduleCode,{headers:{"content-type":"text/javascript"}});if(path.startsWith("/web/")&&!path.includes(".."))return new Response(Bun.file(process.cwd()+path));return new Response("not found",{status:404});}});
try{
 await using view=new Bun.WebView({width:1440,height:900});
 await view.navigate(`http://127.0.0.1:${server.port}/`);
 const result=await view.evaluate("import(\"/probe.js\").then(m=>m.run())");
 console.log("ADVERSARIAL_REAL_DOM",JSON.stringify(result));
 console.log("PROBE_EXIT_CODE=0");
}finally{await server.stop(true);}
```
