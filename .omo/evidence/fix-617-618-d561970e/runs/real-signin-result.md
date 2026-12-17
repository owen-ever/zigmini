# 실제 계정 로그인 확인 결과 (2026-12-17 KST, 작업 d561970e)

시험용 게이트웨이 http://localhost:62848 (19판 엔진, 실제 HOME, 격리 게이트웨이 홈·엔진 agent 폴더·엔진 기억 폴더).

- Claude: 운영자가 default "다시 로그인"을 Browser login으로 실제 계정 승인까지 마쳤습니다. 게이트웨이 기록 accounts_change anthropic-subscription login outcome done, 계정 목록 default signed_in. 운영자 답(main 지시 command_seq 14): "Claude만 성공".
- 짧은 질문의 답: 시험용 게이트웨이 폴더에서 엔진 대화 기록(assistant 메시지가 든 jsonl)을 찾지 못했습니다. 답이 왔는지는 기록으로 확인하지 못했습니다.
- ChatGPT: 운영자에게 구독이 없어 실제 로그인을 하지 않았습니다. 버그 618은 로그인 주소(기기 ID 포함)까지만 확인했고, 실제 로그인은 확인하지 못했습니다.
- 키체인: 로그인 뒤 시험 항목 Claude Code-credentials-14c13f09가 생겼습니다. 격리 웹에서 계정을 지운 뒤(엔진 로그아웃) 그 항목은 없어졌고, 기존 항목 3개(Claude Code-credentials, -96138163, -b09bfc84)는 그대로입니다.
- 정리: 시험용 게이트웨이·브리지·엔진을 끄고(남은 프로세스 0), 임시 폴더를 휴지통으로 옮겼습니다.
