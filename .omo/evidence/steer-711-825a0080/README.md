# Bug 711: a message to a running sub task (work 825a0080)

Real engine host in an isolated home, local scripted model. Test: `test/contract/dag-send-steer.contract.test.ts` (13 cases).

| File | What it shows |
| --- | --- |
| `dev-engine.txt` | The test on dev `7d46280c9` (engine `5.1.79-zgw.23`): 3 pass, 10 fail. 6 of the 8 reproduction cases fail. |
| `patched-engine-6-runs.txt` | The test on the patched engine, six runs in a row: 78 of 78 pass. |
| `mutation-sweep-seed11863357.json` | Every mutant of the added patch lines that the guards run: 57 of 57 killed. |

Request of the child's model that carried the message (the child reads three files; request 4 is its final answer):

| Sender and child | dev | patched |
| --- | --- | --- |
| workflow `send`, running | 5 | 2 |
| `agent()` handle, running | 5 | 2 |
| `task_send`, running | 2 | 2 |
| `task_send`, running, parent session closed | 5 | 2 |
| workflow `send`, compacting | not within 60 s | first after the compaction |
| `task_send`, compacting | first after the compaction | first after the compaction |

The 8 reproduction cases ran 17 times on the patched engine and passed each time, and 3 times on dev, with the same 6 failures each time.
Two earlier versions of the test failed once each on the patched engine. Both were faults of the test: it went on before the message was
in the child's queue, and it counted model requests of other sub tasks. It now waits for the child's own record and counts by session.
