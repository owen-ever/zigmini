import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { BugFixSchedule } from "../../src/bug-fix-schedule.ts";
import { USAGE_ENDPOINTS } from "../../src/usage.ts";

// Improvement 443 contract entry: the real gateway (src/main.ts) whose bug-fix schedule reads its clock, and whose Claude
// usage API call reads its answer, from the control file the test writes (BUG_FIX_TEST_CONTROL). A `tick <n>` line on
// stdin runs one schedule tick at once and prints its result with that n; nothing waits for a timer.

interface Control {
	readonly now: string;
	readonly usage: { readonly status: number; readonly body: unknown };
}

const file = process.env.BUG_FIX_TEST_CONTROL;
if (!file) throw new Error("BUG_FIX_TEST_CONTROL is required");
const control = (): Control => JSON.parse(readFileSync(file, "utf8")) as Control;

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	if (url !== USAGE_ENDPOINTS.claude) return realFetch(input, init);
	const { usage } = control();
	console.log(`BUG_FIX_USAGE_ASKED ${usage.status}`);
	return Response.json(usage.body, { status: usage.status });
}) as typeof fetch;

let schedule: BugFixSchedule | null = null;
const tick = BugFixSchedule.prototype.tick;
function run(target: BugFixSchedule, trigger: string | null) {
	const now = Date.parse(control().now);
	return tick.call(target, now).then((result) => {
		console.log(`BUG_FIX_TICK ${JSON.stringify({ trigger, now: new Date(now).toISOString(), result })}`);
		return result;
	});
}
BugFixSchedule.prototype.tick = function (this: BugFixSchedule) {
	schedule = this;
	return run(this, null);
};

createInterface({ input: process.stdin }).on("line", (line) => {
	const trigger = /^tick (\S+)$/.exec(line.trim())?.[1];
	if (trigger === undefined) return;
	if (schedule === null) console.log(`BUG_FIX_TICK ${JSON.stringify({ trigger, error: "schedule_not_started" })}`);
	else void run(schedule, trigger);
});

await import("../../src/main.ts");
