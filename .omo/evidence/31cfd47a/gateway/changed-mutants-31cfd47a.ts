// Work 31cfd47a: every mutant of the functions this work changed, not a sample. Run: zigmini heavy mutation -- bun <this file>
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant } from "../../../../test/fixtures/mutation.ts";
import { PORT_NOT_CLOSED } from "../../../../test/unit/phone-ports.guards.ts";

const unit = join(import.meta.dir, "../../../../test/unit");
const suites: readonly { readonly spec: GuardSpec; readonly regions: readonly MutationRegion[] }[] = [
	{ spec: { module: join(unit, "phone-ports.guards.ts") }, regions: ["export function choseHomeWifi(", "export function phonePorts(", "function close(", "sync(mayOpen", "stop(): void {"].map((anchor) => ({ file: "src/phone-ports.ts", anchor })) },
	{ spec: { module: join(unit, "cli-setup.guards.ts") }, regions: [{ file: "src/cli/setup.ts", anchor: "ping: async (url) => {" }] },
	{ spec: { module: join(unit, "cli-access.guards.ts") }, regions: [{ file: "src/cli/access.ts", anchor: "export class DomainCheck {" }] },
	{ spec: { module: join(unit, "app-download.guards.ts"), copy: ["src", "web/vendor/qrcode.js"] }, regions: [{ file: "src/app-download.ts", anchor: "export async function createDownloadLink(" }] },
];

const survivors: string[] = [];
let run = 0;
for (const { spec, regions } of suites) {
	const mutants = enumerateMutants(regions, [RELATIONAL_FLIP, NUMBER_SHIFT, PORT_NOT_CLOSED]);
	await runControl(mutants[0]!, spec);
	for (const mutant of mutants) {
		const { killedBy } = await runMutant(mutant, spec);
		run++;
		if (killedBy === null) survivors.push(mutant.id);
		console.log(`${killedBy === null ? "SURVIVED" : "killed"} ${mutant.file}:${mutant.line} ${mutant.operator}: ${mutant.after.trim()}${killedBy === null ? "" : ` | ${killedBy}`}`);
	}
}
console.log(`ALL_CHANGED_MUTANTS run=${run} survivors=${survivors.length}`);
process.exit(survivors.length === 0 ? 0 : 1);
