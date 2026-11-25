# Bug 441: setup engine license question answered by earlier input (work 64d30bb7)

## How the real PTY runs were made

- Package: `bun pm pack` of the branch tree, installed with `bun add -g` into a temp `BUN_INSTALL`, so `installKind()` is `npm` as for a user install.
- Run: `<temp>/bun/bin/zigmini setup` in a real PTY (Bun `terminal`, 160x50), `HOME` a temp folder, so the install home is `<temp>/home/.zigmini`. The production home and gateway were not used.
- Input: typed line by line after the expected text shows on the screen, with Enter sent as `\r` as a terminal does.
- Before fix: origin/dev `5a774c7f` (temp root `/tmp/zgw-consent-64d30bb7`). After fix: branch merge `963d2aeb` (temp root `/tmp/zgw-consent-64d30bb7-after`).
- `*-timeline.txt`: every output chunk and input with milliseconds from start. `*-screen.txt`: the visible text.

## Results

| Run | Input | Result |
| --- | --- | --- |
| before-stray-enter | `2`, `동의`, one Enter 1.5 s later while the engine downloads (no output for about 14 s) | License question and "not accepted" print in the same millisecond (15272 ms); exit 1; no chance to type y |
| before-plain-y | `2`, `동의`, `y` after the question (engine already downloaded) | Accepted; engine installed |
| after-stray-enter | Same as before-stray-enter, fresh temp home | Question shows at 15146 ms and waits; `y` typed 3 s later is accepted; engine installed |
| after-paste | `동의\ry\r` pasted at the consent question | Consent accepted; the pasted `y` is dropped; the license question waits 3 s; `y` typed after it is accepted |
| after-enter-at-question | Enter after the license question shows | Declined as before (the answer rule is unchanged) |

`scenario-result.txt`: the old and new prompt functions given the same input orders in process (old algorithm copied from `5a774c7f` with the stream passed in). Old: an Enter typed during the wait answers the license question with "" at once; an early `y` answers before the question; a leftover `의` joins the next `y` as `의y`. New: each waits for the line typed after the question. Piped input keeps every line in both.

## Mutation runs (local, `bun run test:mutation cli-setup`, clean `env -i`, heavy mutation slot)

- Seed 2070018610, sample 40 of 167 candidates: 40 killed, 0 survived (`.omo/evidence/mutation/2026-11-25T140853.009Z-cli-setup-seed2070018610.json`).
- Seed 969533724, all 167 candidates (`ZGW_MUTATION_COUNT=167`): 167 killed, 0 survived; 14 of them are in `linePrompt` (`.omo/evidence/mutation/2026-11-25T142127.815Z-cli-setup-seed969533724.json`).
- New tests: 3, all mutation guards in `test/unit/cli-setup.guards.ts` (100%).
