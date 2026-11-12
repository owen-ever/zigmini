# 전체 실행 출력과 읽기 안내

## 저장소 안 보존본

아래 원본과 인용은 그대로 보존했습니다. 전체 시험 stdout/stderr를 직접 읽고
홈 접두사만 `~`로 바꿔 native FREEFORM `apply_patch`로 복사했습니다.
시험 결과를 다시 생성하거나 재실행하지 않았습니다.

- [Ubuntu 원본 실패](raw/linux-before.log)
- [Ubuntu 수정 후](raw/linux-after.log)
- [macOS 영향 시험](raw/macos.log)
- [실제 소스 변이](raw/mutation.log)
- [타입 검사](raw/typecheck.log)
- [정리 관측과 Trash](raw/cleanup-resources.log)
- [원본 전체 해시, 복사 구간과 복사본 해시](raw/source-map.json)

Linux 수정 후 원본 앞의 todo 상태, macOS 원본 뒤의 LOC 결과와 변이 원본 뒤의
별도 monitor 생성 응답은 시험 stdout/stderr가 아니므로 복사에서 제외했습니다.
실패, stderr, 개별 시험 결과와 PRE/POST는 생략하지 않았습니다. 아래 과거 표는
`bash_output.text` 문자열 해시이며 보존 파일은 마지막 LF도 포함합니다.
타입과 정리는 이미 이 폴더에 있던 보존본을 그대로 복사했습니다.
정리 기록의 USER 가림과 비소유 descriptor 관측 한계도 그대로 유지했습니다.

독립 리뷰 §7의 최외곽 환경 가시성 한계는 당시의 사실로 남깁니다.
[command-envelope-proof.json](command-envelope-proof.json)은 실제 제출된
clean-env/heavy/격리 cache 명령 인수를 회수한 추가 증거입니다.
환경을 소급 측정하거나 리뷰 원문을 바꾸지 않았습니다.

## 기존 원본 안내와 역사적 해시

각 시험을 재실행하지 않고 완료된 `bash_output.text` 전체를 수집했다. 화면은 긴 줄을 줄여 보이지만 아래 tool-owned 로그에는 전체 줄이 있다. 원본 실패 명령 줄은 실제 파일을 다시 읽어 1644자와 마지막 시험 경로가 모두 보존됐음을 확인했다.

원시 아티팩트 기준 폴더:

`~/Developer/zigmini-gateway/.omo/senpi-task/children/st_01a1af2d/sessions/st_01a1af2d/2026-11-06T04-45-43.931Z_93835074-f985-4ba4-ba32-8f4b50154afd-artifacts`

이 폴더는 도구가 자동 작성한 원시 출력 보관소다. 작업자가 다른 작업트리에 쓴 파일이 아니다. 정리 대상에서 제외했다. 아래 파일을 `read`로 페이지를 나눠 읽으면 전체 stdout/stderr, 정확한 명령, PRE/POST, 실제 종료 결과를 확인할 수 있다. 로그 본문의 홈 경로를 보고서로 옮길 때는 `~`로 바꾼다.

| 실행 | 원시 파일 | 결과 |
| --- | --- | --- |
| Ubuntu 원본 | `eval-de3282b0-9aa1-47c5-8b58-f3172c9ed2da.log` | exit 1, 16 pass / 38 fail / 1 error |
| Ubuntu 수정 후 | `eval-632cf6bf-6636-4d16-95bf-71ba4bdf8de3.log` | exit 0, 76 pass / 0 fail |
| macOS 영향 시험 | `eval-f0f29dca-3d6a-4b5b-aa8c-27e1e360fd7c.log` | exit 0, 76 pass / 0 fail |
| macOS 소스 변이 | `eval-1f7fd27e-d699-4bc1-a290-cd8f2b93ede1.log` | exit 0, seed2699515350, killed9/survivors0 |
| 타입 | 이 platform 폴더의 `typecheck.log` | exit 0, `tsc --noEmit` |
| 정리 | 이 platform 폴더의 `cleanup-resources.log` | owned PID 종료, 컨테이너 없음, Trash exit 0 |

원시 아티팩트에는 출력 뒤 해당 eval의 추가 결과가 붙을 수 있다. 아래 해시는 파일 전체가 아니라 수집한 단일 `bash_output.text`에서 홈 경로만 `~`로 치환한 문자열의 SHA256이다.

| 출력 | bytes | SHA256 |
| --- | ---: | --- |
| Ubuntu 원본 | 36112 | `488625c81b5140b756f30bd053a6b835f9e6ed5e9043cdf078cf65da122cfb3b` |
| Ubuntu 수정 후 | 13498 | `1eef672f1b3f95639d7ffa3ab8e46206a2660660f21f4d037c017958d90df720` |
| macOS | 12987 | `6273611073232d0cb4f824e03628581d0088d216dcb5b64daad80172f7b57f63` |
| 타입 | 2651 | `38c5b0870fc99dc2fc923d53e1fccabd5376de16e846a4f80fee57dae8f61ca8` |
| 변이 | 15780 | `1f1f4156b42d9926af97373417104ab7fd84761bb448b9e02adafff2dfa73151` |
| 정리 사전 관찰 | 3201 | `a36d029e57b84ab2560b9d74cfab023a5d3f47937f97238d5c8f26f17684e520` |
| Trash | 2146 | `17a0f3ed933e8a1462585f8377e90e2689d6a693bee8ab7ed056ca2b02acb70c` |

`T3_CREATED`, 모든 `MUTATION_CONTROL`, 모든 `T3_MUTANT`, `T3_MUTATION`의 before/after와 killedBy는 변이 원시 파일에 있다. mutant import 오류나 timeout을 행동 검출로 세지 않았다. 한 사례는 정상 경계가 잘못 거절되는 `too_large`이고 나머지는 assertion 실패다.

실패·절차 기록:

- 독립 리뷰의 부모 경로 조회는 ENOENT였고 실제 작업트리 경로에서 찾았다.
- 최초 Git 읽기 전용 diff 검사는 pager를 종료하면서 exit 141이었다. `--no-pager`로 같은 읽기 전용 검사만 완료했고 exit 0이다. 시험은 반복하지 않았다.
- 원본 로그를 압축 복사하던 중간 초안은 정확성이 검증되지 않아 폐기했다. 그 초안을 증거로 사용하지 않았으며 원시 로그는 보존했다.
- LSP는 기존 TypeScript의 `tsserver.js` 부재와 Biome 미설치로 사용할 수 없었다. 설치를 변경하지 않고 실제 저장소 타입 검사 exit 0을 사용했다.
