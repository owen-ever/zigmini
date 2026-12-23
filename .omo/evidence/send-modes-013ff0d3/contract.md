# Ultra send and Swarm send: the shared contract (work 013ff0d3)

Two more ways to send a chat message. **Ultra** runs the message with the skill `ultrawork`; **Swarm** runs it with the skill `mass-ulw`.
The approved look is `~/Documents/zigmini-output/send-buttons-mockup-20261223/index.html`, look A (`data-look="glass"`) and way 2 (`data-way="type"`).

## Wire
- No new frame and no new field. A client sends the existing `input.text` with `"/skill:ultrawork " + text` or `"/skill:mass-ulw " + text` (one space).
- The gateway stores that text unchanged. Clients derive the mode from the stored text, so a reload, another client and older messages agree.
- `splitMode(text)`: the text matches `^/skill:(ultrawork|mass-ulw)\s+(\S[\s\S]*)$` -> the mode and the rest. Everything else -> no mode and the text unchanged. A bare `/skill:ultrawork` has no mode.
- Every place that shows the user's own text uses the rest, never `/skill:...`: the bubble, the last-sent line, the reference chip and quote, the recalled text, a draft that comes back into the composer.
- The bubble head gets the tag "Ultra"/"울트라" or "Swarm"/"스웜" with the button's icon.

## When a mode is offered
All of these hold: the trimmed draft is not empty; it does not start with "/"; neither the slash menu nor the @ file menu is open; no session change runs; `GET /api/commands?conv=<conv>` lists the skill (`skill:ultrawork`, `skill:mass-ulw`), each mode on its own.
Voice auto send stays a plain send. Nothing is ever sent with a mode the conversation does not offer.

## Gateway fix (existing defect)
The engine expands `/skill:<name>` only at the very start of a prompt (engine dist/core/skill-invocation.js parseSkillInvocationTokens). The gateway puts quotes (references), the document list and the handoff memo in front of the message, so a skill command with any of them was silently not applied; a skill command as the first message of a new session also lost the handoff. The gateway now keeps the skill command first and puts that context after it.

## Capability (new app, older gateway)
- The app's `hello` declares `capabilities.skillContext: 1`. A gateway with the fix answers `capabilities.skillContext: 1` in the snapshot when the client declared it.
- Without that answer the app does not offer the modes while a reference or a document is attached. Images alone are fine: their note follows the message.
- An older app shows `/skill:ultrawork text` as it shows a typed skill command today. The web page comes from its own gateway and needs no check.

## Names
| | English | Korean |
|---|---|---|
| Buttons | Ultra send, Swarm send | 울트라 전송, 스웜 전송 |
| Tags | Ultra, Swarm | 울트라, 스웜 |
| Ultra help | Sets pass criteria and works until they are checked (ultrawork). Uses more tokens than a plain send. | 통과 기준을 정하고, 직접 확인될 때까지 합니다 (ultrawork). 그냥 전송보다 토큰을 더 씁니다. |
| Swarm help | Splits the work and runs the parts at the same time (mass-ulw). Uses more tokens than a plain send. | 일을 나눠서 동시에 돌립니다 (mass-ulw). 그냥 전송보다 토큰을 더 씁니다. |

Web shortcuts: Enter plain; Cmd+Enter or Ctrl+Enter Ultra; Option+Enter or Alt+Enter Swarm; Shift+Enter a new line. Esc hides the two buttons until the draft is empty again. No new setting.
