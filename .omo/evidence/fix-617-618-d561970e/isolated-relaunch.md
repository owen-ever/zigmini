# 실제 계정 로그인 확인용 격리 게이트웨이 다시 띄우기 (작업 d561970e)

2026-12-16 22:50 KST. 운영자가 실제 계정 로그인 확인을 지금 할 수 없다고 답했습니다(main 지시 command_seq 3). 그래서 격리 게이트웨이를 껐습니다. 운영자가 확인할 수 있을 때 아래 순서로 다시 띄웁니다. dev 머지는 확인 결과가 올 때까지 보류합니다.

## 무엇을 띄우나

- 이 브랜치(`fix/login-617-618-d561970e`)의 게이트웨이 코드(`src/main.ts`)와 브리지(`host/omo-bridge/bridge.ts`).
- 엔진: 매니페스트 19판으로 만든 계약 시험 엔진(`5.1.79-zgw.19`).
- `ZIGMINI_HOME`·`ZGW_HOME`(게이트웨이 홈), 엔진 에이전트 폴더(`auth.json`), 엔진 기억 폴더, 빈 포트만 임시로 격리합니다. HOME은 실제 사용자 HOME 그대로입니다(2026-12-17 바꿈). 운영 게이트웨이, 운영 엔진, 운영 에이전트 폴더(`~/.omo/agent`), 운영 계정은 쓰지 않습니다.
- 에이전트 폴더에는 다시 로그인이 필요한 Claude CLI 계정 `default` 하나를 미리 넣습니다(값은 가짜). 그래서 「모델 계정」에 "다시 로그인"이 보입니다.
- HOME을 실제 HOME으로 두는 이유: Claude Code CLI는 로그인을 사용자의 로그인 키체인에 저장합니다. 임시 HOME에는 기본 키체인이 없어서 첫 실제 로그인이 실패했습니다(`runs/real-signin-attempt1-keychain.md`). 시험 계정의 키체인 항목 이름은 `Claude Code-credentials-<격리 계정 폴더 경로 sha256 앞 8자리>`라서 운영 항목과 다릅니다. 확인이 끝나면 격리 웹에서 그 계정을 지워(엔진이 `claude auth logout`) 항목을 없애고, 이름으로 없어졌는지 확인합니다.

## 필요한 파일

| 파일 | 위치 |
| --- | --- |
| 실행 스크립트 | `~/Documents/zigmini-output/tmp/d561970e/isolated-gateway.ts` (사본: 이 폴더의 `isolated-gateway.ts.txt`) |
| 자동 확인 스크립트 | `~/Documents/zigmini-output/tmp/d561970e/isolated-probe.ts` (사본: 이 폴더의 `isolated-probe.ts.txt`) |

임시 폴더가 지워졌으면 사본을 `.ts` 이름으로 다시 복사합니다. 스크립트는 저장소 밖에서 실행합니다.

## 다시 띄우는 순서

1. worktree `~/Developer/zgw-wt/fix-login-617-618-d561970e`가 이 브랜치인지 확인합니다. 없으면 브랜치에서 worktree를 다시 만들고 `bun install --frozen-lockfile`을 합니다.
2. 19판 엔진 경로를 얻습니다. 캐시가 3일 넘게 안 쓰이면 지워지므로, 이 명령이 없으면 다시 만듭니다. 출력의 `CONTRACT_ENGINE <경로>` 줄을 씁니다.

   ```sh
   cd ~/Developer/zgw-wt/fix-login-617-618-d561970e
   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy omo-check --clean-env -- bun test/fixtures/contract-engine.ts
   ```

3. 새 임시 폴더를 만들고 격리 게이트웨이를 무거운 명령 test 슬롯에서 띄웁니다. 에이전트는 이 명령을 백그라운드 세션(run_in_background)으로 실행합니다.

   ```sh
   cd ~/Developer/zgw-wt/fix-login-617-618-d561970e
   ROOT=$(mktemp -d "${TMPDIR:-/tmp}/zgw-d561970e-isolated-XXXXXX")
   ENGINE=<2번의 CONTRACT_ENGINE 경로>
   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- \
     bun ~/Documents/zigmini-output/tmp/d561970e/isolated-gateway.ts "$PWD" "$ROOT" "$ENGINE" > "$ROOT/launcher.log" 2>&1
   ```

4. `$ROOT/launcher.log`에 `ISOLATED_READY {"web":"http://localhost:<포트>",...}` 줄이 나오면 준비된 것입니다. 포트는 띄울 때마다 바뀝니다. 같은 값이 `$ROOT/state.json`에도 있습니다.
5. 자동 확인(로그인 주소까지, 실제 로그인 안 함)을 다시 돌립니다.

   ```sh
   bun ~/Documents/zigmini-output/tmp/d561970e/isolated-probe.ts http://localhost:<포트>
   ```

   통과 기준: Claude 다시 로그인의 첫 질문이 로그인 방식 선택이고 `https://claude.com/cai/oauth/authorize` 주소가 나옴. ChatGPT Continue with ChatGPT가 `https://auth.openai.com/api/accounts/authorize` 주소(`hasAgentHostId: true`)까지 감. 둘 다 취소는 `error: cancelled`.

## 운영자가 할 일 (main이 확인함 카드로 요청)

1. 이 맥의 브라우저에서 `http://localhost:<포트>`를 엽니다.
2. 설정 -> 「모델 계정」을 엽니다.
3. Claude `default` 계정에서 "다시 로그인"을 누르고 "Browser login (default)"를 고른 뒤 실제 계정으로 로그인합니다.
4. ChatGPT에서 "로그인"(또는 "계정 추가") -> "Continue with ChatGPT"를 고르고 실제 계정으로 로그인합니다.
5. 채팅에서 짧은 질문 하나를 보내 답이 오는지 봅니다.
6. 결과를 main에 알립니다.

## 끄기와 정리

1. 실제 계정으로 로그인했으면 먼저 격리 웹 「모델 계정」에서 그 Claude 계정을 지웁니다(그 계정 폴더의 Claude Code 로그인을 로그아웃함). ChatGPT 계정은 로그아웃합니다(토큰 취소).
2. `$ROOT/state.json`의 `pid`(실행 스크립트)에 `kill -TERM`을 보냅니다. 스크립트가 게이트웨이와 브리지를 끕니다. 백그라운드 세션이 끝났는지 확인합니다.
3. `ps -axo pid,command | grep -F "$ROOT"`로 남은 프로세스가 없는지 확인합니다.
4. `$ROOT` 폴더를 통째로 휴지통으로 옮깁니다.

## 이번 실행(2026-12-16 22:36~22:50 KST)

- 첫 실행은 실행 스크립트의 PATH에 `node`가 없어 엔진이 시작하지 못했습니다. PATH를 고친 스크립트가 지금 사본입니다.
- 자동 확인 결과: `runs/isolated-probe.raw.txt`.
