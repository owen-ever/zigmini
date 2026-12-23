# Ultra send and Swarm send: the shared contract, version 2 (work 013ff0d3, main command_seq 6)

The two buttons and shortcuts tell main to START A NEW WORK with the user's text. The work session runs with the skill: ultra = `ultrawork`, swarm = `mass-ulw`. Main itself never expands the skill and gets no goal; it starts the work, says shortly which one, and ends its turn.
A typed `/skill:ultrawork ...` is something else and stays as it was: main runs it, the chat shows it as typed, no tag. Look, place, motion, shortcuts, names of the buttons and tags: unchanged.

## Wire
- Client to gateway: `input.text` with `data.mode`: "ultra" or "swarm", beside the unchanged `data.text`. No "/skill:" in it. A plain send has no `mode` key.
- Stored `message.user` data: `mode` with the same value, only when sent with one. Live frame, history, reload and other clients read the tag from this field only, never from the text.
- Refused with an `error` event, nothing stored, nothing sent: any other value (`invalid_send_mode`), an empty text or a text that starts with "/" (`invalid_send_mode`), a registered agent's conversation (`send_mode_unavailable`). Never turned into a plain send.
- Capability: the client's `hello` declares `capabilities.sendModes: 1`; the gateway answers `capabilities.sendModes: 1` in the snapshot. Without that answer a client offers no mode. The old `skillContext` capability is removed everywhere.

## What main reads
The innermost body of the prompt, built by one function in src/message-references.ts that every path uses (first send, documents, a security hold's release, recovery after a reconnect, a message sent while main works):
`[ZGW_SEND_MODE]` (a tag that stays the first line whatever context is added: the engine plugin arms no skill on such a prompt), a line break, `[전송 방식 <mode>: ...]` (the directive), a line break, then the user's text byte for byte inside a Markdown code fence longer than any backtick run in the text.
The fence is only for main's prompt. The stored text, the text on every screen and the original of the input protection (bug 357, originalText) stay unfenced, exactly as typed, also when the text itself holds code fences of any length.
References, the document list and the handoff stand between the tag and the directive, in the order of a plain message. The handoff memo stands in a fence below its heading line for every message (bug 699). The directive must not contain the words ultrawork or ulw: the engine plugin arms a session on them (it masks code fences).
The directive says: the user sent this to start a new work, also when it looks like a question; call zgw_work_start once with mode "<mode>"; put the text into instructions unchanged; add what the work needs from the references, documents and images (their content or a file path), because the work cannot open this conversation's attachments; choose cwd from the conversation and ask only when that is impossible; then say shortly which work was started and end the turn.

## The work
- `zgw_work_start` gets an optional `mode` ("ultra" | "swarm"). It is stored in the start command's payload (`payload.mode`, only when given).
- The prompt of a start command with a mode is `/skill:<skill> ` + the envelope, with every inner quote of its JSON written as `\u0022` so that quoted words of the operator arm nothing, so the engine expands the skill itself (dist/core/skill-invocation.js: skill blocks, then `<user-request>\n<envelope>\n</user-request>`). Later commands of the work are unchanged.
- Everything that recognises an envelope also reads it in both of those shapes, with one shared parser: src/work.ts parseEnvelope, host/omo-bridge/task-control.ts commandEntry, host/omo-bridge/git-guard.ts latestCommand.
- Start without `mode` while a live operator message (liveMainInputs) has a mode and this conversation has started no work with that mode since that message: refused with a code that names the needed value (`work_mode_required`), so main calls again with it. The mode never gets lost silently.
- `mode` also takes "none": this start is another work, not the one the live message asked for. It passes the check and is not stored. The refusal's own sentence is enough to act on: it names the waiting message's mode and says to call again with mode "<mode>" for that work, or with mode "none" for a different work.
- A swarm work must never turn into an ultra one: neither `/skill:mass-ulw` nor anything our envelope adds may arm the plugin's ultrawork directive. The end-to-end check compares the model input of both kinds of work.

## When a client offers the modes
All hold: the draft has words and does not start with "/"; no slash or @ menu; no session change; the snapshot answered sendModes; the conversation is not a registered agent's; its command list has the skill (each mode on its own).

## Help texts
| | English | Korean |
|---|---|---|
| Ultra | Starts a new work that sets pass criteria and works until they are checked (ultrawork). Uses more tokens than a plain send. | 새 작업을 띄웁니다. 그 작업은 통과 기준을 정하고, 직접 확인될 때까지 합니다 (ultrawork). 그냥 전송보다 토큰을 더 씁니다. |
| Swarm | Starts a new work that splits the job and runs the parts at the same time (mass-ulw). Uses more tokens than a plain send. | 새 작업을 띄웁니다. 그 작업은 일을 나눠서 동시에 돌립니다 (mass-ulw). 그냥 전송보다 토큰을 더 씁니다. |
