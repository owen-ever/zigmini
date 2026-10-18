# Engine required-question migration evidence

## Live reissue identifiers

The isolated revision-2 candidate passed all five new migration contracts before
the additional pending-UI admission check was added. Both cross-process paths
emitted the following gateway-facing question frames:

| Path | toolCallId | requestId | Original routing id | Reissued routing id |
| --- | --- | --- | --- | --- |
| Opt-in close_session | call_q | call_q | 22428311-286e-45cc-913c-1e24ed5381bb | e6da5f85-52e1-4498-8b37-67e6c68ac4d5 |
| Native SIGUSR1 drain | call_q | call_q | d21d3ead-7b96-48f0-b116-38c324412de6 | 493cd6cd-7683-47bd-848a-701b412a286a |

`requestId === toolCallId` holds on both paths. `id` is a new UI-routing UUID.
The gateway must reply with the new `id`. Both answer paths confirmed one durable
answer-frame message and receipt by the fake model. The latter assertion parses
the frame after the extension context prepended to the provider's user message.

Native signalling uses `process.kill(pid, "SIGUSR1")`, not Bun Subprocess.kill's
string signal form.
