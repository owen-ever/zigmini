# Bug 334: web chat turn-start evidence

Before: `origin/dev` at `61a89523`, extracted with `git archive` into an owned temporary directory. After: `af600d0a`, the local merge of the parent fix `be09526e` into the manual work branch. No additional product code was changed.

| Local PNG | Open conversation / UI language | Exact chat DOM text | Inbound event sequence |
| --- | --- | --- | ---: |
| `before-agent-ko.png` | Registered agent 지민 / Korean | `zigmini가 작업을 시작했습니다.` | 11 |
| `after-main-ko.png` | Main, profile name 지그 / Korean | `지그가 작업을 시작했습니다.` | 9 |
| `after-main-en.png` | Main, profile name 지그 / English | `지그 started working.` | 9 |
| `after-agent-ko.png` | Registered agent 지민 / Korean | `지민이 작업을 시작했습니다.` | 11 |
| `after-agent-en.png` | Registered agent 지민 / English | `지민 started working.` | 11 |

Each run used Bun 1.4.2, `startQuestionGateway` from `test/contract/question-notifications.harness.ts`, and the wire-level `startSessionRpc` fake from `test/fixtures/agent-session.ts`. It started a fresh gateway with a temporary home and independent loopback ports, set the UI language and profile name through the isolated APIs, and registered 지민 through the real agent API. In Chrome, it selected the appropriate conversation, entered `QA turn-start evidence`, and pressed Send.

The fake acknowledged the gateway's real `prompt` RPC with `disposition: "started"`. After observing that RPC, the runner used `rpc.emit` to send `agent_start`, then a user-role `message_end` carrying the same session ID, prompt body and `clientInputId`. The gateway matched and consumed that input, then emitted `turn.started` (`src/hub.ts:1911–1915,3090–3095,3120–3138`). The runner read the raw inbound event in the app's Events DOM and checked that it addressed the selected conversation. It also checked for exactly one visible matching line in `#messages .system` before taking each PNG. No browser-facing event was injected. The visible `native_binding_unavailable` line is an unrelated warning from the limited fake, not part of the text assertion. No paid model ran.

Captures used OmOWright over a CDP pipe with owned headless Chrome at 1440×900, DPR 1, a fresh temp profile, muted audio, and fake media devices, as requested. Prior manual QA found that Aside CLI activated its task tab and that BrowserSkill's shared-window synchronization was unstable for repeated captures. The capture runs used the worktree's `heavy test` slot and a clean command environment. Each cleared emulation back to the original viewport, closed Chrome, stopped the gateway and fake RPC, and removed its temp home. The temporary baseline source was removed. No new entries were found under `~/.zigmini` outside the excluded `data` and `heavy-slots` subtrees; production `data` was not enumerated or opened. PNGs remain local and are Git-ignored.
