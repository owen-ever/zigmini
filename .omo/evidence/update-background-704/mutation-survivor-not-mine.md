# 이 작업이 바꾸지 않은 파일에서 살아남은 변이

2026-12-24 01:38 KST에 끝난 뮤테이션에서 나왔습니다. 작업 704112bc는 이 파일을 바꾸지 않아 고치지 않았습니다. main이 따로 다룹니다.

| 항목 | 값 |
| --- | --- |
| 파일과 줄 | `src/voice/install.ts:182` |
| 변이 | statement-deletion: `return null;`을 지움 |
| 시드 | 780418952 |
| 시험 | `test/mutation/voice-install.test.ts` ("Todo 26 guard tests kill a seeded sample of code mutants of the voice install") |
| 시험한 코드 | `6038f43c8` |

## 2026-12-24 06:28 KST, `housekeeping-auto-clean` (시드 1967352249)

정리 규칙(버그 62, 704)을 바꾼 뒤 이 묶음이 골라졌습니다. 살아남은 두 변이는 이 작업이 바꾸지 않은 파일에 있어 고치지 않았습니다.

| 파일 | 줄 | 변이 |
| --- | --- | --- |
| `src/housekeeping/auto-clean.ts` | 82 | `JSON.stringify(setting, null, 2)`의 들여쓰기 2를 3으로 바꿈 |
| `src/housekeeping/engine.ts` | 135 | `result.missing = ids.filter((id) => !found.has(id))`의 부정을 없앰. 이 묶음의 가드는 `missing`을 보지 않음 |
