# 버그 643 고치기 전·고친 뒤 재현 (작업 57ee72a7, 2026-12-19 KST)

## 1. 실제 머지 fee4968b의 변경(README 그림 9개 파일)

- 트리: fee4968b^1 위에 이 브랜치의 src/merge/classify.ts, src/cli/merge-check.ts, test/doc-tests.json만 넣은 커밋(base) + `git diff --binary fee4968b^1 fee4968b` 적용(readme).
- 명령: `zigmini merge-check --tested <base> --branch readme --target <base> --repo <임시 clone>`

### 고치기 전 코드(origin/dev 0f871c11의 src): 종료 0
```
MERGE_CHECK_SUMMARY {"verdict":"docs_only","files":9,"docs":9,"code":[],"versions":[]}
다시 시험하지 않아도 됩니다. dev 머지 전 zigmini scan은 그대로 합니다.
```
### 고친 뒤 코드: 종료 4
```
MERGE_CHECK_SUMMARY {"verdict":"doc_tests","files":9,"docs":9,"code":[],"versions":[],"docTests":["README.ko.md","README.md","docs/images/architecture.svg","docs/images/feature-phone.png","docs/images/feature-security.png","docs/images/feature-work.png","docs/images/hero.png","docs/images/zig-icon.png"],"tests":["test/unit/diagram-format.test.ts","test/unit/doc-links.test.ts","test/unit/fresh-install-check.test.ts","test/unit/manual.test.ts","test/unit/package-shape.test.ts"]}
시험이 읽는 문서가 바뀌었습니다. 문서 시험만 돌립니다. dev 머지 전 zigmini scan은 그대로 합니다.
  README.ko.md
  README.md
  docs/images/architecture.svg
  docs/images/feature-phone.png
  docs/images/feature-security.png
  docs/images/feature-work.png
  docs/images/hero.png
  docs/images/zig-icon.png
돌릴 명령:
  bun test test/unit/diagram-format.test.ts test/unit/doc-links.test.ts test/unit/fresh-install-check.test.ts test/unit/manual.test.ts test/unit/package-shape.test.ts
```
### 출력된 명령을 readme 트리에서 실행: 종료 1
```
106 | 			else expect(commands.has(word) ? word : `missing: ${word}`).toBe(word);
Received: "missing: agent"
(fail) doc links (Todo 31) > every `zigmini <command>` in the public README and setup guide exists in `zigmini --help` [44.36ms]
(fail) doc links (Todo 31) > every `zigmini <command>` in the public README and setup guide exists in `zigmini --help` [44.36ms]
 74 pass
 1 fail
Ran 75 tests across 5 files. [2.76s]
```
뜻: 고치기 전에는 시험 없이 통과(종료 0)했습니다. 고친 뒤에는 종료 4와 문서 시험 명령이 나오고, 그 명령이 dev를 깨뜨린 doc-links 실패를 머지 전에 잡습니다.

## 2. 새 가드(merge-check.guards.ts의 bug 643 가드 6개)

### 고치기 전(origin/dev src): bun test 종료 1
```
error: expect(received).toBe(expected)
Expected: "test/doc-tests.json"
Received: undefined
(fail) bug 643: parseDocTests accepts the list and refuses any other shape [0.25ms]
(fail) bug 643: untestedDoc matches a folder prefix or one exact path [0.09ms]
error: expect(received).toEqual(expected)
(fail) bug 643: a README change that a documentation test reads gives doc_tests, exit 4 and the test command [363.67ms]
error: expect(received).toEqual(expected)
(fail) bug 643: only untested documentation or a version value stays docs_only with exit 0 [360.82ms]
error: expect(received).toEqual(expected)
(fail) bug 643: the list comes from the merged tree, a changed docs/ file counts, and a broken list is an error [244.50ms]
(pass) bug 643: the merge turn still counts a README branch as docs only [373.48ms]
Ran 6 tests across 1 file. [1363.00ms]
```
### 고친 뒤: bun test 종료 0
```
(pass) bug 643: parseDocTests accepts the list and refuses any other shape [0.28ms]
(pass) bug 643: untestedDoc matches a folder prefix or one exact path [0.06ms]
(pass) bug 643: a README change that a documentation test reads gives doc_tests, exit 4 and the test command [544.10ms]
(pass) bug 643: only untested documentation or a version value stays docs_only with exit 0 [373.92ms]
(pass) bug 643: the list comes from the merged tree, a changed docs/ file counts, and a broken list is an error [528.62ms]
(pass) bug 643: the merge turn still counts a README branch as docs only [382.51ms]
Ran 6 tests across 1 file. [1.85s]
```
