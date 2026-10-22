# Revision7 package DoneClaim

## 완료 범위

Work784504a7 command33의 패키지 단계만 완료했습니다.
BaseCommit은 `f85e76382b8f0a5b77582cb0d51f6af7a1282416`입니다.
revision7 manifest와 fixture 변경은 이 base 위의 **미커밋 phase input**입니다.
base commit에 새 manifest가 들어 있다고 주장하지 않습니다.
원본 `final-review-01.md`의 REJECT는 그대로입니다.

실제 후보: `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.7`.
초기 .7 부재를 확인한 뒤 기존 `buildPatched`를 omo-check 슬롯에서 실행했습니다.
보존 pristine을 소유 복사본 `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35`로 복제했습니다.
새 네트워크 설치나 upstream 조회는 실행하지 않았습니다.
기존 아홉 패치는 byte 단위로 같고 idle 패치만 마지막에 추가했습니다.
idle 패치 SHA256: `26ffafeae6e81a0e51382c96ba532efd9f7b90cb1f2b4b9135d44b2285e1afa8`.
완전 pristine 파일을 기존 `fullChain`/Bun applier로 다시 처리했습니다.
실제 수는 열 패치, 61개 manifest 파일, idle 변경 여섯 파일입니다.

## 후보 식별값

- 빌드 직후 전체 트리: `ad7ba44ed326760ac5b91e92b4b9d368682ee666ba722a92ed7e54bc9c051606`.
- 빌드 직후 launcher graph: `39e842ad5643280cb03df984276f61aa6f3fe3893401729c176d87b7f79141b1`.
- 준비 완료 전체 트리: `1fd985e3a533e94fa0b368b498fafc581db138fe5b2f43a62d5c49e3cb208eba`.
- 준비 완료 launcher graph: `b238c2d49af0ebb07b8724875c27e2b315c965575f5ffc2ae0a67e462848d75f`.
- 준비 완료 그래프는 1745개 노드와 5915개 edge입니다.
- manifest SHA256: `03d28eece123677f0043c81454c0715d7b55685de384589bcec800d89d5f3c76`.

`--version`은 exit0이며 tree를 바꾸지 않았습니다.
실제 첫 RPC 실행에서 upstream `ensureEnginePrepared`가 기존 RPC serializer guard와 stamp를 준비했습니다.
이 두 준비 파일의 전후 해시를 `candidate7.json`에 따로 기록했습니다.
준비 뒤 manifest 61개 전체 해시와 launcher/import graph를 다시 결합했습니다.
전체 prepared .6/.7 비교 결과는 idle 패치의 여섯 source 파일 차이뿐입니다.

## 검사 결과와 근거

기존 `smokeEngine(home,candidate)`를 명시적 private home에서 실행했습니다.
실제 handshake, session 열기, extension probe, session 닫기가 통과했습니다.
smoke scratch는 비었고 current link를 만들지 않았습니다.
smoke는 prompt 명령을 보내지 않으므로 provider 호출은 0회입니다.
지정한 package/revision/install 단위 검사 37개가 통과했고 실패는 0개입니다.
실제 `bun run typecheck`도 exit0입니다. 두 명령은 test 슬롯에서 한 번 실행했습니다.
기존 mismatch/order/cache/stock 보존 assertion은 유지했습니다.
`git --no-pager diff --check`는 exit0입니다.
LSP는 TypeScript tsserver 부재와 Biome 미설치로 쓸 수 없었습니다. 설치하지 않았습니다.

정확한 명령, exitcode, 원시 decisive output, 슬롯과 monitor 식별값은 `package-commands.json`에 있습니다.
home prefix만 `~`로 표시했습니다. 재실행할 때 해당 path prefix를 확장해야 합니다.
첫 diff 명령은 pager에서 대기해 작업 소유 세션을 종료했습니다.
후속 명령은 `--no-pager`로 실행해 통과했습니다. 실패 기록을 지우지 않았습니다.

## 보존과 증거 재사용

pristine, .5, .6의 전체 트리 전후 해시가 같습니다.
.6 준비 완료 트리 `4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792`를 보존했습니다.
.6 graph `5f968bc0cae2824f4fcdbbfb0bcb43c9d6f403ff6b25122dcd6920d380c432eb`도 같습니다.
`assertPrevious`와 `requestRuleIdentity`의 네 요청 hook 확인이 통과했습니다.

.6→.7 차이는 idle application의 blocking=false 전달과 관련 event/declaration뿐입니다.
provider, summary 생성, model, prompt, transport, acceptance policy를 바꾸지 않았습니다.
기존 .6 live-provider 증거는 이 불변 경로의 기존 결과로 재사용할 수 있습니다.
그 증거를 .7 live execution으로 부르지 않습니다.
새 metadata의 gateway 분류 결과는 다음 runtime owner의 .7 실제 검사가 필요합니다.
새 provider 호출은 실행하지 않았습니다.

## 정확한 source packet

이번에 작성한 source는 아래 다섯 경로 전부입니다.
`package-source-packet.json`에 각 파일의 **전체 내용과 SHA256**을 넣었습니다.
다음 runtime owner는 clean base worktree에서 apply_patch로 그대로 소비할 수 있습니다.

- `host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json`: `03d28eece123677f0043c81454c0715d7b55685de384589bcec800d89d5f3c76`.
- `host/omo-check/patches/README.md`: `85b989b11e0608fe3022c69e604e32ab5829439d47b16c4625bfdfc742c48359`.
- `test/fixtures/engine-compaction-package.ts`: `2a3e8f0ad9495c10db08e7bc2a4a55e043fd7edf1673967a95a0fca178f88110`.
- `test/fixtures/engine-compaction-package.hashes.json`: `917574e077bf48eb4cdaf24629275e1919ee36f456bf073783ba2cd0957aabb1`.
- `test/unit/engine-compaction-package.guards.ts`: `56a92cd3c02baf8bb85d781cc4b52513832f8aa1a891338b73916d37e41dadf6`.

제품 `src/engine/install.ts`, provenance helper, 기존 네 compaction patch는 수정하지 않았습니다.
revision/install 일반 검사는 이 manifest revision을 고정하지 않으므로 수정할 필요가 없었습니다.
CHANGELOG는 수정하지 않았고 source commit도 만들지 않았습니다.

## 코드 점검

fixture 책임은 패치 입력 구성이고 guard 책임은 패키지 계약 검사입니다.
수정한 TypeScript 파일의 pure LOC는 각각 44와 79입니다.
boundary parse, tagged variant, 기존 type assertion은 이번 변경 범위에서 바뀌지 않았습니다.
새 escape hatch, 방어 계층, 일회용 source helper, 함수 parameter, negative 이름, log를 추가하지 않았습니다.
기존 행동 검사는 유지하고 기계가 소비하는 revision/patch 개수만 고쳤습니다.
정리 명령의 성공 계약을 사용했으며 삭제 뒤 확인용 재조회는 하지 않았습니다.

## 정리와 다음 단계

소유 stock clone은 builder finally에서 제거했습니다.
private home/TMPDIR/agent/memory root `/tmp/zgw-c33-package-784504a7`를 제거했습니다.
node_modules는 소유 symlink만 제거했고 공유 target은 보존했습니다.
smokeEngine은 child 종료를 기다리고 socket/server를 닫았습니다.
finite monitor 네 개는 모두 exit0으로 끝났습니다. pager 세션도 종료했습니다.
실제 .7, source 변경, 모든 이전 후보와 과거 증거는 남겼습니다.
서비스, 운영 DB, 설치 engine/current link는 변경하지 않았습니다.

full test:all, 전체 mutation, 최종 security/history 검사, 같은 원래 reviewer의 후속 판정은 부모 담당입니다.
전체 기능 완료나 review 승인, dev merge, push를 주장하지 않습니다.
