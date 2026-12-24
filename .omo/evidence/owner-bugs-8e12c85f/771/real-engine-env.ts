// Diagnostic only (bug 771). One real engine of the pinned artifact, a synthetic session, no model answer needed. The same command runs once
// as a bash command and once as a command watch (monitor); it writes the session values it was started with. The two must be equal, and a
// second session must get its own. Only the names and the result of the comparison are printed, never a value.
//   bun .omo/evidence/owner-bugs-8e12c85f/771/real-engine-env.ts        PASS and exit 0 on an engine with the patch monitor-session-env
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { startTerminalWorld } from "../../../../test/fixtures/agent-terminal-engine.ts";
import { filesUnder, whenFile } from "../../../../test/fixtures/child-transcript.ts";
import { removeOwnedTemp } from "../../../../test/fixtures/owned-temp.ts";

const world = await startTerminalWorld("fixture771", "conv771", { env: { ZGW_PORT: "18771" } });
const values = async (session: string, tool: "bash" | "monitor", name: string): Promise<Map<string, string>> => {
	const file = join(world.dirs.work, `${name}.env`);
	// Written under another name first, so the file is whole when it appears.
	const command = `env | grep -E '^(PI|SENPI|OMO)_' | sort > '${file}.part'; mv '${file}.part' '${file}'`;
	const answer = await world.exec(session, tool, tool === "bash" ? { command } : { description: `771 ${name}`, command });
	if (answer.isError) throw new Error(`${tool}:${answer.code ?? answer.outcome}:${answer.text.slice(0, 160)}`);
	await whenFile(file, () => readFileSync(file, "utf8").length > 0, `${name} values`, 30_000);
	return new Map(readFileSync(file, "utf8").trimEnd().split("\n").map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
};
try {
	await world.startHost();
	const first = await world.open({ managed: false }), second = await world.open({ managed: false });
	const file = (await world.identity(first)).sessionFile, other = (await world.identity(second)).sessionFile;
	const bash = await values(first, "bash", "bash"), monitor = await values(first, "monitor", "monitor"), foreign = await values(second, "monitor", "second");
	const missing = [...bash.keys()].filter((name) => !monitor.has(name)), different = [...bash.keys()].filter((name) => monitor.has(name) && monitor.get(name) !== bash.get(name));
	const checks = {
		bashNamesItsSession: bash.get("PI_SESSION_FILE") === file, monitorNamesTheSameSession: monitor.get("PI_SESSION_FILE") === file,
		nothingMissing: missing.length === 0, nothingDifferent: different.length === 0, anotherSessionGetsItsOwn: foreign.get("PI_SESSION_FILE") === other && other !== file,
	};
	const failed = Object.entries(checks).filter(([, holds]) => !holds).map(([check]) => check);
	console.log(`ENGINE771 names bash=${[...bash.keys()].join(",")}`);
	console.log(`ENGINE771 monitor missing=${missing.join(",") || "none"} different=${different.join(",") || "none"} only=${[...monitor.keys()].filter((name) => !bash.has(name)).join(",") || "none"}`);
	console.log(`ENGINE771 ${failed.length === 0 ? "PASS" : `FAIL ${failed.join(",")}`}`);
	if (failed.length > 0) process.exitCode = 1;
} finally {
	const receipt = await world.dispose();
	// Which files a count by the name "usage" finds in such a folder besides the packages of the engine.
	const named = filesUnder(world.temp, (path) => path.includes("usage")).map((path) => path.slice(world.temp.length + 1));
	console.log(`ENGINE771 USAGE_NAMED all=${named.length} outside node_modules=${named.filter((path) => !path.includes("node_modules/")).map((path) => path.replaceAll(/[0-9a-f]{12,}/g, "*")).join(" ") || "none"}`);
	// A session file is a record: such a folder is kept, and whoever runs this moves the records out first.
	const records = filesUnder(world.temp, (path) => path.endsWith(".jsonl") && !path.includes("/node_modules/")).length;
	if (records === 0) removeOwnedTemp(world.temp);
	console.log(`ENGINE771 ${records === 0 ? "CLEAN" : `KEPT ${records} records in`} ${basename(world.temp)} processes left ${receipt.processesLeft}`);
}
