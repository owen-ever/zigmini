# 명령 9 소유 자원 정리

- 각 종료 실행의 cwd와 하위 경로를 native 프로세스 목록으로 대조했습니다.
  확인한 소유 시험 프로세스는 0개였습니다.
- `runCheck9`와 검토 전 파일 검사가 만든 정확한 일회성 HOME·TMPDIR·런타임 경로를 정리했습니다.
  실행 중인 명령의 경로는 지우지 않았습니다.
- 새 시드 변이 실행기의 소유 잠금 경로도 정리했습니다. 옛 공용 잠금은 사용하지 않았습니다.
- 설치 재현용 `~/Developer/zigmini-engine-5144-lab/resume9`는 검토자가 해시를 확인한 뒤 정리했습니다.
  원래 후보·기존 소유 runtime 후보·보존 pristine은 이 경로 밖이며 그대로 유지합니다.
- 임시 검토 worktree는 검토 종료 뒤 index tree와 working tree의 일치를 확인했습니다.
  그 복제본만 기준 tree로 돌리고 잠금을 해제한 뒤 정상 worktree 제거 명령으로 정리했습니다.
  공유 checkout, 원래 준비 소스, 다른 사람의 변경은 되돌리지 않았습니다.
- 읽기 전용 최신-dev 비교 worktree도 정리했습니다.
- 임시 루트 debug journal은 `diagram-pin-repair.md`로 옮겨 보존했습니다.
- 브라우저, Android 빌드·폰 연결, 실제 제공자 시험은 시작하지 않았습니다.

다음은 보존한 산출물입니다.

- `~/Developer/zigmini-engine-5144-readiness`의 staged 소스와 증거.
- 원래 preflight·원래 후보와 `~/Developer/zigmini-engine-5144-lab/omo`의 기존 소유 후보.
- 원래 역사 조사 mirror 두 개와 새 `~/Developer/zigmini-engine-5144-resume9-history.git`.
- 최초 staged 보존 tar, 원래 실패, 재실행·설치·패키지·변이·보안 영수증과 독립 검토 원문.

마지막 파일 검사에는 별도 일회성 환경을 사용합니다.
그 명령 종료 뒤 해당 환경만 정리하고 실제 결과를 최종 작업 보고에 기록합니다.
