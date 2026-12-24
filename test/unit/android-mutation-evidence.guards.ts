import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Bug 610 guards for the evidence copy of `android/build.sh mutation`: the seed of each Android mutation log goes into the
 * evidence file name, so every log must carry exactly one `seed=<number>` line. Each guard copies the given build.sh into a
 * temporary android/ directory and puts a fake `docker` first on PATH. Its `run` copies the prepared logs into
 * android/app/build/mutation (as Gradle does) and exits with FAKE_RUN_STATUS, so no image is touched and no Gradle runs.
 */
export interface EvidenceGuard {
	readonly name: string;
	readonly run: (script: string) => Promise<void>;
}

const FAKE_DOCKER = `#!/bin/sh
case "$1" in
	image) echo fake-image-id ;;
	run) mkdir -p "$FAKE_LOG_DST" && cp "$FAKE_LOG_SRC"/*.txt "$FAKE_LOG_DST"/ && exit "\${FAKE_RUN_STATUS:-0}" ;;
esac
exit 0
`;

/** The host-path log of work eea553cc (bug 610): the seed line is repeated as the last line. */
const REPEATED_SEED_LOG = "seed=13276770816210 candidates=7 chosen=7 equivalents=0\nhostPath@IFEQ#0:negate killed:AssertionError\nseed=13276770816210 survivors=0\n";
const ONE_SEED_LOG = "seed=13276770816210 candidates=7 chosen=7 equivalents=0\nhostPath@IFEQ#0:negate killed:AssertionError\nsurvivors=0\n";

interface Outcome {
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly evidence: ReadonlyMap<string, string>;
}

function expectEqual(actual: unknown, expected: unknown, what: string) {
	if (actual !== expected) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

export async function runMutationCopy(script: string, logs: Record<string, string>, runStatus = 0): Promise<Outcome> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutation-evidence-"));
	try {
		for (const sub of ["android", "bin", "logs", "evidence"]) mkdirSync(join(dir, sub));
		copyFileSync(script, join(dir, "android/build.sh"));
		writeFileSync(join(dir, "bin/docker"), FAKE_DOCKER);
		chmodSync(join(dir, "bin/docker"), 0o755);
		for (const [name, text] of Object.entries(logs)) writeFileSync(join(dir, "logs", `${name}.txt`), text);
		const proc = Bun.spawn(["bash", join(dir, "android/build.sh"), "mutation"], {
			env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, ZGW_HEAVY_SLOTS: "off",
				ZGW_ANDROID_LOCK: join(dir, "gradle.lock"), ZGW_MUTATION_EVIDENCE_DIR: join(dir, "evidence"),
				FAKE_LOG_SRC: join(dir, "logs"), FAKE_LOG_DST: join(dir, "android/app/build/mutation"), FAKE_RUN_STATUS: String(runStatus) },
			stdin: "ignore", stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(20_000),
		});
		const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		const evidence = new Map(readdirSync(join(dir, "evidence")).map((name) => [name, readFileSync(join(dir, "evidence", name), "utf8")]));
		return { code, stdout, stderr, evidence };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

function evidenceNames(out: Outcome): string[] {
	return [...out.evidence.keys()].sort();
}

export const GUARDS: readonly EvidenceGuard[] = [
	{
		name: "a log with one seed line is copied as android-<name>-<time>-seed<seed>.txt",
		run: async (script) => {
			const out = await runMutationCopy(script, { "host-path": ONE_SEED_LOG });
			expectEqual(out.code, 0, `exit code (stderr ${JSON.stringify(out.stderr)})`);
			const names = evidenceNames(out);
			expectEqual(names.length, 1, `evidence files ${JSON.stringify(names)}`);
			expectEqual(/^android-host-path-\d{8}-\d{6}-seed13276770816210\.txt$/.test(names[0]!), true, `evidence name ${JSON.stringify(names[0])}`);
			expectEqual(out.evidence.get(names[0]!), ONE_SEED_LOG, "evidence content");
			expectEqual(out.stdout.includes(`변이 테스트 기록: `) && out.stdout.includes(names[0]!), true, `copy line in ${JSON.stringify(out.stdout)}`);
		},
	},
	{
		name: "a log that repeats the seed line (the bug 610 host-path log) is refused, not copied under a name with a line break",
		run: async (script) => {
			const out = await runMutationCopy(script, { "host-path": REPEATED_SEED_LOG });
			expectEqual(out.code, 1, "exit code");
			expectEqual(JSON.stringify(evidenceNames(out)), "[]", "evidence files");
			expectEqual(out.stderr.includes("host-path.txt") && out.stderr.includes("seed="), true, `refusal in ${JSON.stringify(out.stderr)}`);
		},
	},
	{
		name: "a log without a seed line is refused, not copied as ...-seed.txt",
		run: async (script) => {
			const out = await runMutationCopy(script, { "host-path": "candidates=7\nsurvivors=0\n" });
			expectEqual(out.code, 1, "exit code");
			expectEqual(JSON.stringify(evidenceNames(out)), "[]", "evidence files");
			expectEqual(out.stderr.includes("host-path.txt"), true, `refusal in ${JSON.stringify(out.stderr)}`);
		},
	},
	{
		name: "a refused log leaves the valid log beside it copied and keeps a failed Gradle exit code",
		run: async (script) => {
			const out = await runMutationCopy(script, { accounts: "seed=42 chosen=1\nsurvivors=0\n", "host-path": REPEATED_SEED_LOG }, 3);
			expectEqual(out.code, 3, `exit code (stderr ${JSON.stringify(out.stderr)})`);
			const names = evidenceNames(out);
			expectEqual(names.length, 1, `evidence files ${JSON.stringify(names)}`);
			expectEqual(/^android-accounts-\d{8}-\d{6}-seed42\.txt$/.test(names[0]!), true, `evidence name ${JSON.stringify(names[0])}`);
		},
	},
];

/** The evidence copy in the mutation branch of android/build.sh that the mutation run targets (`to` is searched after `from`). */
export const MUTATION_REGION = { file: "android/build.sh", from: "\t\t# 버그 610:", to: "\tdone" };
