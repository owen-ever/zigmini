# 슬롯 상한·끝 기록 실제 경로 확인 (작업 567c0b80, 2026-12-18T17:20:46.869Z)
# 격리 홈(ZIGMINI_HOME=<임시 홈>), 실제 사용 형태: perl alarm → env → bun run heavy → host/heavy-slot.ts

## 1. 바깥 perl alarm 3초, 슬롯 상한 1분, 명령 sleep 40
명령: perl -e 'alarm shift; exec @ARGV' 3 env ZIGMINI_HOME=<임시 홈> bun run heavy test --limit 1 -- sh -c 'sleep 40; echo <표식>'
결과: 걸린 시간 3265ms, 종료 코드 142, 남은 sleep 프로세스 없음
끝 기록: signal SIGALRM, timedOut true, exitCode null (위 출력 참고)

## 2. 자체 상한 --limit 0.05분(3초), 명령 sleep 40
명령: env ZIGMINI_HOME=<임시 홈> bun run heavy test --limit 0.05 -- sh -c 'sleep 40'
결과: 걸린 시간 3148ms
$ bun host/heavy-slot.ts run test --limit "0.05" -- sh -c "sleep 40"
시간 한도 초과: test 실행이 한도 0.05분을 넘어 멈췄습니다(더 길게 필요하면 --limit <분>).
error: script "heavy" exited with code 124
EXIT=124
남은 sleep 프로세스: (no output)

## 끝 기록 파일
.end-1797614429169-2216.json
{"v":1,"kind":"test","command":"sh -c sleep 40; echo zgw567probe1797614429097","startedAt":"2026-12-18T17:20:29.169Z","session":"zgw-work-<이 작업 세션>.jsonl","endedAt":"2026-12-18T17:20:32.349Z","exitCode":null,"signal":"SIGALRM","timedOut":true,"limitMs":60000}
.end-1797614443557-2712.json
{"v":1,"kind":"test","command":"sh -c sleep 40","startedAt":"2026-12-18T17:20:43.557Z","session":"zgw-work-<이 작업 세션>.jsonl","endedAt":"2026-12-18T17:20:46.613Z","exitCode":null,"signal":null,"timedOut":true,"limitMs":3000}
       0
