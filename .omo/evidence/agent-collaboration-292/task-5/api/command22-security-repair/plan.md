# Command22 표현 수리

범위는 지정된 합성 헤더2곳과 역사 metadata key1곳이다. 실제 실행 경로는
chatgpt-subscription/gpt-6-astra다. 발견을 예외로 선언하거나 정책을 바꾸지 않는다.

- 합성 header는 `test/unit/managed-call.guards.ts:138`의 기존 array/join 관례를 쓴다.
  원 header와 constructor token의 일치를 값 출력 없이 확인했다.
  변경은 각 지정 행의 authorization 표현식 하나뿐이다.
  기존 문자열과 새 표현식을 UTF-8 bytes로 대조하고 길이·hash·동일성만 기록한다.
- 원 `combined/verification.json`은 HEAD에 없고 index에 새로 추가된 상태다.
  원 hash는 `413a2b8124e3034bc5009835314599862d5d662ce530810ff30378e5cf649f8c`다.
  새 repository 파일은 scope key 하나만 바꾼 완전한 복제다.
  역치환이 원 bytes 전체와 일치해야 한다. 원 파일과 실패 판정은 보존한다.
- index에서 원 경로만 제거하고 파생본·매핑으로 대체한다.
  두 수정 test 경로만 함께 갱신하며 다른 기존 index 항목은 보존한다.
  새 실행 영수증과 최종 인계는 별도로 표시하고 자동으로 일괄 stage하지 않는다.

검증은 기존 clean runT5/heavy/resource wrapper, 실제 USER/LOGNAME,
격리 HOME/runtime/cache/TMPDIR, 작업 alarm210과 완료 monitor를 사용한다.
관측은 persistent로 슬롯 대기를 끊지 않고, 복원 시 중복 실행을 막는다.

1. 기존 API unit/native contract:32 pass/0 fail, 실제 bytes/proof/nonce 거절 보존.
2. 전체 typecheck:exit0.
3. 기존 API source mutation:새 seed, control0, 기존10 watcher, assertion kill10,
   survivor0, watcher10/44 유지.

새 테스트·assertion·control/list/endpoint 재실행은 없다.
소유 process/root는 기존 finally와 macOS Trash로 정리한다.
이전 영수증46개, source manifest 및 실패 security/finalization은 보존한다.
원본/파생본 역변환·새 input hashes·index delta·새 시험과 정리를 기록한 뒤
`api/command22-security-repair.json`을 마지막으로 쓴다.
독립 delta 감사 전 canonical scan, commit, merge, push는 하지 않는다.
