# 증거: 버그 679(이전 도구로 옮긴 설치의 음성 "설치됨" 오판정)와 개선 680(업데이트 꾸러미 정리)

- 작업: 6f3f3efc, 2026-12-22 KST. 코드는 바꾸지 않았습니다.
- 기준 코드: origin/dev `a385152b7`.
- 운영 맥에서는 폴더 목록(이름, 종류, 크기, 수정 시각)만 읽었습니다. 운영 DB와 백업 파일은 열지 않았습니다. 아무것도 지우거나 바꾸지 않았습니다.
- 운영 게이트웨이에는 읽기 전용 `GET /api/health`만 보냈습니다. 답의 `voice`는 `off`, 버전은 2.6.2-beta였습니다.

## 재현 방법

아래 스크립트를 저장소 밖 임시 폴더에 두고, 깨끗한 환경으로 실행했습니다.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  bun repro.ts <worktree> <임시 폴더>/work
```

- 음성 두 경우는 임시 폴더 안에 홈을 따로 만들어 실제 함수(`voicePlan`, `VoiceSetting`, `VoiceInstaller`, `handleVoiceInstall`, `handleVoiceSetting`, `voiceAgentSpec`)를 부릅니다. 설치 시작은 가짜로 바꿔 아무것도 받지 않습니다.
- 정리 규칙 두 개(`backupCandidates`, `updateCandidates`)는 운영 폴더의 목록만 넘겨 지금 규칙의 후보를 셉니다. 파일은 열지 않습니다(`readdirSync`, `lstatSync`만 씀).

```ts
import { mkdirSync, writeFileSync, existsSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
const WT = process.argv[2]; const T = process.argv[3]; const HOME = process.env.HOME;
const { voicePlan } = await import(join(WT, "src/cli/migrate.ts"));
const { VoiceSetting } = await import(join(WT, "src/voice-setting.ts"));
const { VoiceInstaller, voiceLayout } = await import(join(WT, "src/voice/install.ts"));
const { voiceAgentSpec } = await import(join(WT, "src/voice/agents.ts"));
const { handleVoiceInstall, handleVoiceSetting } = await import(join(WT, "src/voice-api.ts"));
const { backupCandidates } = await import(join(WT, "src/housekeeping/collectors/db-backup.ts"));
const { updateCandidates } = await import(join(WT, "src/housekeeping/collectors/update-file.ts"));
const paths = { ports: { stt: 8787, tts: 23245 }, launchdPrefix: "com.example.zgw", logs: join(T, "logs") };
async function voiceCase(label, withPlan) {
  const home = join(T, label); const layout = voiceLayout(join(home, "voice")); mkdirSync(layout.root, { recursive: true });
  const settingFile = join(home, "voice-setting"); writeFileSync(settingFile, "off\n");
  if (withPlan) writeFileSync(layout.installed, JSON.stringify(voicePlan("/opt/homebrew/bin/uv", join(home, "old"), { paths, packageRoot: join(home, "pkg"), userHome: home }), null, "\t") + "\n");
  const setting = new VoiceSetting(settingFile, layout.installed);
  const installer = new VoiceInstaller({ packageRoot: join(home, "pkg"), layout, lock: { version: "0", asset: "a", url: "u", sha256: "0".repeat(64) } }, { progress() {}, voiceOn: () => false, applyAgents: async () => [], download: async () => { throw new Error("no download in scratch"); }, extract: async () => {}, run: async () => 1, now: () => new Date() });
  installer.start = () => Promise.resolve();
  const post = handleVoiceInstall(new Request("http://x/api/settings/voice/install", { method: "POST" }), true, installer);
  const put = await handleVoiceSetting(new Request("http://x/api/settings/voice", { method: "PUT", body: JSON.stringify({ enabled: true }) }), true, setting, () => {});
  const spec = voiceAgentSpec({ paths, userHome: home, uid: 501 }, layout, "tts");
  return { label, installedFile: existsSync(layout.installed), statusInstalled: installer.status().installed, installPost: post.status + " " + JSON.stringify(await post.json()),
    voicePut: put.status + " " + JSON.stringify(await put.json()), agentUvExists: existsSync(spec.args[0]), agentServerExists: existsSync(spec.args[3]),
    ttsModelDirExists: existsSync(spec.env.ZGW_TTS_MODEL_DIR), sttModelExists: existsSync(voiceAgentSpec({ paths, userHome: home, uid: 501 }, layout, "stt").env.STT_MODEL) };
}
console.log(JSON.stringify(await voiceCase("migrated", true)));
console.log(JSON.stringify(await voiceCase("fresh", false)));
const deps = (now) => ({ now: () => now, list: (dir) => { try { return readdirSync(dir).map((name) => { const s = lstatSync(join(dir, name)); return { name, type: s.isFile() ? "file" : s.isDirectory() ? "dir" : "other", mtimeMs: s.mtimeMs, size: s.size }; }); } catch { return null; } } });
const now = Date.now();
const bdir = join(HOME, ".zigmini/data/backups"); const udir = join(HOME, ".zigmini/update");
const ball = deps(now).list(bdir); const bc = backupCandidates({ backups: bdir }, deps(now));
const bset = new Set(bc.map((c) => c.target.split("/").pop()));
const sum = (xs) => (xs.reduce((a, x) => a + x.size, 0) / 1024 ** 3).toFixed(2) + "G";
const sq = ball.filter((e) => e.type === "file" && e.name.endsWith(".sqlite"));
console.log(JSON.stringify({ backupsSqlite: sq.length, backupsSqliteSize: sum(sq), candidates: bc.length, candidateSize: sum(sq.filter((e) => bset.has(e.name))), keptCount: sq.length - bset.size, keptSize: sum(sq.filter((e) => !bset.has(e.name))), otherEntries: ball.filter((e) => !(e.type === "file" && e.name.endsWith(".sqlite"))).map((e) => e.type) }));
const uall = deps(now).list(udir); const uc = updateCandidates({ update: udir }, deps(now)); const uset = new Set(uc.map((c) => c.target.split("/").pop()));
const tgz = uall.filter((e) => /^(prev|target)-.*\.tgz$/.test(e.name));
console.log(JSON.stringify({ updateEntries: uall.length, tgz: tgz.length, tgzSize: sum(tgz), tgzCandidates: tgz.filter((e) => uset.has(e.name)).length, prev: tgz.filter((e) => e.name.startsWith("prev-")).length, target: tgz.filter((e) => e.name.startsWith("target-")).length, logs: uall.filter((e) => e.name.endsWith(".log")).length, logCandidates: uc.filter((c) => c.target.endsWith(".log")).length, otherCandidates: uc.filter((c) => !c.target.endsWith(".log")).map((c) => c.target.split("/").pop()) }));
```

## 결과 (2026-12-22 10:24 KST 실행)

```text
{"label":"migrated","installedFile":true,"statusInstalled":true,"installPost":"409 {\"error\":\"already_installed\"}","voicePut":"200 {\"enabled\":true}","agentUvExists":false,"agentServerExists":false,"ttsModelDirExists":false,"sttModelExists":false}
{"label":"fresh","installedFile":false,"statusInstalled":false,"installPost":"202 {\"installable\":true,\"installed\":false,\"estimateBytes\":8589934592,\"progress\":{\"state\":\"idle\",\"step\":null,\"index\":0,\"total\":5,\"message\":\"\"}}","voicePut":"409 {\"error\":\"voice_not_installed\"}","agentUvExists":false,"agentServerExists":false,"ttsModelDirExists":false,"sttModelExists":false}
{"backupsSqlite":35,"backupsSqliteSize":"8.64G","candidates":21,"candidateSize":"2.81G","keptCount":14,"keptSize":"5.84G","otherEntries":["dir"]}
{"updateEntries":106,"tgz":68,"tgzSize":"1.05G","tgzCandidates":0,"prev":33,"target":35,"logs":35,"logCandidates":30,"otherCandidates":[]}
```

- 줄 1: 이전 도구의 계획 파일이 있는 홈. "설치됨"으로 판정하고, 설치 요청을 거절하고, 음성 켜기를 받아들입니다. 켤 때 에이전트가 쓸 uv, 서버 파일, 모델은 하나도 없습니다.
- 줄 2: 새 npm 설치 홈. 설치 요청을 받아들이고, 설치 전 음성 켜기를 거절합니다. 이것이 설계한 동작입니다.
- 줄 3: 운영 DB 백업 35개 중 21개(2.81G)가 지금 규칙의 정리 후보입니다. 남는 14개(5.84G)는 최근 10개와 30일 안의 것입니다. `otherEntries`의 `dir`은 옛 백업 폴더 `preupdate-beta17-...` 하나입니다.
- 줄 4: 운영 업데이트 폴더의 꾸러미 68개(1.05G) 중 정리 후보는 0개입니다. 로그 35개 중 30개(7일 지남)는 후보입니다.

## 이 맥의 음성 폴더 상태 (목록만 봄)

- `~/.zigmini/voice`: `installed.json` 하나(970바이트, 2026-10-18 16:54 KST). 내용은 이전 도구의 계획 모양(`"adopted": true`, `servers`, `models`)입니다. 설치기가 쓰는 모양(`uv`, `models`, `installedAt`)이 아닙니다.
- `~/.zigmini/migrate-result.json`: 이전 실행 2026-10-18 16:53~17:03 KST, 결과 ok.
- 옛 모델 위치: `~/.cache/huggingface` 없음. `~/.mlx-serve/models/mlx-community`는 빈 폴더(마지막 변경 2026-12-02 09:34 KST). 누가 지웠는지는 확인하지 않았습니다.
- `~/Library/LaunchAgents`에 STT·TTS 에이전트 plist가 없습니다(음성 꺼짐과 맞음).

## 측정 뒤 변화

- 문서 시험 전후로 `~/.zigmini`의 목록(깊이 2)을 비교했습니다. 새 파일은 없었습니다. `~/.zigmini/update`의 꾸러미 66개가 없어졌고, 최신 2개(`prev-2.6.1-beta.tgz`, `target-2.6.2-beta.tgz`)만 남았습니다.
- 업데이트 폴더의 마지막 변경 시각은 10:29:34 KST입니다. 이 작업의 문서 시험과 보안검사는 그 뒤(머지 차례 `final_test` 등록 10:29:48 KST)에 시작했습니다. 그 전 명령은 작업 worktree 안의 `bun install`뿐입니다.
- 정리 기능의 기록(`~/.zigmini/logs/housekeeping.jsonl`)은 2026-12-19 뒤로 바뀌지 않았고, 휴지통에도 이 파일들이 없습니다. 지운 주체는 확인하지 않았습니다.
- DB 백업 폴더는 바뀌지 않았습니다(36개, 8.7G).

## 정리

임시 폴더(스크립트와 가짜 홈)는 실행 뒤 휴지통으로 옮겼습니다. 띄운 프로세스는 없습니다.
