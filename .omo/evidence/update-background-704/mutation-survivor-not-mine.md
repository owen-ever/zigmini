# 이 작업이 바꾸지 않은 파일에서 살아남은 변이

2026-12-24 01:38 KST에 끝난 뮤테이션에서 나왔습니다. 작업 704112bc는 이 파일을 바꾸지 않아 고치지 않았습니다. main이 따로 다룹니다.

| 항목 | 값 |
| --- | --- |
| 파일과 줄 | `src/voice/install.ts:182` |
| 변이 | statement-deletion: `return null;`을 지움 |
| 시드 | 780418952 |
| 시험 | `test/mutation/voice-install.test.ts` ("Todo 26 guard tests kill a seeded sample of code mutants of the voice install") |
| 시험한 코드 | `6038f43c8` |
