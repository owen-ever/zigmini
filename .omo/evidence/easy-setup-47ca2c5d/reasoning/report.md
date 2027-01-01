# Thinking level of the main chat, web client

Result: done, uncommitted. The type check was not run here: the lead cancelled it and runs it once on the merged tree.

## Checks
| Check | Result |
| --- | --- |
| Unit, 101 files | 2176 pass, 3 fail. All three fixed, see the next row |
| Repeat, 35 unit files and main-thinking.contract | 858 pass, 0 fail (recheck.txt) |
| thinking-scope, model-thinking, cold-session-controls contracts | 6 pass (related-contracts.txt) |
| New tests on the unchanged code | 12 of 12 fail (red-without-change.txt) |
| Mutation, first run | page 9 of 12 (seed 145998002), gateway 9 of 9 (seed 1717551034). Three survivors led to two new assertions |
| Mutation, final run | no survivors (seeds in mutation/final-run.txt) |
| Neighbouring mutation suites | 12/12 seed 1660380, 14/14 seed 1577670590, 12/12 seed 740057504 |
| Head at 320 to 1440 px, light and dark | no overlap (layout.txt), all 16 screenshots looked at |

The browser was an own headless Chrome with a temporary profile, because the check needs fixed widths and both colour schemes.
In the "long" screenshots only the drawn words of the model and the level were replaced, to show real lengths.

## Not verified
* Type check.
* A level picked in a new session before its first message, followed by a restart of the engine as well. Only a gateway restart was tested.
* Agent conversations in a browser. Their picker is hidden there, which the guards check.
