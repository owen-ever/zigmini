# zigmini-gateway 설계 v0

상태: 초안 (2026-09-25). 선행 검증 결과는 `docs/spikes/`에 있습니다.

이 문서는 작성 당시의 설계 기록입니다. 현재 권한 프리셋(운영 `full-access`), OMO 버전(`omo/current`)과 업데이트 절차는 `docs/operator.md`와 `AGENTS.md`를 따릅니다.

## 1. 목적과 범위

zigmini(자비스 역할을 하는 개인 AI 어시스턴트)의 **게이트웨이**입니다. 사람이 쓰는 클라이언트(Discord, 앱, 집 음성·카메라, HUD)와 실행 코어(omo)를 잇는 유일한 연결고리입니다.

게이트웨이가 하는 일:
- 클라이언트 연결과 인증
- 채널이 달라도 한 사람의 대화로 묶는 세션 라우팅, 이벤트 기록
- omo의 승인 요청을 사용자에게 중계하고 위험 등급 정책 적용
- 음성 인식(STT)과 합성(TTS)을 교체 가능한 제공자로 처리
- omo app-server 클라이언트 역할

게이트웨이가 하지 않는 일:
- 지식의 저장과 판단: 뱅크 시스템이 맡습니다. 지식은 뱅크 시스템의 omo 확장과 MCP로 omo에 직접 들어갑니다.
- 작업 실행: omo가 맡습니다.
- 모델 추론: 호스트의 mlx-serve 등이 맡습니다.

## 2. 용어

| 용어 | 뜻 |
|---|---|
| 게이트웨이 | 이 저장소. 도커 컨테이너로 실행 |
| 어댑터 | 게이트웨이 내부 부품. 채널 어댑터(Discord 등), 음성 제공자 어댑터(mlx, Edge 등) |
| 뱅크 시스템 | zigmini 저장소의 지식 뱅크. 호스트에서 네이티브로 실행 |
| omo | 실행 코어. 호스트에서 `omo app-server`로 실행 |
| 클라이언트 규격 | 클라이언트와 게이트웨이 사이의 메시지 규격. 이름은 미정 |

## 3. 배치

```
[클라이언트] ── Discord / 앱(WebSocket, WebRTC) / 메뉴바 앱 / HUD
      │
[게이트웨이 컨테이너]  (Docker, Bun + TypeScript)
      │  host.docker.internal
      ├── omo app-server   ws://127.0.0.1:<port>  Bearer 토큰   (호스트, launchd)
      ├── mlx-serve        http://<host>:23244     TTS, LLM       (호스트)
      └── STT 서버         (호스트, 미정 - 7절)
omo ── 뱅크 시스템 omo 확장 + MCP ── 뱅크 시스템 host (호스트, launchd, 127.0.0.1)
```

검증 결과(`spikes/`):
- 컨테이너에서 `host.docker.internal`로 호스트 루프백 전용 omo app-server에 접속 성공. 토큰이 틀리면 거절됨. **그 말은 이 Mac의 어떤 컨테이너든 그 포트에 닿을 수 있다는 뜻이므로 토큰이 유일한 접근 통제입니다.** 토큰 파일은 게이트웨이 볼륨에 0600으로 마운트합니다.
- 컨테이너에서 mlx-serve TTS 호출 성공(한국어 WAV, 약 2초).
- 뱅크 시스템의 omo 확장은 omo 플러그인 없이 `omo app-server`에서도 로드되고, 설치된 senpi(2026.9.24-3)에서 훅이 동작함. 턴 시작 때 `/v1/context`, 종료 때 `/v1/requests`(관찰 제출) 호출을 확인. 실제 지식 주입 내용은 임시 뱅크의 검색 인덱스가 준비되지 않아(`retrieval_not_ready`) 확인하지 못함.

호스트 쪽 준비(게이트웨이 저장소가 설정 예시만 제공):
- omo 전용 에이전트 폴더(`OMO_CODING_AGENT_DIR`): `settings.json`에 `permissionPreset: "read-only"`, 뱅크 시스템 확장 경로, `mcp.json`에 뱅크 시스템 MCP
- omo app-server launchd 설정: 환경변수 `OMO_CODING_AGENT_DIR`, `ZIGMINI_HOME`, `ZIGMINI_SCOPE`, `ZIGMINI_CONNECTION`, `--listen ws://127.0.0.1:<port> --ws-auth <tokenfile>`
- 뱅크 시스템: `zigmini service install`

## 4. 게이트웨이 내부 구조

```
src/
  core/
    envelope.ts        클라이언트 규격 타입 (6절)
    sessions.ts        대화 키, 채널 → 대화 매핑, omo thread 매핑
    events.ts          이벤트 로그 (append-only)
    approvals.ts       승인 게이트: 등급 판정, 동시 발송, 먼저 온 답 채택, 기한
    policy.ts          위험 등급 정책 로더 (config/policy.yaml)
  omo/
    client.ts          app-server JSON-RPC 클라이언트 (재연결, 요청 id 관리)
    mapping.ts         omo 이벤트 → 클라이언트 규격 이벤트
  adapters/
    channels/discord/  첫 채널 어댑터 (MVP)
    channels/app/      자체 앱용 WebSocket 엔드포인트 (추후)
    voice/stt/         STT 제공자: mlx-whisper(호스트 서버), openai, ...
    voice/tts/         TTS 제공자: mlx-serve, edge, openai, ...
    voice/pipeline.ts  문장 분할, 한국어 숫자 정규화, WAV→OGG/Opus(ffmpeg)
  profiles/            personal / company 프로필 로딩
  store/               SQLite(WAL): 세션, 승인, 전달 원장. 내보내기는 VACUUM INTO
```

어댑터 인터페이스는 두 종류입니다.
- 채널 어댑터: `start()`, `onInbound(handler)`, `send(outboundEvent)`, `capabilities()`. 채널의 제약(Discord 3초 응답, 15분 토큰, 2000자, 수정 간격)은 어댑터가 흡수합니다.
- 음성 제공자 어댑터: STT는 `transcribe(audio, {lang}) → text`, TTS는 `synthesize(text, {voice, lang}) → audio`. 설정의 `stt.provider`, `tts.provider` 한 줄로 교체합니다. 참고 구조는 로컬 Hermes Agent의 제공자 등록 방식입니다.

## 5. 요청 처리 흐름

1. 채널 어댑터가 메시지를 받고 발신자를 확인합니다. Discord는 사용자 ID 허용목록으로 거르고, 모르는 발신자는 모델에 닿기 전에 버립니다.
2. 봉투를 만듭니다: 출처 채널, 신뢰 등급(DM 높음, 집 마이크 낮음), 대화 키.
3. 음성이면 STT 제공자로 텍스트로 바꿉니다.
4. 대화 키에 맞는 omo thread를 찾거나 만들고 `turn/start`를 보냅니다. 진행 중인 turn이 있으면 `turn/steer`를 씁니다.
5. omo 이벤트를 받아 채널로 보냅니다. 답변 조각은 1초 이상 간격으로 모아서 수정하고, 최종 답을 보냅니다. 음성 채널이면 문장 단위로 TTS를 돌려 보냅니다.
6. omo가 승인을 요청하면(`item/*/requestApproval`) 승인 게이트가 등급을 판정하고, 같은 승인 ID로 연결된 모든 화면에 띄웁니다. 먼저 온 답을 omo에 `{id, result:{decision, reason}}`로 돌려주고, 나머지 화면의 버튼은 거둡니다. 기한(기본 10분)이 지나면 이유와 함께 거절합니다.
7. 모든 입력, 출력, 승인은 이벤트 로그에 남습니다.

## 6. 클라이언트 규격 초안 (이름 미정)

```json
{ "v": 1, "id": "<ULID>", "ts": "<ISO>",
  "conv": "main | task:<omo thread id>",
  "src": { "channel": "discord|app|home|hud", "adapter": "discord-1", "device": "iphone|mac|wall" },
  "trust": "owner|owner-voice|unknown",
  "type": "<event type>", "data": {} }
```

- 입력: `hello`(기능 협상), `input.text`, `input.audio_note`, `input.audio.start|frame|stop`, `input.action`(승인·선택 응답), `input.interrupt`, `presence.update`
- 출력: `turn.started`, `message.delta`, `message.final`, `speech.final`, `action.request`, `action.resolved`, `progress.update`, `turn.completed`, `state.snapshot`, `notify`

Discord처럼 규격을 우리가 정할 수 없는 채널은 채널 어댑터가 번역하고, 자체 앱은 이 규격을 그대로 씁니다.

## 7. 음성

- TTS 기본: 호스트 mlx-serve의 Qwen3-TTS(`/v1/audio/speech`). `stream` 옵션은 진행 상황만 보내고 음성은 끝에 한 번에 오므로 문장 단위로 나눠 요청합니다. 응답 형식은 항상 WAV라서 음성 메시지용으로 ffmpeg로 OGG/Opus 변환을 합니다.
- STT: mlx-serve에는 STT가 없습니다. MLX Whisper는 Metal이 필요해 컨테이너 안에서 돌릴 수 없으므로, **호스트에 작은 STT 서버가 필요합니다.** 후보는 mlx-whisper를 감싼 HTTP 서버(OpenAI `/v1/audio/transcriptions` 호환)나 whisper.cpp 서버입니다. 결정이 필요합니다.
- 외부 제공자(Edge, OpenAI 등)는 같은 인터페이스로 추가만 하고 기본값으로 쓰지 않습니다.

## 8. 승인 등급 정책

`config/policy.yaml`로 관리하고 게이트웨이 시작 때 검증합니다.

| 등급 | 예 | 기본 처리 |
|---|---|---|
| T0 읽기 | 파일 읽기, 검색 | omo 프리셋이 자동 허용 |
| T1 되돌릴 수 있음 | 작업 폴더 수정 | 승인 버튼 (외부 내용을 읽은 뒤에도 승인) |
| T2 외부 영향 | 메시지 발송, HTTP 쓰기, 기기 조작 | 승인 버튼, 허용된 목적지만 |
| T3 되돌릴 수 없음 | 작업 폴더 밖 삭제, sudo | 승인 + 확인 입력. 집 마이크에서 온 요청은 거부 |

승인 버튼은 소유자 ID와 명령 원문에 묶고, 한 번만 쓸 수 있게 합니다.

## 9. 상태, 설정, 이동성

- 게이트웨이 볼륨(`/data`): SQLite(세션, 승인, 전달 원장), 이벤트 로그(JSONL), 미디어(음성 메시지). 실행 중 백업은 `VACUUM INTO`.
- 설정(`config/`, git): 게이트웨이 설정, 정책, 프로필, compose. 비밀값은 넣지 않습니다.
- 비밀값: omo 토큰, Discord 토큰 등은 볼륨의 0600 파일이나 sops+age로 관리합니다.
- 지식: 게이트웨이가 갖지 않습니다. 새 Mac으로 옮길 때는 뱅크 시스템의 export/import를 씁니다.
- 새 Mac 설치: Docker와 호스트 서비스(omo, 뱅크 시스템, mlx-serve, STT 서버) 설치 → config 저장소 복제 → 게이트웨이 볼륨 복원 → `docker compose up`.

## 10. 프로필

`profiles/personal.yaml`, `profiles/company.yaml`로 채널, 음성 제공자, 뱅크 시스템 scope, 정책을 바꿉니다. 회사 프로필은 회사 채널(Slack/Teams), 회사 허용 제공자만, 회사 scope 토큰만 씁니다.

## 11. 구현 순서

Discord 봇은 최대한 뒤로 미룹니다(사용자 결정). 첫 클라이언트는 게이트웨이가 직접 띄우는 로컬 웹 채팅 페이지입니다.

1. **MVP:** 로컬 웹 채팅(클라이언트 규격 WebSocket) → omo → 답변 스트리밍 → 승인 버튼. 이벤트 로그와 SQLite 포함.
2. 음성: 웹 페이지에서 마이크 녹음 → 호스트 STT 서버 → omo → TTS 답장 재생.
3. HUD 이벤트 구독.
4. 자체 앱(같은 클라이언트 규격 + WebRTC 음성).
5. Discord 채널 어댑터(봇이 필요해질 때).
6. 회사 프로필.

## 12. 열린 결정과 위험

| 항목 | 내용 | 필요한 것 |
|---|---|---|
| 호스트 STT 서버 | mlx-whisper 래퍼 또는 whisper.cpp 서버 | 결정 |
| 뱅크 시스템 지식 주입 확인 | 임시 홈에서 검색 인덱스가 준비되지 않아 주입 내용은 미확인 | 실제 사용하는 뱅크 홈으로 재확인 |
| Discord 봇 | 앱 생성, 토큰, 소유자 ID | MVP 착수 시 |
| omo app-server 상시 실행 | launchd 설정, 토큰 파일 위치 | MVP 착수 시 |
| 회사 환경 | Docker Desktop 기업 라이선스, MDM 정책 | 회사 도입 전 |
