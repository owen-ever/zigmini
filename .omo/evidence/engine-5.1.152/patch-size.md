# 패치별 크기와 상위 변경량 (작업 c1c1b1b8)

- 패치: origin/dev `0bb7c674`의 `host/omo-check/patches/omo-5.1.79-*.patch`(매니페스트 revision 19 순서).
- 파일 수: 패치가 고치는 파일. senpi = `@code-yeongyu/senpi`와 `senpi-codemode`, omo = `omo-ai`, pi = `@earendil-works`.
- 상위 변경: 패치가 고치는 senpi 파일별 JS를 `packages/coding-agent/src/<경로>.ts`로 대응시켜 senpi 태그 `v2026.11.18-3`과 `v2026.12.18-4` 사이의 `git diff --numstat`을 더한 값입니다. 여러 패치가 같은 파일을 고치면 각 패치에 같은 파일의 변경량이 들어갑니다(합치면 겹쳐 셉니다).
- 모두 측정값입니다(확인됨).

| 패치 | 파일 | senpi | omo | pi | 블록 | 줄 | 상위에서 바뀐 senpi JS 대응 파일 | 그 파일들의 상위 변경 줄 |
|---|---|---|---|---|---|---|---|---|
| rpc-port | 27 | 27 | 0 | 0 | 76 | +212/-58 | 17/20 | 2124 |
| compaction-port | 27 | 27 | 0 | 0 | 150 | +649/-809 | 19/21 | 5643 |
| provider-port | 14 | 10 | 1 | 3 | 41 | +127/-34 | 9/9 | 1159 |
| runtime-compat | 2 | 2 | 0 | 0 | 3 | +14/-2 | 2/2 | 545 |
| compaction-recovery | 8 | 8 | 0 | 0 | 64 | +344/-59 | 7/7 | 5291 |
| provider-failover | 2 | 2 | 0 | 0 | 3 | +9/-2 | 2/2 | 135 |
| compaction-long-context | 2 | 2 | 0 | 0 | 4 | +51/-5 | 2/2 | 4095 |
| memory-receipts | 1 | 0 | 1 | 0 | 1 | +1/-1 | 0/0 | 0 |
| agent-tool-authority | 6 | 5 | 0 | 0 | 13 | +366/-2 | 4/4 | 4652 |
| thinking-scope | 3 | 3 | 0 | 0 | 6 | +30/-2 | 3/3 | 4538 |
| compaction-original | 25 | 25 | 0 | 0 | 130 | +1000/-115 | 13/15 | 6653 |
| compaction-original-payload | 8 | 8 | 0 | 0 | 26 | +173/-36 | 5/6 | 725 |
| settle-order | 1 | 1 | 0 | 0 | 2 | +5/-1 | 1/1 | 4042 |
| restart-contract | 5 | 5 | 0 | 0 | 7 | +32/-9 | 5/5 | 572 |
| init-deep-advisor | 1 | 0 | 1 | 0 | 1 | +1/-1 | 0/0 | 0 |
| compile-cache-env | 1 | 1 | 0 | 0 | 1 | +3/-0 | 1/1 | 36 |
| resume-release-barrier | 2 | 2 | 0 | 0 | 4 | +24/-3 | 2/2 | 4075 |
| account-hold-recheck | 1 | 1 | 0 | 0 | 4 | +13/-4 | 1/1 | 4042 |
| review-policy | 2 | 1 | 1 | 0 | 5 | +18/-5 | 1/1 | 28 |
| git-guard-env | 1 | 1 | 0 | 0 | 3 | +23/-1 | 1/1 | 36 |
| required-question-safe-point | 5 | 5 | 0 | 0 | 13 | +79/-20 | 5/5 | 331 |
| session-held-reopen | 2 | 2 | 0 | 0 | 5 | +21/-9 | 2/2 | 574 |
| git-master-original | 2 | 0 | 2 | 0 | 2 | +2/-2 | 0/0 | 0 |
| agent-isolation-t02 | 5 | 5 | 0 | 0 | 10 | +209/-8 | 5/5 | 5294 |
| agent-isolation-t03 | 2 | 2 | 0 | 0 | 6 | +126/-17 | 2/2 | 4606 |
| agent-isolation-t05 | 5 | 5 | 0 | 0 | 13 | +121/-11 | 3/5 | 4157 |
| agent-isolation-t07 | 8 | 6 | 0 | 0 | 17 | +167/-17 | 6/6 | 4178 |
| agent-isolation-t08 | 7 | 7 | 0 | 0 | 29 | +417/-24 | 7/7 | 456 |
| agent-isolation-t09 | 22 | 22 | 0 | 0 | 45 | +407/-65 | 20/20 | 5407 |
| agent-isolation-t11 | 1 | 0 | 1 | 0 | 12 | +12/-12 | 0/0 | 0 |
| agent-isolation-t10 | 7 | 4 | 3 | 0 | 11 | +77/-13 | 4/4 | 4136 |
| agent-isolation-t13 | 14 | 14 | 0 | 0 | 36 | +310/-13 | 12/14 | 4310 |
| agent-isolation-t12 | 9 | 9 | 0 | 0 | 24 | +392/-142 | 8/9 | 309 |
| agent-isolation-t14 | 5 | 4 | 1 | 0 | 27 | +697/-23 | 4/4 | 4665 |
| agent-isolation-t15 | 1 | 0 | 1 | 0 | 7 | +7/-7 | 0/0 | 0 |
| agent-isolation-t16 | 5 | 2 | 3 | 0 | 22 | +137/-21 | 2/2 | 34 |
| agent-isolation-t17 | 10 | 10 | 0 | 0 | 38 | +306/-12 | 10/10 | 4869 |
| agent-isolation-t18 | 10 | 8 | 1 | 0 | 23 | +206/-20 | 8/8 | 4866 |
| agent-isolation-t19 | 11 | 3 | 1 | 0 | 24 | +118/-7 | 3/3 | 108 |
| rpc-login | 4 | 4 | 0 | 0 | 9 | +34/-9 | 4/4 | 1191 |
| 합계 | | | | | 917 | +6940/-1601 | 122/133(서로 다른 파일 기준) | +10550/-4355(서로 다른 파일 기준) |
