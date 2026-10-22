# Third and final originally allowed subscription attempt

Receipt `attempt-3.json` is preserved unchanged. Monitor
`mon_H0SH0C5JC2G4VJ36` exited 1 and all owned runtime resources were cleaned.
No process matched the owned probe/inbox/contract markers afterward.

The actual final registration is now observed: owner `tps_probe`, managed account
count 1, native auth-store read 1 and memoryOnly true. The SDK query boundary
was reached once with maxTurns 1, tools 0 and requested output cap 512.
The assistant returned `stopReason=stop`, no finite error category and four
content blocks. Native-reported output usage was **644**, exceeding 512.

The existing output-usage assertion rejected this attempt. It is not a passing
live TPS transport receipt. Neither the upper bound nor the old receipt was
changed after the fact. All three original reservations are used, including the
two conservatively counted pre-query failures. No further actual call is allowed
without an explicit new authorization.

## Offline option inspection

The installed native subscription `options.js:252-258` only assigns SDK thinking
options for a truthy reasoning level; the off path leaves them absent.
The installed SDK declaration (`sdk.d.ts:1898-1911`) states that adaptive
thinking is the default for supported models and explicitly supports
`thinking: { type: "disabled" }`.

The probe now explicitly puts that disabled setting at its existing SDK boundary,
consistent with its requested thinking-off state. This test-only change has not
been used for a new real call. It does not change product or candidate bytes.
The third receipt did not record thinking block kinds or individual SDK HTTP
usage, so this option gap is **not proof** of why output reached 644.

Native `stream-protocol.js:25-35` assigns the reported output value from SDK
usage; it does not sum the same usage value twice in that function. The receipt
does not establish whether SDK-internal calls contributed to its total.
Do not claim that an environment cap alone guarantees aggregate SDK usage.

The live utility's three-attempt limit remains unchanged and prevents a fourth
attempt. The remaining actual-provider evidence requirement is unresolved.
