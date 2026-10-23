# 최종 릴리스 준비 검토

**recommendation: APPROVE**
**blockers: []**

로컬 릴리스 준비의 성공 기준을 위반하는 결함은 발견하지 못했습니다. 이전 `REVIEW-SKILL-COVERAGE` 차단 사유는 `review-applicability.md:12-29`의 보완으로 해소되었습니다. 최초 REJECT와 기존 FAIL 보고서는 그대로 보존되어 있습니다.

이 판정은 준비물에 대한 승인입니다. 커밋·배포·설치 허가나 최종 릴리스 산출물 검증을 뜻하지 않습니다.

## originalIntent / desiredOutcome

실제 main→dev 변경 전체를 바탕으로, 출하·제외 목록, 다음 버전, 양언어 문서, 엔진 선택, 증거 재사용 범위와 후속 허가를 구분한 검토 가능한 릴리스 인계를 만드는 것입니다.

## userOutcomeReview

현재 준비물은 이 결과를 충족합니다.

| 기준 | 직접 확인한 결과와 근거 |
|---|---|
| 정확한 기준 소스 | 로컬 `origin/main`은 `46f57dd257c4451fbc4f2d9f4022501e20798032`, `origin/dev`와 HEAD는 `288e1f8c03e22b1cc5265cc8d05974b42035ba8c`, HEAD 트리는 `45960109e9630e331fb935fc99b951f432b11989`입니다. 부모 두 개도 `source.json`·`handoff.md`와 일치합니다. |
| 준비물 동일성 | `source.json`에 기록된 제품·문서 **10개 파일의 Git blob을 모두 재계산하여 일치**함을 확인했습니다. |
| 전체 출하 목록 | main..dev의 77개 커밋과 제품 영역별 변경 경로를 대조했습니다. 보안검사, 설치 마법사, 앱 전환·알림, 공통 규칙, 압축, 앱 프롬프트, 답변 통계, DEX 수정과 내부 시험 변경이 `inventory.md`에 대응합니다. |
| 제외 범위 | HEAD에서 도달 가능한 1,239개 커밋과 지정된 진단 기능·수신기 SHA의 교집합은 없습니다. DEX 167·178은 별도 포함입니다. 도식 180은 미착수이며 예정 버전만 `0.9.0-beta.1`입니다. 시작 조건도 이번 실제 배포 이후로 명시되어 있습니다. `docs/patch-notes-next.md:588,960-961` |
| 버전과 양언어 문서 | 패키지와 Android versionName은 beta.7, versionCode는 25→26입니다. 로컬 태그는 beta.6까지입니다. 양언어 릴리스 노트, README 변경과 operator 변경은 버전·동작·이전 의미·한계가 일치합니다. 미발행 상태도 명확합니다. |
| 패키지 입력 | `package-inputs.json` 전체를 읽고 파일 항목 209개를 확인했습니다. 필요한 엔진 입력 15개와 패치 11개가 모두 목록에 있습니다. 해당 엔진 파일과 package/README의 실제 크기도 기록과 일치합니다. 6,429,472바이트는 새 APK 없는 dry-run 값으로 구분되어 있습니다. |
| 실제 엔진 선택 | compat의 stock `5.1.35`와 manifest revision 8을 결합해 `.8`을 선택합니다. target parser→업데이트 비교→engine-only setup→설치기 경로를 읽었습니다. 설치기는 해시 검사·smoke 이후 current를 바꿉니다. `src/update/target.ts:40-84`, `src/update/request.ts:92-96`, `src/update/helper.ts:144-147`, `src/engine/install.ts:98-133,274-303` |
| 증거와 후속 의무 | 재사용 구현 검사와 미래 clean/tagged 릴리스 SHA의 APK·tarball·CI·설치 증거가 분리되어 있습니다. `scripts/release-pack.ts:169-230`의 실제 전제와 산출물이 인계 내용과 맞습니다. 각 외부 단계의 허가와 비용 0 경계도 명시되어 있습니다. |

manifest SHA-256은 직접 재계산한 결과 다음과 일치합니다.

`10e0ba1b5358611c5224ed95827820f370b183febd97a05a43be2dfa5888ee4e`

11개 패치와 installer·patch applier의 SHA-256도 기존 후보 증거와 일치했습니다.

## programming / remove-ai-slops 직접 검토

지정된 두 스킬을 읽고 준비 변경에 적용했습니다. 리팩터링 작업은 시작하지 않았습니다.

- `git diff HEAD -- src host test web scripts assets`는 비어 있습니다. package/Gradle 변경은 버전과 코드뿐입니다.
- 새 시험이나 assertion 변경이 없어 불필요한 시험, 삭제 확인용 시험, 동어반복, 구현 모사, 문구 고정 시험은 추가되지 않았습니다.
- 코드 추출·파서·정규화·fallback·의존성·진단 억제도 추가되지 않았습니다.
- 기존 메타데이터 시험의 실제 CLI 실행과 dirty tree·잘못된 태그·Android 버전 불일치 거부 경로를 읽었습니다. fixture의 registry 응답과 APK 빌드는 대체되어 있으므로 실제 발행·서명 빌드 증거로 취급하지 않았습니다.
- 양언어 노트와 보존된 실패 기록은 요청된 산출물입니다. 준비 범위를 벗어난 구현이나 새로운 유지보수 부담은 발견하지 못했습니다.

`review-applicability.md`에도 같은 관점과 모든 요청된 과적합 분류가 명시되어 있습니다. 보고서의 판단만 대신 인용하지 않고 위 항목을 직접 확인했습니다.

## 검사 증거와 정확한 한계

이번 검토에서 직접 실행한 `git diff --check`, 변경 없음 비교와 검토 소스→HEAD 구현 비교는 exit 0입니다. 시험은 재실행하지 않았습니다.

- 준비 검사 **37 pass / 0 fail**, 고정 보안검사 **2 pass / 0 fail**, 추가 파일 검사 **1 pass / 0 fail**은 `checks.md`의 기존 완료 기록을 재사용했습니다.
- 기존 typecheck·단위 2,432개·계약 132개, Android 522개와 live-only skip 1개, mutation 103묶음 기록을 원본 증거에서 확인했습니다. mutation의 개별 timeout kill 8개와 bundle timeout 0개는 구분되어 있습니다.
- 실제 호출 기록은 419/512토큰, 488.209ms, 시간·캐시 일치와 TPS 생략을 입증합니다. 숫자 live TPS 증거가 아닙니다. 644토큰으로 실패한 이전 호출도 남아 있습니다.
- 전체 후보 트리 `a11509af…8ed`와 launcher graph `384684cb…961`은 기존 provenance를 재사용했습니다. 전체 후보나 그래프를 새로 계산하지 않았습니다.
- registry·GitHub·원격 refs는 새로 조회하지 않았습니다. beta.7의 미사용 상태는 기록된 조회와 로컬 태그에 근거하며, 승인된 버전 커밋 직전 재확인이 필요합니다.
- npm dry-run을 다시 실행하거나 최종 tarball·서명 APK를 만들지 않았습니다. 모든 mutation 원본, 화면 이미지와 Android XML을 다시 검토하지도 않았습니다.
- LSP 미설치 한계, 실제 폰 및 동시 실서버 두 개 검증 부재, 원인 미확정 steering timeout, 미해결 184·185는 그대로입니다.
- **이 최종 보고서까지 저장한 뒤의 고정 tracked-file 검사는 아직 실행되지 않았습니다.** 부모가 예정된 기존 검사로 마무리할 항목이며, 통과했다고 주장하지 않습니다.

## checked artifact paths

기준 폴더는 `~/Developer/zigmini-release-prep-52ea26a7`입니다.

- `AGENTS.md`, `source.json`의 제품·문서 10개 파일과 전체 작성 변경
- `.omo/evidence/release-prep-52ea26a7/`의 기본 입력 11개, `unreleased-history.md`, `final-review-initial.md`, `review-applicability.md`
- `.omo/evidence/turn-stats-183/`의 `final-review.md`, `final-test-all.md`, `final-mutation.md`, `android-final.md`, `final-gate-matrix.md`
- 같은 증거 폴더의 `candidate8/package.md`, `candidate8/parent-resolution.md`, `candidate8/prepared-launcher.json`의 식별자 부분, `live-provider/attempt-3.json`, `attempt-4.json`
- 엔진 compat·manifest·build-id·installer, updater 관련 경로, release-pack과 관련 기존 메타데이터 시험

파일 수정이나 외부 작업은 하지 않았습니다. **현재 판정은 APPROVE이며, 남은 항목은 명시된 최종 보고서 검사와 별도 허가를 받아 수행할 릴리스 단계입니다.**
