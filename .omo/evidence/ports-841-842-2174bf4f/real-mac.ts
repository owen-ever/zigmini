import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// Work 2174bf4f: a real update on this Mac, from the published 3.3.0-beta to a local package, with real launchd jobs.
// `bun real-mac.ts <plain|edited|before-fix> <candidate.tgz> <result.json>`
//   plain       nothing is edited: the update must be the same as before the fix.
//   edited      both ports are edited in config.env and the update starts without a restart (bug 841); then the bridge port is edited
//               again and the commands run (bug 842).
//   before-fix  the same edit with a package of the code before the fix; it ends when the update starts to roll back.
// It runs the update part of the pre-publish check (scripts/fresh-install-check.ts) from a copy: own home, own launchd names, ports
// 18640 to 18660, a fake model. That check refuses to start when one of its ports, names or folders is in use, and it cleans up.
const REPO = resolve(import.meta.dir, "../../..");
const [mode, candidate, out] = process.argv.slice(2);
if (!["plain", "edited", "before-fix"].includes(mode ?? "") || candidate === undefined || out === undefined) throw new Error("usage: <plain|edited|before-fix> <candidate.tgz> <result.json>");

const STEPS = String.raw`
const PORTS_MODE = ${JSON.stringify(mode)};
const plistOf = (state: RunState, name: string) => join(state.l.launchAgents, state.l.labelPrefix + "." + name + ".plist");
const portsOf = (state: RunState, name: string) => ["ZGW_PORT", "ZGW_OMO_PORT"].map((key) => new RegExp("<key>" + key + "</key>\\s*<string>(\\d+)<").exec(readFileSync(plistOf(state, name), "utf8"))?.[1]).join("/");
const slotsOf = (state: RunState): string => {
	const file = join(state.l.zigminiHome, "run", "runtime-slots.json");
	return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { slots: { slot: string; state: string; port: number }[] }).slots.map((slot) => [slot.slot, slot.state, slot.port].join(":")).join(" ") : "none";
};
const pidOf = (state: RunState, name: string) => /^\s*pid = (\d+)$/m.exec(execSync(["launchctl", "print", "gui/" + uid() + "/" + state.l.labelPrefix + "." + name]).stdout)?.[1] ?? "-";
const answers = async (port: number) => await http("http://127.0.0.1:" + port + "/api/health").then((res) => "omo=" + String((res.body as { omo?: unknown } | null)?.omo), () => "no answer");
const edit = (state: RunState, values: Record<string, string>) => {
	const file = join(state.l.zigminiHome, "config.env");
	writeFileSync(file, mergeConfigEnv(readFileSync(file, "utf8"), values), { mode: 0o600 });
};
const need = (ok: boolean, what: string) => { if (!ok) fail(what); };

async function plainStep(state: RunState): Promise<string> {
	await useUpdateSource(state, state.gate!.candidate.file);
	const before = readFileSync(plistOf(state, "gateway"), "utf8");
	const result = await gateUpdateStep(state);
	const same = readFileSync(plistOf(state, "gateway"), "utf8") === before;
	need(same, "the registration of the gateway changed although nothing was edited");
	need(slotsOf(state).includes("b:active:" + (state.l.ports.bridge + 1)), "slots " + slotsOf(state));
	return "gateway plist unchanged; slots " + slotsOf(state) + "; " + result;
}

async function editedStep(state: RunState): Promise<string> {
	const { candidate } = state.gate!;
	const old = state.l.ports.web;
	await useUpdateSource(state, candidate.file);
	const seen = ["before: gateway " + portsOf(state, "gateway") + ", bridge " + portsOf(state, "bridge") + ", slots " + slotsOf(state)];
	edit(state, { ZGW_PORT: "18650", ZGW_OMO_PORT: "18652" });
	const asked = await http("http://127.0.0.1:" + old + "/api/update", { method: "POST", headers: { "content-type": "application/json", origin: "http://127.0.0.1:" + old }, body: JSON.stringify({ version: candidate.version }) });
	need(asked.status === 202, "POST /api/update " + asked.status + " " + JSON.stringify(asked.body));
	const { id } = asked.body as { id: string };
	const started = Date.now();
	const stateFile = join(state.l.zigminiHome, "update", "state.json");
	let now: { id: string; phase: string; result: { ok: boolean; rolledBack: boolean; message: string } | null };
	do {
		await Bun.sleep(500);
		now = JSON.parse(readFileSync(stateFile, "utf8")) as typeof now;
	} while (now.id === id && now.result === null && now.phase !== "rollback" && Date.now() - started < 10 * MINUTE);
	seen.push("after " + Math.round((Date.now() - started) / 1000) + " s: phase " + now.phase + ", result " + JSON.stringify(now.result));
	seen.push("port " + old + ": " + await answers(old) + "; port 18650: " + await answers(18650));
	seen.push("gateway " + portsOf(state, "gateway") + ", slots " + slotsOf(state));
	if (PORTS_MODE === "before-fix") {
		const log = readFileSync(join(state.l.zigminiHome, "update", "update-" + id + ".log"), "utf8").split("\n").filter((line) => /실패|FAILED|단계/.test(line));
		need(now.phase === "rollback", "expected a rollback; " + seen.join(" | "));
		return [...seen, ...log].join(" | ");
	}
	need(now.result?.ok === true, seen.join(" | "));
	Object.assign(state.l.ports, { web: 18650, bridge: 18652 });
	seen.push(await readyVersionStep(state, candidate.version));
	need(portsOf(state, "gateway") === "18650/18652" && slotsOf(state).includes("b:active:18653"), seen.join(" | "));
	for (const end = Date.now() + 5 * MINUTE; pidOf(state, "updater") !== "-" && Date.now() < end;) await Bun.sleep(500);
	seen.push("the update helper ended; slots " + slotsOf(state));
	return seen.join(" | ");
}

async function bridgePortStep(state: RunState): Promise<string> {
	const run = async (command: string) => {
		const before = [pidOf(state, "bridge-b"), pidOf(state, "gateway")];
		const output = await zsh(state, zig(state, command), { timeoutMs: 5 * MINUTE });
		expectCode(output, 0, "zigmini " + command);
		const health = await waitHealth(state, (body) => body.omo === "ready", MINUTE);
		need(health?.omo === "ready", command + ": omo=" + String(health?.omo));
		const after = [pidOf(state, "bridge-b"), pidOf(state, "gateway")];
		return { text: output.stdout, line: command + ": slots " + slotsOf(state) + ", gateway " + portsOf(state, "gateway") + ", bridge pid " + (before[0] === after[0] ? "same" : "new") + ", gateway pid " + (before[1] === after[1] ? "same" : "new") };
	};
	const seen: string[] = [];
	edit(state, { ZGW_OMO_PORT: "18655" });
	const alone = await run("restart gateway");
	seen.push(alone.line, alone.text.trim().split("\n").find((line) => line.includes("18655")) ?? "no word about 18655");
	need(slotsOf(state) === "b:active:18653" && alone.line.includes("bridge pid same") && alone.text.includes("18655"), seen.join(" | "));
	const both = await run("restart");
	seen.push(both.line);
	need(slotsOf(state) === "b:active:18656" && portsOf(state, "gateway") === "18650/18655", seen.join(" | "));
	need(busyPorts([18653]).length === 0 && busyPorts([18656]).length === 1, "ports 18653 and 18656: " + busyPorts([18653, 18656]).join());
	const plists = () => ["bridge-b", "gateway"].map((name) => readFileSync(plistOf(state, name), "utf8")).join();
	const before = plists();
	const again = await run("restart");
	seen.push(again.line, "plists " + (plists() === before ? "unchanged" : "changed"));
	need(plists() === before && slotsOf(state) === "b:active:18656", seen.join(" | "));
	return seen.join(" | ");
}
`;

let code = readFileSync(join(REPO, "scripts/fresh-install-check.ts"), "utf8");
const change = (from: string | RegExp, to: string) => {
	const next = code.replace(from, () => to);
	if (next === code) throw new Error(`not found in fresh-install-check.ts: ${from}`);
	code = next;
};
code = code.replaceAll('"../src/', `"${REPO}/src/`).replaceAll('"../test/', `"${REPO}/test/`).replaceAll('"./', `"${REPO}/scripts/`);
change('const REPO = join(import.meta.dir, "..");', `const REPO = ${JSON.stringify(REPO)};`);
change('export const QA_ROOT = join(homedir(), ".zigmini", "qa");', `export const QA_ROOT = ${JSON.stringify(join(homedir(), "Developer", "zq"))};`);
change('["fresh", "page", "update"] as const', '["update"] as const');
change('if (gate.scenario === "page") await step(state, "page-fake-auth"', 'if ((gate.scenario as string) === "page") await step(state, "page-fake-auth"');
change('await step(state, "update-to-candidate", ["baseline-ready"], () => gateUpdateStep(state));',
	mode === "plain" ? 'await step(state, "update-without-an-edit", ["baseline-ready"], () => plainStep(state));'
		: `await step(state, "update-with-edited-ports", ["baseline-ready"], () => editedStep(state));${mode === "edited" ? ' await step(state, "bridge-port", ["update-with-edited-ports"], () => bridgePortStep(state));' : ""}`);
change("async function runGateScenario(", `${STEPS}\nasync function runGateScenario(`);

// Inside node_modules: Git ignores it, and the packages the check imports are found from there.
const folder = join(REPO, "node_modules", ".ports-841-842");
mkdirSync(folder, { recursive: true });
try {
	const file = join(folder, `gate-${mode}-${process.pid}.ts`);
	writeFileSync(file, code);
	const { runReleaseGate } = await import(file) as { runReleaseGate: (options: { mode: "release-gate"; candidate: string; out: string }) => Promise<{ ok: boolean; problems: readonly string[] }> };
	const { ok, problems } = await runReleaseGate({ mode: "release-gate", candidate: resolve(candidate), out: resolve(out) });
	console.log(`REAL_MAC ${mode} ok=${ok} ${problems.join("; ")}`);
	process.exitCode = ok ? 0 : 1;
} finally {
	rmSync(folder, { recursive: true, force: true });
}
