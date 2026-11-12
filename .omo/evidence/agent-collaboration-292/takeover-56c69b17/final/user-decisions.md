# User decisions that change plan scope or ownership (work 56c69b17)

Source: gateway inbox answers and main commands. Also in `.omo/ulw-execute/ledger.jsonl` (events `decision`).

| # | Topic | Decision (operator) | Source | Effect |
|---|---|---|---|---|
| 1 | Q-07 permission hold link | "292 검사를 294에 맞춤 (추천)" | inbox question 7ae8e06e (2026-11-12) | permission to edit one line in 294-owned `host/omo-bridge/agent-tool-permissions.ts`; merged d2ed0836 |
| 2 | Q-07 never-messaged agents | "이 작업이 고침 (추천)" | inbox question 4d66f69a (2026-11-12) | permission to edit 294 card-record site (originInputSeq); merged 6492e50f |
| 3 | 403 card after target revocation (T11-A4 part) | follow-up, not built | main command_seq 34 (corrects earlier answer) | recorded as improvement 326 |
| 4 | D2 collaboration tools in 294 session baseline | "이 작업이 고침 (추천)" | inbox question 13544fdc (2026-11-12) | permission to edit 294-owned `src/agent/tool-delivery.ts` (and `tool-catalog.ts` if needed; not needed); merged d4ac6213 |
| 5 | Dev-existing failures | record only, merge allowed | main command_seq 30, 31, 36, 38, 39, 40 | bugs 321, 322, 323, 324, 327, 328 do not block the dev merge |
| 6 | Disk space | operator frees space | inbox question d47441f1 | work resumed after free space returned |
