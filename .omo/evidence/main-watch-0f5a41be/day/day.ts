// Work 0f5a41be: how often main is woken on a day like 2026-12-28 (summary of main's own monitors, section 1), in short time. The same file runs
// in both trees; the server comes from the tree it is in, the scripted model and the reader of the turns from MAIN_WATCH_FIXTURES.
// Run: MAIN_WATCH_FIXTURES=<tree with test/fixtures/main-watch-*.ts>/test/fixtures bun .omo/evidence/main-watch-0f5a41be/day/day.ts
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../../..");
const SHARED = process.env.MAIN_WATCH_FIXTURES ?? join(ROOT, "test/fixtures");
const { cleanupInbox, connectInboxSocket, startInboxServer } = await import(join(ROOT, "test/fixtures/inbox-server.ts"));
const { cause, causeOf, cell, mainTurns, modelControl, workUpdates } = await import(join(SHARED, "main-watch-rig.ts"));

/** One minute of the day. The day runs from minute 0 (the first monitor) to minute 270. */
const MINUTE = 800;
const DAY_MINUTES = 270;
const wait = (minutes: number) => ({ wait: minutes * MINUTE });
const seconds = (minutes: number) => Math.round((minutes * MINUTE) / 1000);

const begun = Date.now();
const server = await startInboxServer({ modelFixture: join(SHARED, "main-watch-model.ts"), env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
const model = modelControl(server);
const socket = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`);

const start = (name: string) => ({ tool: "zgw_work_start", args: { title: name, goal: name, cwd: server.harness.workDir, instructions: name } });
const report = (seq: number, kind: string, summary: string) => ({ tool: "zgw_work_report", args: { kind, ...(kind === "completed" ? { scope: "work" } : {}), command_seq: seq, summary, details: {} } });
/** Main stops the monitor `old` and sets `name`, as it did each time the works changed. */
const watch = (name: string, old: string | null, command: string) => cell([
	"globalThis.watches ??= {};",
	old ? `if (watches.${old}) { try { await tool.kill_bash({ bash_id: watches.${old} }); print("STOPPED ${old}"); } catch (e) { print("NOT STOPPED ${old} " + (e?.message ?? e)); } }` : "",
	`try { const r = await tool.monitor(${JSON.stringify({ description: `watch ${name}`, command, persistent: true })}); watches.${name} = /mon_\\w+/.exec(r.text)?.[0]; print("STARTED ${name} " + watches.${name}); }`,
	`catch (e) { print("REFUSED ${name} " + (e?.message ?? e)); }`,
].join("\n"));
/** A line for every quiet period of a session file that lasts `minutes`; with `once` the monitor ends at the first. */
const quiet = (works: readonly string[], minutes: number, once: boolean) => `told=; while sleep 1; do for f in ${works.map((work) => `"{{path:${work}}}"`).join(" ")}; do ` +
	`m=$(stat -f %m "$f" 2>/dev/null) || continue; case "$told" in *"$f:$m "*) continue;; esac; ` +
	`if [ $(( $(date +%s) - m )) -ge ${seconds(minutes)} ]; then echo "QUIET"; told="$told$f:$m "; ${once ? "exit 0; " : ""}fi; done; done`;

await model.rules({
	"main|DAY1": [{ tool: "create_goal", args: { objective: "Finish what the owner asked for" } }, start("W1"), start("W2"), { ...watch("A", null, quiet(["W1", "W2"], 35, false)), label: "A" }, { text: "Both are on their way" }],
	"work|\"W1\"": [wait(10), report(1, "progress", "W1 plan ready"), wait(40), report(1, "progress", "W1 half done"), wait(44), { refuse: "The plan of this work is used up." }],
	"work|\"W2\"": [wait(20), report(1, "progress", "W2 step one"), wait(50), report(1, "progress", "W2 step two"), wait(80), report(1, "completed", "W2 result ready"), { text: "W2 over" }],
	"main|DAY2": [{ ...watch("L1", null, `sleep ${seconds(10)}; echo SIGNED_IN`), label: "L1" }, { text: "I watch the sign-in" }],
	"main|DAY3": [{ ...watch("L2", null, "sleep 1; echo SIGNED_IN_NOW"), label: "L2" }, { text: "I look in a minute" }],
	"main|plan of this work is used up": [{ tool: "zgw_work_send", args: { work_id: "{{id:W1}}", instructions: "W1-AGAIN" } }, { ...watch("B", "A", quiet(["W1"], 100, true)), label: "B" }, { text: "W1 goes on" }],
	"work|W1-AGAIN": [wait(110), report(2, "completed", "W1 result ready"), { text: "W1 over" }],
	"main|W2 result ready": [start("W3"), { ...watch("C", "B", quiet(["W3"], 100, true)), label: "C" }, { text: "Handed to W3" }],
	"work|\"W3\"": [wait(15), report(1, "progress", "W3 scope changed"), wait(70), report(1, "progress", "W3 deadline moved"), wait(400)],
	"main|W3 scope changed": [{ ...watch("D", "C", quiet(["W3"], 100, true)), label: "D" }, { text: "Noted" }],
	"main|W1 result ready": [start("W4"), { ...watch("E", "D", quiet(["W3", "W4"], 60, true)), label: "E" }, { text: "Handed to W4" }],
	"work|\"W4\"": [wait(400)],
	"main|W3 deadline moved": [{ offered: "zgw_work_check",
		then: [["W3", 12], ["W4", 22]].map(([work, minutes]) => ({ tool: "zgw_work_check", label: `F_${work}`, args: { work_id: `{{id:${work}}}`, at: `{{at:${seconds(Number(minutes))}}}`, reason: "The report was due now" } })),
		otherwise: [{ ...watch("F", "E", `sleep ${seconds(12)}; echo DUE_W3; sleep ${seconds(10)}; echo DUE_W4`), label: "F" }] }, { text: "I look at the times" }],
}, 500);

const from = server.rpcWire.length;
const zero = Date.now();
const at = async (minute: number) => { await Bun.sleep(Math.max(0, zero + minute * MINUTE - Date.now())); };
const owner = (text: string) => socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
try {
	owner("DAY1");
	await at(14);
	owner("DAY2");
	await at(23);
	owner("DAY3");
	await at(DAY_MINUTES);
	const turns = mainTurns(server, from);
	const state = await model.state();
	const updates = await workUpdates(server, Object.values(state.works as Record<string, { id: string }>).map((work) => work.id));
	const count: Record<string, number> = { goal: 0, monitor_line: 0, monitor_end_by_main: 0, monitor_end_by_itself: 0, work_report: 0, watcher_alert: 0, booked_check: 0, owner: 0, other: 0 };
	for (const turn of turns) count[cause(turn, updates)]! += 1;
	console.log(JSON.stringify({ day: process.env.MAIN_WATCH_TREE ?? "?", total: turns.length, ...count, run_s: Math.round((Date.now() - begun) / 1000) }));
	for (const turn of turns) {
		console.log(`TURN minute=${((turn.at - zero) / MINUTE).toFixed(1)} by=${turn.inputs.map((input: { type: string; text: string }) => `${causeOf(input, updates)}${input.type === "zgw.work_update" || input.type === "goal-continuation" ? "" : `(${input.type === "user" || input.type.startsWith("senpi-monitor") ? input.text.replace(/\s+/g, " ").slice(0, 160) : input.type})`}`).join(" + ")}`);
	}
	for (const [label, result] of Object.entries(state.results as Record<string, string>)) console.log(`CALL ${label}: ${result.replace(/\s+/g, " ").slice(0, 200)}`);
} finally {
	await cleanupInbox(server, [socket], async () => { await model.releaseAll(); });
}
