import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ConsentModule from "../../src/consent/consent.ts";
import type * as HintModule from "../../src/cli/setup-hint.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the "run zigmini setup first" hint (src/cli/setup-hint.ts). Bun 1.4 blocks the postinstall
// of `bun add -g`, and the package forbids install-time scripts, so the CLI itself shows the next step. The guards take
// the modules as parameters so the mutation run can execute them against a mutated copy of src/.

export interface Modules { readonly hint: typeof HintModule; readonly consent: typeof ConsentModule }

const RECORD: ConsentModule.ConsentRecord = { noticeVersion: 1, noticeSha256: "a".repeat(64), acceptedAt: "2026-10-19T00:00:00.000Z", zigminiVersion: "9.9.9-test" };
const MESSAGE = "아직 설치를 마치지 않았습니다. 먼저 `zigmini setup`을 실행하세요.";

function withHome(body: (home: string) => void): void {
	const root = mkdtempSync(join(tmpdir(), "zgw-setup-hint-"));
	try {
		body(join(root, "home"));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function finishSetup(consent: typeof ConsentModule, home: string): void {
	consent.writeConsent(home, RECORD);
	writeFileSync(join(home, "config.env"), "ZGW_OMO_PERMISSION_PRESET=full-access\n");
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the hint text names the next step", run: ({ hint }) => {
		strictEqual(hint.SETUP_HINT, MESSAGE);
	} },
	{ name: "setup is done only with both config.env and a consent record in the home", run: ({ hint, consent }) => withHome((home) => {
		strictEqual(hint.setupDone(home), false);
		mkdirSync(home, { recursive: true });
		strictEqual(hint.setupDone(home), false);
		writeFileSync(join(home, "config.env"), "X=1\n");
		strictEqual(hint.setupDone(home), false);
		rmSync(join(home, "config.env"));
		consent.writeConsent(home, RECORD);
		strictEqual(hint.setupDone(home), false);
		writeFileSync(join(home, "config.env"), "X=1\n");
		strictEqual(hint.setupDone(home), true);
		consent.removeConsent(home);
		strictEqual(hint.setupDone(home), false);
	}) },
	{ name: "an npm install before setup hints for no command and every user command", run: ({ hint }) => withHome((home) => {
		for (const command of [undefined, "start", "stop", "restart", "status", "doctor", "pair", "update", "unknown"]) {
			strictEqual(hint.setupHint(command, home, "npm"), MESSAGE, String(command));
		}
	}) },
	{ name: "setup, consent, migrate, version, help and the internal helpers never hint", run: ({ hint }) => withHome((home) => {
		deepStrictEqual([...hint.UNHINTED_COMMANDS].sort(),
			["--help", "--version", "-h", "-v", "_update-handoff", "_update-helper", "consent", "migrate", "migrate-run", "setup"]);
		for (const command of hint.UNHINTED_COMMANDS) strictEqual(hint.setupHint(command, home, "npm"), null, command);
	}) },
	{ name: "after setup and for a checkout there is no hint", run: ({ hint, consent }) => withHome((home) => {
		for (const command of [undefined, "start", "status"]) strictEqual(hint.setupHint(command, home, "checkout"), null, String(command));
		finishSetup(consent, home);
		for (const command of [undefined, "start", "status", "doctor"]) strictEqual(hint.setupHint(command, home, "npm"), null, String(command));
		ok(hint.setupDone(home));
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/setup-hint.ts", anchor: "export const SETUP_HINT", lines: 1 },
	{ file: "src/cli/setup-hint.ts", anchor: "export const UNHINTED_COMMANDS", lines: 3 },
	{ file: "src/cli/setup-hint.ts", anchor: "export function setupDone(" },
	{ file: "src/cli/setup-hint.ts", anchor: "export function setupHint(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	hint: await import(join(src, "cli/setup-hint.ts")),
	consent: await import(join(src, "consent/consent.ts")),
});
