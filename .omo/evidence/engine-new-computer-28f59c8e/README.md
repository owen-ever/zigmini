# Bugs 1004 to 1007: what a new computer doesn't have

Work 28f59c8e, branch `fix/engine-new-computer-1004-1007-28f59c8e`, from `2f336b07a`. The cause of each bug was found by work d8ab33ce; its records are in `~/Documents/zigmini-output/engine-packages-20270101/`.

## Fails before

`host/omo-check/source/trial.ts` starts an installed engine in an empty home and calls its standard tools once each. On the engine `0.0.7-beta` that was built before this work (sha256 `8f7f7b89…`, never published) it names these four bugs and nothing else.

| Computer | Right answers | What fails | Report |
| --- | --- | --- | --- |
| Mac (Apple chip), the only Python says 3.9.6 | 21 of 27 | 1004 `BINARY_NOT_FOUND`; 1005 in all four skills, `node: command not found`; 1006 `py` is offered; 1007 `uv is required` | `trial-mac-before.json` |
| Real Windows 10 PC, no Python | 22 of 27 | 1004; 1005 in all four skills | `trial-windows-before.json` |
| The same PC, only the launcher `py.exe` on PATH | 22 of 27 | 1004; 1005 in all four skills; 1006 `py` is offered | `trial-windows-launcher-before.json` |

The data preparation (1007) has no part in the Windows trial: its script needs a Python.

The trial itself was wrong twice before these runs. It waited for the ready message on the wrong output, and it sent the next request while the engine was still in a turn that the engine had started for a finished command. Now a request follows such a turn.

## Tests

- `test:engine-source` on the tree of `357440c05`: 115 files, 2,401 passed, 0 failed.
- Each new guard of a patch fails on the engine without that patch. The test files run both.
- The mutation tests that watch the changed lines, with new seeds: 6 files, 47 of 47 mutants killed (`mutation/`). Before that, every mutant of the three patches and of `skill-commands.ts` ran once, not a sample: 9, 13, 28 and 57, none alive at the end. The first runs left some alive, and guards were added for them.
- `test:mutation --base 2f336b07a` chose ten more files, only because their tests list `series.json` among the files they read (`mutation/*-mutation-select.json`). They were left to the run before the merge into dev.
- `tsc --noEmit`, the unit tests of the build, the pack, the mirrors, the revisions and the two new modules (92), and the tests that read documents, the agent page and the security check (124): pass.
- One of those passes was wrong. `doc-tests.test.ts` looks at tracked files, and it ran before the new files were added to Git. `skill-commands.guards.ts` has `README.md` and `git ls-files` in its examples and has to be listed there with a reason. The full test of the integration found it, and work 0c0f7d20 added the two lines (`d52d6bf40`). The engine isn't touched by that.
- The check that stops the build ran on the engine that was already built, before the new build: 78 places in 21 files (72 in documents, 6 in scripts). After the change: 0, and nothing but the word `node` differs.

## The built engine

- Built once, from `357440c05`: `zigmini-engine-0.0.7-beta.tar.gz`, 39,499,031 bytes, sha256 `4f9e4a5d…`, revision 9. It takes the place of the first file of 0.0.7-beta (revision 8), which was never published.
- Against that file: three more patches (`ast-grep-first-use`, `python-offered-usable`, `data-prep-python`) and the changed words in the skills. The sources, the tools, the store schema and every package from npm are the same.
- The trial at the end of the build: 27 of 27, and the model is offered `js` only (`trial-mac-after.json`).

## Passes after

All on the pinned file, each in an empty home with caches of its own.

| Check | Mac (Apple chip) | Real Windows 10 PC |
| --- | --- | --- |
| The trial, no usable Python | 27 of 27, `js` only | 27 of 27, `js` only (`trial-windows-after.json`) |
| The trial, only the launcher `py.exe` | | 27 of 27, `js` only (`trial-windows-launcher-after.json`) |
| The trial with Python 3.14.3 | 28 of 28, `js` and `py`, and a `py` cell answers (`trial-mac-python-after.json`) | not checked, the PC has no Python |
| 1004: four servers search for the first time at the same moment, three rounds | 12 of 12 right, one program left | 12 of 12 right, one program left |
| 1005: the first script of `browser`, `ulw-plan`, `ulw-research` and `visual-qa`, started with the command of the document | start | start |
| Computer use: download, SHA-256, start, state, self test with the made-up screen | pass | pass |
| Comment checker: a program that was swapped is not started and is replaced | pass | pass |
| File search | 108 of 108 | 207 of 207, the first four at once too |

The update from the engine before: `engine-handoff-chain` from the published 0.0.6-beta (sha256 `0fad267f…`) to this file: 2 passed, 0 skipped. Work that runs during the update goes on in the new engine.

Not checked: a real Mac without the developer tools (the order of the checks is guarded with a made-up file system), a usable Python on Windows, the real screen, Windows arm64, an Intel Mac, and the scripts of the skills beyond their first answer. On the Windows PC without Git the memory isn't saved: "Git is required for memory storage". That was so before this work.

## Found on the way

- The documents weren't all of bug 1005. `browser-doctor.mjs` prints the next command for the agent, and that text said `node`, too. So the build also changes the messages in the scripts of the skills.
- The Python install manager for Windows downloads a Python when `py` is started and none is installed (docs.python.org, "Using Python on Windows"). The new question at every session open would have started that, so it is switched off for the question.
- Two sub agents that prepare the data packages at the same time could have removed each other's folder after the first version of the fix. Each run now fills a folder of its own.
- Still open, not part of this work: `frontend/scripts/perfection/lighthouse-audit.py`, `ultimate-browsing/engine/executor.py` and `ultimate-browsing/scripts/extract_cookies.py` start `node` themselves. `frontend/references/design/taste-skill.md` names scripts that are not in the engine (bug 1012).

## Measured

| What | Time |
| --- | --- |
| `createRuntime` on this Mac, 10 fresh processes each, median: Python 3.9.6 only | 3.6 ms before, 17.5 ms after |
| the same with Python 3.14.3 | 3.1 ms before, 11.4 ms after |
| `py.exe -3 --version` on the Windows PC without a Python | 89 ms the first time, 12 ms after that, exit code 103 |
| first `ast-grep` search on this Mac from source, with the download | 1.0 s |

`install.ps1` of the `ast-grep` skill ran on the Windows PC without any package manager: it downloaded the pinned program into `%LOCALAPPDATA%\omo-ast-grep\bin`, and that program answered `ast-grep 0.45.0`.

One note on the work itself: a command of this work named the setting for the hooks folder of Git, only to read it, and the git guard stopped it. The step didn't need it, so the line was dropped. The guard wasn't changed.
