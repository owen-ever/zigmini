# Bug 441: setup engine license question answered by earlier input (work 64d30bb7)

## How the real PTY runs were made

- Package: `bun pm pack` of the branch tree, installed with `bun add -g` into a temp `BUN_INSTALL`, so `installKind()` is `npm` as for a user install.
- Run: `<temp>/bun/bin/zigmini setup` in a real PTY (Bun `terminal`, 160x50), `HOME` a temp folder, so the install home is `<temp>/home/.zigmini`. The production home and gateway were not used.
- Input: typed line by line after the expected text shows on the screen, with Enter sent as `\r` as a terminal does.
- Before fix: origin/dev `5a774c7f` (temp root `/tmp/zgw-consent-64d30bb7`). After fix: the final branch code (input opened at the first question), packed from the worktree on top of merge `cabeefe2` (temp root `/tmp/zgw-consent-64d30bb7-after2`).
- `*-timeline.txt`: every output chunk and input with milliseconds from start. `*-screen.txt`: the visible text.

## Results

| Run | Input | Result |
| --- | --- | --- |
| before-stray-enter | `2`, `동의`, one Enter 1.5 s later while the engine downloads (no output for about 14 s) | License question and "not accepted" print in the same millisecond (15272 ms); exit 1; no chance to type y |
| before-plain-y | `2`, `동의`, `y` after the question (engine already downloaded) | Accepted; engine installed |
| after-stray-enter | Same as before-stray-enter, fresh temp home | Question shows at 17378 ms and waits; `y` typed 3 s later is accepted; engine installed |
| after-paste | `동의\ry\r` pasted at the consent question | Consent accepted; the pasted `y` is dropped; the license question waits 3 s; `y` typed after it is accepted |
| after-enter-at-question | Enter after the license question shows | Declined as before (the answer rule is unchanged) |

`scenario-result.txt`: the old and new prompt functions given the same input orders in process (old algorithm copied from `5a774c7f` with the stream passed in). Old: an Enter typed during the wait answers the license question with "" at once; an early `y` answers before the question; a leftover `의` joins the next `y` as `의y`. New: each waits for the line typed after the question. Piped input keeps every line in both.

## Mutation runs (local, `bun run test:mutation cli-setup`, clean `env -i`, heavy mutation slot)

- Final code, seed 955165505, all 170 candidates (`ZGW_MUTATION_COUNT=200`): 170 killed, 0 survived; 17 of them are in `linePrompt`, all killed (`.omo/evidence/mutation/2026-11-25T151737.760Z-cli-setup-seed955165505.json`).
- First version (input read from the prompt's creation; replaced because `test:all` showed a second `systemSetupDeps()` in one process hit a locked stdin stream): seed 2070018610, 40 of 167 killed, 0 survived; seed 969533724, 167 of 167 killed, 0 survived (the two earlier JSON files in `.omo/evidence/mutation/`).
- New tests: 3, all mutation guards in `test/unit/cli-setup.guards.ts` (100%).
