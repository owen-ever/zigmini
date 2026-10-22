# Request-rule contract fixture repair

Commands 24 and 25 authorize synthetic response-shape and history-construction corrections. Product parser, model geometry, provider questions, expected JSON and acceptance remain unchanged.

## Failure and causal separation

1. The original full test run had 125 passing contracts and two failing normal-compaction cases. The fake compact response was bare prose, not the required nonempty summary envelope.
2. Wrapping that same body alone still failed. A single structured observation showed `context_budget`, accepted false, zero summary requests. The immediate failure therefore preceded the fake response; response format was not the immediate cause.
3. The old input put eight blocks of 30000 repeated padding characters in user records. Command 25 authorizes moving only repetitive padding to the existing bounded assistant-record RPC helper while keeping the eight user markers and all other requests/facts.
4. Normal compaction and record preservation then passed, but the main fixture captured an extra request. It lacked native streamKind and request-rule blocks. A limited observation identified the package's static `Facts extractor` prompt. It was a separate post-compaction memory collector, not the response being tested and not a title request.
5. The fixture now writes the existing `memory.enabled=false` setting only in its disposable project config before opening the session. This prevents the unrelated collector from competing with the transport contract. No captured request is filtered out or relabeled; all original request-count assertions remain. The native purpose probe additionally checks main requests' streamKind.

Temporary diagnostic output and the temporary main-request filtering experiment were removed. No operational config or candidate bytes changed.

## Successful geometry and preservation

| Field | Main | Work |
| --- | --- | --- |
| Estimated active input | 104659 | 104607 |
| Estimated protected user input | 67 | 67 |
| Model context window | 128000 | 128000 |
| Reserve / keep tokens | 16384 / 20000 | 16384 / 20000 |
| Preserved public user markers | 8 | 8 |
| Bounded synthetic assistant records | 13 | 13 |
| Original records compared by ID and value | 50 | 49 |

The eight marker IDs are retained in `bridge-main.json` and `bridge-work.json`. All original request-rule injection, history exclusion, tool continuation, retry, steering and post-compaction assertions remain. The public Goal/Progress/Next Steps summary body is unchanged except for its summary envelope.

## Required negative case

The existing evidence did not combine the exact original large-user input with all three required observations in one durable receipt, so one minimal regression case was added. It reuses the original eight 30000-character user records and confirms zero summary dispatches, no accepted compaction, no compaction record, unchanged original entries and unchanged active messages. `overbudget.json` preserves these observations. Passing normal geometry is not a claim that oversized protected user text can be compacted.

## Checks

- `mon_W2J5NKQC7H2WGNFY`: all three contract cases passed, zero failed. Then 64 affected CLI unit cases passed. Typecheck found two missing RPC return generics in the new negative case.
- Only those return type annotations were corrected; runtime behavior did not change.
- `mon_W79W85N7QCBQG2CW`: the two newly extended boundary cases and typecheck passed with exit 0.
- No real provider request was made. Existing fixture cleanup stops its native host, fake model and gateway and removes the temporary project/home.

This closes the two original contract failures without rerunning the same successful real-provider, renderer or Android checks.
