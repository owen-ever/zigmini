#!/usr/bin/env bun
// Every mutant of the functions this lane changed, not a sample. usage: bun mutate-changed.ts (from the repository, in a mutation slot)
import { join } from "node:path";

const root = join(import.meta.dir, "../../../..");
process.env.ZIGMINI_LAUNCHD_PREFIX = "test.zigmini.mutation";
const { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant } = await import(join(root, "test/fixtures/mutation.ts"));
const regions = (file: string, ...anchors: string[]) => anchors.map((anchor) => ({ file, anchor }));
const SUITES = {
	"cli-launchd": regions("src/cli/launchd.ts", "export function readConfigEnv(", "export function parseConfigEnv(", "export function systemContext(",
		"async function applyAgent(", "export async function startCommand(", "export async function restartCommand(", "function syncBridgePlist("),
	"windows-services": regions("src/supervisor/commands.ts", "export function sameService(", "export async function loginStep(", "export async function restartServices("),
	"access-restart": regions("src/cli/access.ts", "export function appPortToOpen("),
	"cli-setup": [{ file: "src/cli/setup.ts", anchor: "const port = options.engineOnly ? null : badPort(paths);", lines: 5 }],
	"windows-doctor": regions("src/cli/doctor-windows.ts", "async function firewallItems("),
	"supervisor": regions("src/supervisor/services.ts", "function activeBridge("),
};
/** Mutants no input can tell from the code, with the reason. */
const EQUIVALENT: readonly (readonly [text: string, operators: readonly string[], reason: string])[] = [
	["a < b ? -1 : 1", ["relational-flip", "number-shift"], "sort reads only the sign of the answer, and the keys of an object are never equal"],
	["process.getuid?.() ?? 501", ["number-shift"], "getuid is missing on Windows only, where no launchctl target is built"],
];
let survivors = 0;
for (const [suite, wanted] of Object.entries(SUITES)) {
	const spec = { module: join(root, `test/unit/${suite}.guards.ts`), timeoutMs: 20_000 };
	const mutants = enumerateMutants(wanted, [RELATIONAL_FLIP, NUMBER_SHIFT]);
	await runControl(mutants[0], spec);
	let killed = 0;
	for (const mutant of mutants) {
		const { killedBy } = await runMutant(mutant, spec);
		const equal = EQUIVALENT.find(([text, operators]) => mutant.before.includes(text) && operators.includes(mutant.operator));
		if (killedBy === null && equal !== undefined) console.log(`EQUIVALENT ${mutant.file}:${mutant.line} ${mutant.operator}: ${equal[2]}`);
		else if (killedBy === null) {
			survivors++;
			console.log(`SURVIVED ${suite} ${mutant.file}:${mutant.line} ${mutant.operator}\n  - ${mutant.before.trim()}\n  + ${mutant.after.trim()}`);
		} else killed++;
	}
	console.log(`${suite}: killed ${killed}/${mutants.length}`);
}
console.log(`survivors: ${survivors}`);
process.exit(survivors === 0 ? 0 : 1);
