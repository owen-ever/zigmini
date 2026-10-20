import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type LaunchdContext, type LaunchdDeps, restartCommand, startCommand, statusCommand, stopCommand, systemContext, systemDeps, UPDATER_COMMAND } from "./launchd.ts";
import { cliGate, consentCommand, consentSummary, EXIT_DECLINED, loadNotice } from "../consent/consent.ts";
import { installKind } from "../runtime/install-kind.ts";
import { LEGACY_HOME } from "../runtime/paths.ts";
import { doctorCommand, systemDoctorDeps } from "./doctor.ts";
import { setupCommand, stdinPrompt, systemSetupDeps } from "./setup.ts";
import { pairCommand } from "./pair.ts";
import { setupHint } from "./setup-hint.ts";
import { helperCommand, updateCommand } from "../update/cli.ts";
import { handoffCommand } from "../update/handoff-system.ts";
import { HANDOFF_COMMAND } from "../update/strategy.ts";
import { ROTATE_COMMAND, ROTATE_RUN_COMMAND, rotateCommand } from "./rotate-main.ts";
import { EXIT_USAGE, parseMigrateArgs, parseMigrateRunArgs, runMigrate, runMigrateRun, systemMigrateDeps, systemMigrateRunDeps } from "./migrate.ts";

export const HELP = `zigmini - 개인 AI 에이전트 게이트웨이

처음 설치했으면 먼저 \`zigmini setup\`을 실행하세요. setup이 권한 동의, 엔진 설치, 설정, 시작을 합니다.

사용법: zigmini <명령> [옵션]

명령:
  setup                       설치합니다: 홈 폴더, 엔진, 설정, launchd 등록과 시작
  start                       게이트웨이와 브리지를 launchd에 등록하고 시작합니다
  stop                        게이트웨이와 브리지를 멈춥니다
  stop --uninstall            멈추고 이 패키지의 launchd plist를 모두 지웁니다
  restart [gateway|bridge]    다시 시작합니다
  status                      launchd 상태, health, 권한 동의 상태를 보여 줍니다
  doctor [--json] [--fix]     전체 상태를 점검합니다(--fix: 이상 있는 launchd 에이전트만 다시 띄움)
  pair                        폰 등록 QR(유효 10분, 한 번 사용)을 터미널에 그립니다. 게이트웨이가 실행 중이어야 합니다
  pair --apk                  앱(APK) 내려받기 QR(유효 10분)을 터미널에 그립니다
  rotate-main [--restart] [--wait <초>] [--foreground]
                              main 대화를 새 엔진 세션으로 교체합니다. main 차례가 끝나길 기다린 뒤 보냅니다(기본 900초).
                              기본은 분리 실행이고 결과는 <홈>/logs/rotate-main.log에 남깁니다
                              (--restart: 먼저 게이트웨이를 멈추고 다시 켭니다. --foreground: 이 터미널에서 실행)
  consent                     풀 액세스 권한 안내를 보이고 동의를 기록합니다(거부하면 멈춤)
  update [버전] [--force]      새 버전으로 업데이트합니다(비우면 latest). DB 백업 뒤 설치·재시작하고, 실패하면 자동으로 되돌립니다
                              (--force: 진행 중인 턴이 있어도 합니다. 게이트웨이가 실행 중이어야 합니다)
  migrate [--from <옛 홈>] [--checkout <저장소>] [--accept-license] [--dry-run]
                              Docker 설치(~/${LEGACY_HOME})를 복사해 옮깁니다. 옛 폴더는 바꾸지 않습니다
  migrate-run [--from <옛 홈>] [--checkout <저장소>] [--access ... --domain ...] [--dry-run]
                              유휴 대기 → 옛 실행 정지 → 백업 → migrate → setup → 확인, 실패하면 옛 실행으로 되돌립니다

setup 옵션:
  --non-interactive           묻지 않습니다
  --accept-license            엔진 라이선스에 동의합니다
  --agent-dir <경로>          공유 ~/.omo/agent 대신 쓸 전용 에이전트 폴더
  --notion-token-file <경로>  Notion 토큰 파일(없으면 일정 기능 꺼짐)
  --access <tailscale|lan|domain>, --domain <https://주소>
                              외부 접속 선택
  --engine-only               엔진 설치 단계만 실행합니다

옵션:
  --version, -v   설치된 zigmini 버전을 출력합니다
  --help, -h      이 도움말을 출력합니다
`;

export interface CliResult {
	readonly code: number;
	readonly out: string;
	readonly err: string;
}

export function packageVersion(root = join(import.meta.dir, "../..")): string {
	const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown };
	if (typeof pkg.version !== "string") throw new Error("package_version_missing");
	return pkg.version;
}

export function runCli(argv: readonly string[], version: string): CliResult {
	const [first] = argv;
	if (first === "--version" || first === "-v") return { code: 0, out: `${version}\n`, err: "" };
	if (first === undefined || first === "--help" || first === "-h") return { code: 0, out: HELP, err: "" };
	return { code: 2, out: "", err: `알 수 없는 명령: ${first}\n\n${HELP}` };
}

export async function runCommand(argv: readonly string[], deps: LaunchdDeps, ctx: LaunchdContext): Promise<number | null> {
	const [command, ...rest] = argv;
	const usage = (): number => {
		deps.err(`잘못된 인자: ${argv.join(" ")}\n\n${HELP}`);
		return 2;
	};
	if (command === "start") return rest.length === 0 ? await startCommand(deps, ctx) : usage();
	if (command === "status") return rest.length === 0 ? await statusCommand(deps, ctx) : usage();
	if (command === "stop") {
		if (rest.length === 0) return await stopCommand(deps, ctx, false);
		return rest.length === 1 && rest[0] === "--uninstall" ? await stopCommand(deps, ctx, true) : usage();
	}
	if (command === "restart") return rest.length <= 1 ? await restartCommand(deps, ctx, rest[0]) : usage();
	if (command === "pair") {
		const apk = rest.length === 1 && rest[0] === "--apk";
		if (rest.length !== 0 && !apk) return usage();
		return await pairCommand({ fetch: (url, init) => fetch(url, init), webPort: ctx.paths.ports.web, now: Date.now, out: deps.out, err: deps.err }, apk);
	}
	return null;
}

if (import.meta.main) {
	const argv = process.argv.slice(2);
	if (argv[0] === "setup") process.exit(await setupCommand(argv.slice(1), () => systemSetupDeps(packageVersion()), HELP));
	if (argv[0] === "migrate" || argv[0] === "migrate-run") {
		const home = process.env.HOME || "";
		const options = argv[0] === "migrate" ? parseMigrateArgs(argv.slice(1), home) : parseMigrateRunArgs(argv.slice(1), home);
		if (typeof options === "string") {
			process.stderr.write(`${options}\n\n${HELP}`);
			process.exit(EXIT_USAGE);
		}
		process.exit(argv[0] === "migrate" ? await runMigrate(options, systemMigrateDeps()) : await runMigrateRun(options, systemMigrateRunDeps()));
	}
	const deps = systemDeps();
	const ctx = systemContext();
	const kind = installKind();
	const notice = () => loadNotice();
	const hint = setupHint(argv[0], ctx.paths.home, kind);
	if (hint !== null) deps.err(`${hint}\n\n`);
	if (argv[0] === "consent") {
		if (argv.length !== 1) {
			deps.err(`잘못된 인자: ${argv.join(" ")}\n\n${HELP}`);
			process.exit(2);
		}
		const consent = { home: ctx.paths.home, kind, notice, zigminiVersion: packageVersion(), now: () => new Date() };
		process.exit(await consentCommand(consent, { prompt: stdinPrompt(), out: deps.out, err: deps.err }, () => stopCommand(deps, ctx, false)));
	}
	if (argv[0] === "doctor") {
		const refusal = argv.includes("--fix") ? cliGate("restart", ctx.paths.home, kind, notice) : null;
		if (refusal !== null) {
			deps.err(`${refusal}\n`);
			process.exit(EXIT_DECLINED);
		}
		process.exit(await doctorCommand(argv.slice(1), systemDoctorDeps(deps, ctx, kind), ctx));
	}
	if (argv[0] === UPDATER_COMMAND) process.exit(await helperCommand(deps, ctx));
	if (argv[0] === HANDOFF_COMMAND) process.exit(await handoffCommand(deps, ctx, argv.slice(1)));
	if (argv[0] === ROTATE_COMMAND || argv[0] === ROTATE_RUN_COMMAND) {
		const refusal = argv.includes("--restart") ? cliGate("restart", ctx.paths.home, kind, notice) : null;
		if (refusal !== null) {
			deps.err(`${refusal}\n`);
			process.exit(EXIT_DECLINED);
		}
		const args = argv[0] === ROTATE_RUN_COMMAND ? [...argv.slice(1), "--foreground"] : argv.slice(1);
		process.exit(await rotateCommand(args, deps, ctx));
	}
	if (argv[0] === "update") {
		process.exit(await updateCommand(argv.slice(1), { webPort: ctx.paths.ports.web, fetch: (url, init) => fetch(url, init), prompt: stdinPrompt(),
			out: deps.out, err: deps.err, sleep: (ms) => Bun.sleep(ms), now: Date.now }));
	}
	const refusal = cliGate(argv[0], ctx.paths.home, kind, notice);
	if (refusal !== null) {
		deps.err(`${refusal}\n`);
		process.exit(0);
	}
	if (argv.length === 1 && argv[0] === "status") deps.out(`${consentSummary(ctx.paths.home, kind, notice)}\n`);
	const code = await runCommand(argv, deps, ctx);
	if (code !== null) process.exit(code);
	const result = runCli(argv, packageVersion());
	process.stdout.write(result.out);
	process.stderr.write(result.err);
	process.exit(result.code);
}
