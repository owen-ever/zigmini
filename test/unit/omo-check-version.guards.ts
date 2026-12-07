import { strictEqual, throws } from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as CheckModule from "../../host/omo-check/check.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 565 (check-omo.sh read an npm warning line on stderr as the OMO version). They take
// the module as a parameter so the mutation run can execute them against a mutated copy of check.ts, and they run a
// fake npm from a temp dir (never the real npm or the user's npm config). node:assert is used so a killed mutant
// does not fail the test.

export type Modules = typeof CheckModule;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-check/check.ts", anchor: "function run(cmd: string[]" },
	{ file: "host/omo-check/check.ts", anchor: "export function resolveVersion(" },
];

/** The warning npm 11 prints on stderr when the user npm config has a key it does not know (bug 565). */
export const NPM_UNKNOWN_CONFIG_WARNING =
	'npm warn Unknown user config "allow-scripts". This will stop working in the next major version of npm. See `npm help npmrc` for supported config options.';

const FAKE_NPM = `#!/bin/sh
printf '%s\\n' "$@" > "$FAKE_NPM_ARGS"
[ -n "$FAKE_NPM_STDOUT" ] && printf '%s\\n' "$FAKE_NPM_STDOUT"
[ -n "$FAKE_NPM_STDERR" ] && printf '%s\\n' "$FAKE_NPM_STDERR" >&2
exit "\${FAKE_NPM_CODE:-0}"
`;

function withFakeNpm(npm: { stdout?: string; stderr?: string; code?: number }, check: (env: Record<string, string>, args: () => string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-fake-npm-"));
	try {
		writeFileSync(join(dir, "npm"), FAKE_NPM);
		chmodSync(join(dir, "npm"), 0o755);
		const argsFile = join(dir, "args.txt");
		check({
			PATH: `${dir}:/usr/bin:/bin`,
			FAKE_NPM_ARGS: argsFile,
			FAKE_NPM_STDOUT: npm.stdout ?? "",
			FAKE_NPM_STDERR: npm.stderr ?? "",
			FAKE_NPM_CODE: String(npm.code ?? 0),
		}, () => readFileSync(argsFile, "utf8"));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-warning-on-stderr-is-not-read-as-the-version", run: (m) => {
		withFakeNpm({ stdout: "5.1.79", stderr: NPM_UNKNOWN_CONFIG_WARNING }, (env, args) => {
			strictEqual(m.resolveVersion("5.1.79", env), "5.1.79");
			strictEqual(args(), "view\nomo-ai@5.1.79\nversion\n");
		});
	} },
	{ name: "a-warning-without-a-version-fails-instead-of-becoming-the-version", run: (m) => {
		withFakeNpm({ stderr: NPM_UNKNOWN_CONFIG_WARNING }, (env) => {
			throws(() => m.resolveVersion("latest", env), (error: Error) => error.message.includes("omo-ai@latest"));
		});
	} },
	{ name: "an-npm-error-fails-and-keeps-the-npm-message", run: (m) => {
		withFakeNpm({ stderr: "npm error code E404", code: 1 }, (env) => {
			throws(() => m.resolveVersion("9.9.9", env), (error: Error) => error.message.includes("omo-ai@9.9.9") && error.message.includes("E404"));
		});
	} },
	{ name: "a-nonzero-npm-exit-fails-even-with-a-version-on-stdout", run: (m) => {
		withFakeNpm({ stdout: "5.1.79", code: 1 }, (env) => {
			throws(() => m.resolveVersion("5.1.79", env), (error: Error) => error.message.includes("omo-ai@5.1.79"));
		});
	} },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "host/omo-check/check.ts")) as Modules;
