# Engine changes as source patches

From OMO 5.1.188 on, the gateway changes the engine in its own TypeScript source and builds it once (work 0d5f1d7d). Up to 5.1.79 it
changed the built files of an installed engine; those patches and their history are in [`../patches/README.md`](../patches/README.md).
Source patches survive a new bundle layout, are checked by the engine's own type check, and are much smaller.

| File | What it is |
|---|---|
| `series.json` | the engine release (tag and commit of senpi and omo) and the patches in the order they are applied |
| `senpi/*.patch`, `omo/*.patch` | one patch per change, against the source with every earlier patch of the list |
| `inputs.json` | the build's other inputs with their sha256: native files, the signed keychain helper, upstream's checksum files of the programs that the engine downloads at their first use, the Bun version, and `packagesUntil`: the lock file takes no npm package published after that date |
| `bun.lock` | the lock file of the pinned engine. The next build starts from it, so the packages from npm stay the same. Take the new engine's own `bun.lock` in here together with its pin, then run `bun scripts/engine-pack.ts --packages <engine file>`: it writes what each package from npm holds into the manifest, and every installation is compared with that (bug 998) |
| `build.ts` | builds the engine file the installer takes (`zigmini-engine-<engine version>.tar.gz`) |
| `mirrors.ts` | our repositories for the programs that the engine downloads at their first use, the check that every file is there, and the list of the addresses of OMO's author that were read and are no download. `scripts/mirror-release.ts` uploads the files, before the first engine on a new OMO release (`docs/operator.md`, "Engine version") |
| `skill-commands.ts` | makes the documents of the skills, and the next commands that their scripts print, say `bun` instead of `node`, and finds what is left of `node` (bug 1005) |
| `trial.ts` | starts an installed engine as on a new computer and calls its standard tools once each. The build runs it, and it runs by hand on a Mac and on Windows |
| `export.ts` | writes a patch from a checkout: index = the state before the patch, working tree = the state after it |

## Change a patch

1. Make a checkout of the release and apply the patches before yours to its index: `bun test/fixtures/engine-source-checkout.ts` gives an
   unmodified checkout with its packages. Do not commit in an engine checkout.
2. Edit the source, then `bun host/omo-check/source/export.ts <senpi|omo> <checkout> <name>`. Add a new name to `series.json`.
3. Give the change a guard file in `test/engine-source/`: each entry of `PATCH_GUARDS` fails on the engine without the patch, `KEPT_GUARDS`
   hold on both. A guard runs the engine's code; it does not search its text. Mutation tests are in `test/mutation/engine-source-*`.
   Leave upstream's own tests alone: they are not in the built engine, and every changed file is work at the next engine version.
4. `bun run heavy test -- bun run test:engine-source`, then build with the next engine version and revision (below).

The guards run on clones of the unmodified checkout in the user's cache folder (`ZGW_ENGINE_SOURCE` names another one). Every guard file
runs alone, because it loads whole engines.

## Versions

The engine has a semantic version of its own (operator decision, 2026-12-25): a bug fix or an improvement of a feature that already exists
raises PATCH, a new feature raises MINOR, and no number follows `beta`. The first one to be published is `0.0.3-beta`: `0.0.1-beta` was built four times with one number (bug 839), `0.0.2-beta`
still had two retired models (bug 843), and both are only in trial installations. The engines before them were called `<OMO version>-zgw`
and keep those names. `src/engine/build-id.ts` makes every name from it. The OMO and senpi releases below are in `upstream` of
`engine.json`, and the packages inside keep upstream's numbers in front (`5.1.188-zigmini.0.0.1-beta`), because the engine compares those itself.
Our name stands behind a dot and not behind a `+`: npm takes versions that differ only behind a `+` for the same one, so our packages
would count as upstream's, and for Bun, too, two of our engines on one release would be equal. The engine's task tool reads the senpi name with a strict pattern and took ours for an engine that can
do nothing (bug 965); the patch `spawned-by-version` widens that pattern, and the build stops when the reader doesn't know the name it gives.

The manifest keeps its file name with the OMO version and has the engine's `version`. Beside it stands a `revision` that no engine of the same
OMO version had before: gateways up to 3.2.0-beta read only that number, and without a new one they do not install the engine. `REVISIONS` in
`test/unit/engine-revision.test.ts` lists them.

One number is one file. Every change of an engine that reached dev raises the version and the revision, before a release too: an update
compares only the numbers, so an installation with the same number keeps its old engine and reports success. On a branch a new number may
be built as often as needed until dev has it. The test `bug 839: no engine of this tree has the number of an engine in dev with other
content` in `test/unit/engine-revision.test.ts` compares the manifests with those at the merge base with `origin/dev` and fails otherwise.

## Build

```sh
bun run heavy build -- bun host/omo-check/source/build.ts --version <x.y.z-beta> --out <folder> --node <node 24 or later> --npm <npm> --bun <bun of inputs.json>
```

Before it builds omo-ai, the build has the engine's own code download the programs of `mirrors.ts` for every platform, and stops while a file is missing. At the end it stops when a pack mentions an address of OMO's author that isn't in the list of `mirrors.ts` (bug 1002).

A new computer has no Node.js, no `ast-grep`, no `uv`, and on a Mac at most Python 3.9.6. Bugs 1004 to 1007 came from that, and no check saw them, because
every check ran on the computer of a developer. So the last step of the build is `trial.ts`. It installs the finished engine into an empty home, with only the
engine, Bun and the folders of the system on PATH. A made-up model then calls the standard tools once each, and the scripts of the skills start with the command
that their documents name. The build stops when an answer is not the expected one. The results and the conversation stay in the folder with the step logs. Before
you publish an engine, run the same thing on a real Windows PC, and once with a usable Python on both:

```sh
bun host/omo-check/source/trial.ts <folder of the installed engine> <empty folder> <report.json> [--python <folder with Python 3.10 or later>]
```

The build also replaces `node` with `bun` in the documents and scripts of the skills, and stops when a command with `node` is left (bug 1005). Then read that line: change
`skill-commands.ts` if the line starts a script in a new way, or add it to the exceptions there if it is about Node.js itself.

The build uses the fixed folder `/private/tmp/zigmini-engine-build`: the bundler writes the source path into the result, so a home folder
would end up on every user's computer. It stops when the result holds a home path or the user name, when a licence text is missing, when
`plugin/runtime/bunshin-ts/sdk.js` (which may not be passed on) is still there, or when a trial install does not start. Building uploads
nothing. The addresses of the finished file are in the manifest of the release (`../patches/omo-<OMO version>-gateway-port.manifest.json`):
the npm package `zigmini-engine` first, then a GitHub release. `scripts/engine-pack.ts` makes the npm package and checks both addresses; nothing is
uploaded without the operator's permission.
`bun.lock` in this folder keeps the packages from npm the same in every build, and `packagesUntil` in `inputs.json` is the newest date for a package
it doesn't have yet. The date alone let one through: npm's `latest` tag moved, and the same date gave another version (bug 906). To take newer
packages on purpose, move the date, delete their lines from `bun.lock` and compare the `bun.lock` of both engine files afterwards.
The packages inside carry a hash of their content in the file name, because Bun caches a local package by its path alone: a second build
of the same version would otherwise install the first one.

Upstream's licence (Sustainable Use License 1.0) and its notices are inside the file. It may be passed on free of charge for non-commercial
use only; selling zigmini needs the permission of the engine's author first (operator decision, 2026-12-23).

## Check the update from the engine before

`test/contract/engine-handoff-chain`, `engine-store-raise`, `engine-store-raise-works` and `engine-store-rollback` need two engines: the
one the update leaves and the new one. A full test has only the new one, so it skips them (one case of `engine-handoff-chain` still runs).
Run them once by hand for each engine users can come from, and look for `0 skip` in the output:

```sh
ZGW_STORE_OLD_ENGINE=<engine folder of 5.1.79> ZGW_STORE_NEW_ENGINE=<engine folder of 5.1.188> ZGW_OMO_BIN=<new folder>/node_modules/.bin/omo \
  bun run heavy test -- bun test ./test/contract/engine-handoff-chain.contract.test.ts
```

`engine-handoff-chain` also takes an engine of 5.1.188 as the old one, such as `0.0.1-beta`; the other three raise the store of 5.1.79.
An engine folder is the one that holds `node_modules/.bin/omo`. `bun test/fixtures/contract-engine.ts` builds the engine a checkout pins and
prints its path, so a checkout of the release before gives the old one.

## Patches of OMO 5.1.188 / senpi 2026.12.23-4

| Patch | Why the gateway needs it |
|---|---|
| **senpi** | |
| original-input | the gateway's receipt of what a person or a work's owner wrote reaches the session |
| thinking-scope | a session keeps its own thinking level; other OMO programs on the Mac do not change it (bug 369) |
| settle-order | clients hear that a turn is over after the extensions did |
| restart-contract | after a stop, crash or kill the engine neither opens a session nor continues a run by itself; the gateway does (senpi#8501 is off). A clean stop also leaves a root session's cut run unmarked: upstream marks it (senpi#7020) and lifts the mark by continuing, so with that off every later watch update waited for a person. A child's run keeps the mark, its parent resumes from it |
| compile-cache-env | sub-hosts use the gateway's compile cache folder (bug 452) |
| account-hold-recheck | the operator's message rechecks an account that was held for a limit (bug 354) |
| git-guard-env | sub-hosts keep the gateway's git security check (bug 499) |
| provider-port | one view of the accounts, a final request hook, final refusals, and no old picture shown as a new one on the flat path (bug 150) |
| review-policy | a reviewer's research commands are checked by the permission rules |
| rpc-port | input ids, resuming a queued input, named permission dialogs, questions that wait without a time limit and survive a restart (bugs 32, 69, 151) |
| required-question-safe-point | an update may take over a session that only waits for an answer; the question is asked again (bug 511). The wait of a turn on its own required question is no stall and doesn't count towards the turn's maximum runtime of six hours; the answer goes on with what was left (bug 809) |
| session-held-reopen | a successor waits for the other gateway slot to let a session go (bug 562) |
| rpc-login | signing in again and cancelling a sign-in from the gateway's screen (bugs 617, 618) |
| question-chat-input | only an answer on the card ends a question; a chat message or another session does not |
| compaction-port, compaction-recovery | a failed summary says why and keeps the conversation, a cut-off summary is never used, a too large one is asked again without its pictures only, a used-up account hands over to another signed-in model |
| provider-failover | a refused 1M window is asked again at the normal size and does not block the account (bug 234) |
| compaction-long-context | which model summarizes a long Claude conversation without usage credits |
| compaction-original, -payload, -reopen | the person's own words survive every summary, are checked before a request and after a restart (improvement 357) |
| resume-release-barrier | a second Resume releases a newer Stop (bug 459) |
| fallback-restore | a fallback keeps the thinking level, and a new sign-in brings the first model back (bug 641) |
| extra-usage-release | bought extra usage lifts a limit block (bug 678) |
| agent-tool-authority, agent-isolation-t02 … t19 | the rules of registered agents (improvements 294 and 522) |
| fallback-revert-policy | a session stays on the model that took over until the first one is free again; upstream's new default goes back to the blocked model at every turn |
| bridge-drain | the engine hands its sessions over when the bridge asks for it; upstream listens only to its own supervisor, which the gateway does not run |
| listen-startup-notice | an engine started with `--listen` no longer writes "startup has not finished" every 10 seconds for as long as it runs |
| one-binding | two opens of one session at the same time share its binding; before, the session started twice and a child task refused the Resume of its parent (bug 746) |
| run-resume-repeat | a paused child answers its parent's Resume within 10 seconds, and the same Resume asked again is no refusal; before, a compaction left the child paused for good (bug 448) |
| person-stop-kept | a parent that goes on releases only its own hold on a sub task; a person's Stop of that sub task stays until a person resumes it or writes to it, and the parent hears that a person holds it. Before, a Stop older than the parent's pause was released too, and the sub task went on by itself (bug 721) |
| state-dir-removal | a monitor's state folder is removed once when two places ask at the same time; Bun refused one of them with EPERM (bug 766) |
| command-keeper | shell commands that a session left running go on in the gateway's command keeper while an update ends the engine, and the next engine takes them back before its watches (bugs 704 and 747). One that does not answer is told as gone only when its process is |
| task-send-lane | a message to a sub task that is being compacted waits in its queue at once (bug 711) |
| stop-session-work | a full stop of a session (`stop_session`, `/stop all`) also ends its workflows, workpools and child tasks |
| held-queued-input | the operator's message that waits behind a turn ending in a usage limit stays queued, so the gateway resumes it (senpi#6868) |
| find-unsearched | a file search that left the macOS privacy folders out (senpi#7562) names them to the model |
| monitor-wake-pause | five monitor wakes in a row without a tool call pause those monitors, as before senpi#7685, which only paced them |
| owner-message-first | a message of the owner ends the answer being written and is read at once (bug 719). What was written stays as a normal answer, without unfinished thinking. A tool, a tool call being written and any other input are left alone, and the answer after an interrupted one is written to its end. On the Claude subscription the interrupted turn counts as sent, so Claude Code gets only the new message |
| resume-while-starting | `resume_queued_input` answers `busy` while a message or a notice starts a turn; before, the second of two messages could run first (bug 718) |
| chatgpt-usage-method | an account signed in with "Continue with ChatGPT" is not asked for its usage, which ChatGPT refuses to that sign-in, and `/gpt-account` says where to see the limit instead of asking for a new sign-in. A reading carries a hash of its account, so another account in the same slot does not show it (bug 763) |
| monitor-session-env | a command watch, also one that comes back after an update or a restart, gets the session values bash gives (PI_SESSION_FILE and the other PI_* values), from the same place, so its session can cancel its heavy command and the git guard knows whose git it is (bug 771) |
| ended-work-hold | `interrupt { background: "hold" }` holds a session and does nothing else: its queue, background commands and watches stay, and its sub tasks pause. The gateway sends it when the turn of a work's end report is over; before, an active goal, a watch or a sub task started further turns (bug 768) |
| claude-login-renewal | the usage look has the Claude CLI renew an expired login of an account no turn runs on, by asking it for its plan usage only: no model request, under the lock a turn's renewal takes. Before, such an account's limits stayed unread, and a limit the person had reset kept it blocked (bug 796). `get_subscription_limits { look }` looks before it answers. The account lists no longer call an account blocked whose newer usage lifted the limit (bug 797) |
| oauth-error-copies | a refused token renewal is known as one in the bundled engine, too. The bundle has a copy of the sign-in error classes in the chunk of every provider's sign-in flow, so `instanceof` missed the error: the request failed instead of going on with the next account, and the dead refresh token stayed (bug 801) |
| saved-token-renewal | the usage look renews an expired token that the engine keeps in `auth.json`, with the exchange and the lock of a request: of a ChatGPT account (older sign-in) before it reads the limits, and with `look` also of a provider the engine doesn't poll, such as xAI and Kimi. `signInNeeded` names the accounts whose renewal the provider refused (bug 799) |
| question-idle-sweep | a session whose required question was asked again after an update or a restart is not swept as idle while the question waits; before, the sweep closed the session after 30 minutes and cancelled the question (bug 811) |
| text-is-no-path | long text in a tool call no longer refuses the call. The engine checks every path a call names against the folders the OmO desktop moved, and two apostrophes in a prompt make one "path" of the text between them. What is too long to look up is judged by its first part that cannot be looked up, and a NUL ends a path (bug 813). Whether a name can exist is judged by its shortest start that is too long, found with a binary search; halving the name jumped over it for 317 to 511 Korean letters before the first slash (bug 836). A loop of links, a locked folder of the user and a lookup that does not end refuse as before |
| chatgpt-retired-models | the ChatGPT subscription no longer lists gpt-5.5 and gpt-5.3-codex-spark, which OpenAI ended for that sign-in (bug 843). The engine only adds the server's list to the one it is built with, so a model leaves the screen only when it leaves the built-in list. A web search with a ChatGPT token asks the subscription's default model instead of gpt-5.5. With an OpenAI API key gpt-5.5 stays. The patch changes the committed list and its checksums; the script that writes them (`generate-models.ts`) is not part of the build. |
| monitor-own-stop | the exit summary of a monitor that `kill_bash` ended goes with the next turn instead of waking the session, with the lines it had not delivered yet. `kill_bash` already told the model. A monitor that ends by itself, by its deadline or in a crash wakes the session as before, also together with a stopped one |
| parked-transcript | a session on the Claude subscription that was parked goes on in its Claude Code conversation, so the prompt cache is still read; before, it sent its whole history again when its last turn had ended with a tool or its requests had carried a note the session file has not. The engine took Claude Code's own row for a denied tool for a message without an answer, and saved a list rebuilt from the session file as what was sent (bug 863) |
| chatgpt-account-test | `test_provider_account` tests a ChatGPT account, too: one short request through the code of a turn, on that account only, never sent again and with the answer of the Claude test (improvement 889). `get_provider_accounts` marks the accounts it takes with `testable`, so the gateway shows no button on an engine without it. No pin, order, block, usage reading or `check` is written; only a due token renewal is saved |
| monitor-handover | what a watch was about to tell when its session closes is told once after the next open (bug 980). The engine collects the results of a watch for two seconds and threw them away at every close: for an update, an unload, `close_session`, a session switch and a reload. The end of a watch now goes into the session file, through what `update-background` added for a closing session. The lines of a watch that runs on go along with its entry on the saved list (`untold`, an optional field that an older engine skips), and a line that its command prints again at the restart is told once. Three other places kept such a message in memory only: the queue of a turn that the close cut, the time in which the `agent_settled` handlers run, and the list for a person's next message. A held session keeps the end of every watch and not only the latest wake. A close on request (`unload_session` with `graceful`) still drops everything |
| glob-windows-fd | on Windows, `find` and `glob` find files again when the pattern names a folder, and the answers are those of a Mac with every version of `fd` (bug 1003). Upstream rewrites the `/` of such a pattern for the `fd` of August 2026, and `fd` 10.5.1 finds nothing with that. The engine now gives `fd` one regular expression, made by the rules it already had for searching without `fd`. On Windows a `\` in a pattern separates folders like `/`. The engine also downloads one pinned release of `fd` with a SHA-256 for each platform instead of the newest one, a search says why there is no `fd`, and first searches that start together no longer spoil each other's download. Before you move the pin, run the table of patterns in `.omo/evidence/glob-windows-fd-cd9bcdc5/` on Windows and on a Mac |
| glob-exact | `find` and `glob` give exactly the files a pattern names. Upstream splits a pattern with a full path or `..` into a folder and a rest and then searched the rest at every depth (bug 1016). The rest now starts right below that folder, with and without `fd`, and the search goes no deeper than the pattern can reach. Every pattern goes to `fd` as the regular expression of `glob-windows-fd`, on every platform, because `fd`'s own globs count `?` and `[...]` in bytes and drop the empty branch of `{,x}` (bug 1013). |
| glob-anchored | a pattern with a folder, such as `src/*.ts`, starts at the search path, with and without `fd`, as in a shell, in ripgrep and in pi since its #12116. Upstream puts `**/` in front of it, which also matches `pkg/src` and the folders above the search path (bug 1019). `**/src/*.ts` still matches at every depth, and so does a name without a folder. The descriptions of the tools say so, and an empty answer of such a pattern gives the one for every depth |
| glob-name-forms | `find` and `glob` find a name in whichever form its characters are stored: `메` can be one character (NFC) or several (NFD), and `fd` compares what is stored (bug 1020). For a pattern with a character beyond ASCII, `?` or `[!...]`, `fd` gets an expression that matches more than the pattern, and the engine picks from what it prints, with both sides in NFC. Every other pattern is left to `fd` with its limit, as before |
| grep-globs | the globs of `grep` choose the files that `find` finds (bug 1021). The native engine and ripgrep both count bytes and drop the empty branch of `{,x}`, tell upper from lower case, and the native one started at the working folder when another one was searched. The native engine gets every glob that it reads the same way, rewritten for upper and lower case and for the searched folder. Instead of the others it gets wider ones, without a limit (`byteGlobs`), and the tool takes from what it found only the files that the globs name (`globFilter`). Without the native engine, `globFilter` chooses among the files that ripgrep lists. Upstream's test "maps every request option" expects the unchanged globs, so it fails with this patch |
| glob-escaped-folder | a full path such as `<folder>/br\[1\]/*.md` works on a Mac and on Linux (bug 1022). Upstream cuts a full path at `\` on every platform, but only on Windows it separates folders. A `..` written as `\.\.` still counts as the folder above, so a scoped search refuses it |
| update-background | an update takes a running session along at its next step and the next engine goes on with it, one session (main) can go first, and handles name their host (bug 704). A required question that waits while the update cuts the step is asked again by the next engine, and the notice of the move, which says so, is the first thing its model reads (bug 810) |
| trim-copies-entries | a compaction gives the entries it keeps new parents in copies; before, a read that ran at the same time answered with the new parent, and the gateway stored it (bug 755) |
| refusal-narrow | after a provider refuses a request, the conversation forgets only what was added after the last accepted one, with a notice in its place; a second refusal in a row takes out the whole turn, as upstream does at once (operator decision, 2026-12-24) |
| first-turn-plan | the first work request of a session opens with the todo list on every model, as in 5.1.79; the engine left it out for GPT |
| slow-command-reminder | the hidden message that tells Opus 5.6 to run the parts of slow commands at the same time asks first, where heavy slots are in use, whether the command belongs in one. The message is in the next request of the turn that ran the command; the released engine only records it, so that turn never reads it |
| python-offered-usable | the eval tool offers `py` only when the computer has a Python the engine can use, 3.10 or later (bug 1006). Upstream looks for a file with that name and reads the version at the first cell, so a Mac with only the Python 3.9.6 of the developer tools, and a Windows PC with only the launcher `py.exe`, were offered a language that always fails. The question is asked when the session opens and waited for one second at most; a slower Python is offered as before. When a model asks for `py` anyway, the refusal says why it is missing. Without the developer tools, `/usr/bin/python3` is a stub that can open an installation dialog, so it is never started then. The Python install manager of Windows downloads a Python when it is asked for one; the question switches that off |
| **omo** | |
| evidence-keep-records | the removal of 30-day-old evidence skips folders with files in git, conversation or token records, and folders it cannot check |
| memory-receipts | agreement receipts do not count as memory size (bug 300) |
| init-deep-advisor | no init-deep proposal in child sessions, one run per repository (bugs 429, 430, 784) |
| review-policy | loads the permission rules for reviewer children |
| git-master-original | the git skill without the attribution block and prefix (bug 569) |
| agent-isolation-t10, t11, t14, t15, t16, t18, t19 | the OMO side of the rules of registered agents |
| child-cut-twice | a child task that is cut off twice ends as an error, not as completed with an old text |
| run-resume-repeat | the parent's side of bug 448: a released child whose turn starts later is not taken for a held one |
| task-send-lane | a message to a running sub task arrives at its next step, and the tools say whether it still waits (bug 711); before, it came after the last answer |
| workflow-takeover | a workflow that an update paused goes on in the next engine once the old one let go of it and of its running child tasks (bug 736); before, only when the old process ended. The old engine needs the patch too |
| spawned-by-version | the session file of a sub task names its parent, its root session and its task again, so its heavy commands belong to their work, and `task.allowedProviders` no longer refuses a sub task outside its parent's process at its start. The task tool reads from the engine's version name what a sub task can be given, and could not read a name with ours behind upstream's numbers. It was so from 5.1.188-zgw.1 to 0.0.5-beta (bug 965) |
| updated-with-zigmini | the engine no longer looks on npm for a newer `omo-ai`, which is the original OMO, and offers none. `omo update`, the SDK's `install.update` and `omo doctor` name zigmini's update instead and install nothing. When a part of the engine is missing, the hint names zigmini's steps: `zigmini stop`, delete `~/.zigmini/omo`, `zigmini setup` (bug 968). The engine looks for a version only when the launcher's profile has an `update`, so the patch takes that out, and every hint comes from `updateTarget()` in `package-paths.js`. The self-update of the bare `senpi` command stays as it is: it refuses an engine outside a global package folder |
| desktop-engine-source | the program for computer use comes from the releases of `owen-ever/zigmini-desktop-engine`, under the tag of the OMO release the engine is built from. Upstream makes the address from the engine's own version name, and no release has ours, so computer use ended with HTTP 404 on every new installation from 5.1.188-zgw.1 to 0.0.6-beta (bug 1002). `desktopEngineRelease()` in `release-assets.ts` is the one place that takes our name off: the address, the cache folder and what `/computer status` and `omo doctor` say come from it. The check of the SHA-256 and of the Mac signature stays as it is |
| comment-checker-source | the comment checker comes from the releases of `owen-ever/zigmini-comment-checker` and is started only with the pinned SHA-256. Upstream compares it with nothing. The archive is checked before it is unpacked, and the program each time a session first needs it, so one that an older engine put into the cache is checked, too, and a damaged one is downloaded again (bug 1002) |
| ast-grep-first-use | the first call of an `ast-grep` tool downloads the pinned program when the computer has none (bug 1004). Upstream's download code and its SHA-256 were there, but only other editions of OMO called it. Calls at the same time share one download, and a session that finds the program already put there by another one uses it only if it has the same bytes. A failed download says why and is tried again at the next call. The tools also look into the folder that the installation scripts of the skill use, and those scripts no longer report success for a program that nobody can find |
| data-prep-python | `ensure-py-deps.sh` of the `data-scientist` skill gives `uv` the path of the interpreter instead of its name, for which `uv` may pick another Python (bug 1007). "Installed" now means that this interpreter can import the packages, so a folder that the old script filled for another Python is made again. `uv` is also found in `~/.local/bin`, where its installer puts it |

## Patches of 5.1.79 that were not carried over

The guards named `upstream-*` run on the unmodified engine and hold the reason: the engine does it itself now.

| Patch of 5.1.79 | Reason |
|---|---|
| runtime-compat, cli-login-url, detached-child-answer, child-engine | the engine has the same behavior |
| opus-5-6, sonnet-5-6, chatgpt-terra | the models are in the engine's list. Opus 5.6 uses its own instructions and Sonnet 5.6 the common ones (operator decision, 2026-12-23) |
| category-models, table-model-missing | the engine's own table and hand-over are used (operator decision, 2026-12-23) |
| tps | the gateway does not use it (bug 457) |
