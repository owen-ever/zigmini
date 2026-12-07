import { expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { freePort, startHarness, within, type Harness } from "./harness.ts";

// Bug 569, end to end on the native engine: an isolated bridge, a work session and a scripted model
// (test/fixtures/git-master-attribution-model.ts). The session reads the git-master skill with the read tool, and starts a
// category child with load_skills ["git-master"]. Stock OMO adds a "Commit Attribution (MANDATORY)" block with a
// sisyphus-dev-ai Co-authored-by trailer to both, and puts a GIT_MASTER=1 prefix block in front, by default and whatever
// the gateway asks; the gateway's security check then finds the trailer's e-mail in the commit. With the gateway patch
// (revision 14 also drops the prefix block, operator decision) both get the SKILL.md text byte for byte, also when omo.json
// asks for the trailer, the footer and a prefix.

const MODEL = new URL("../fixtures/git-master-attribution-model.ts", import.meta.url).pathname;
const VERDICT = /attribution=\w+ trailer=\w+ footer=\w+ prefix=\w+ gitmaster=\w+ original=\w+/;
const ORIGINAL_ONLY = "attribution=false trailer=false footer=false prefix=false gitmaster=false original=true";
type Task = { readonly task_id: string; readonly status: string; readonly execution_mode?: string; readonly final_response?: string };

function tasks(event: OmoEvent): Task[] {
	const text = JSON.stringify(event);
	if (!text.includes("omo.task.updated")) return [];
	const found: Task[] = [];
	JSON.parse(text, (_key, value) => {
		if (value && typeof value === "object" && typeof value.task_id === "string" && typeof value.status === "string") found.push(value);
		return value;
	});
	return found;
}

async function run(mode: "process" | "in-process", gitMaster?: Readonly<Record<string, unknown>>) {
	let h: Harness | undefined;
	let client: OmoClient | undefined;
	try {
		h = await startHarness({ modelFixture: MODEL, inheritedEnv: { ...process.env, ZGW_PORT: String(freePort()) },
			omoConfig: { categories: { quick: { model: "fake/fake-1" } }, task: { default_execution_mode: mode },
				...(gitMaster === undefined ? {} : { git_master: gitMaster }) } });
		const events: OmoEvent[] = [];
		const waiters: { readonly pick: (event: OmoEvent) => string | undefined; readonly resolve: (value: string) => void }[] = [];
		const ready = Promise.withResolvers<void>();
		client = new OmoClient(h.url, h.token, {
			onEvent: (event) => {
				events.push(event);
				for (const waiter of [...waiters]) {
					const hit = waiter.pick(event);
					if (hit !== undefined) { waiters.splice(waiters.indexOf(waiter), 1); waiter.resolve(hit); }
				}
			},
			onStatus: (status) => { if (status === "ready") ready.resolve(); },
		});
		client.start();
		await within(ready.promise, "connection ready", 30_000);
		const next = (label: string, pick: (event: OmoEvent) => string | undefined) =>
			within(new Promise<string>((resolve) => waiters.push({ pick, resolve })), label, 120_000);
		const said = (marker: string) => (event: OmoEvent) => {
			const text = JSON.stringify(event);
			return text.includes(marker) ? VERDICT.exec(text.slice(text.indexOf(marker)))?.[0] : undefined;
		};
		const session = (await client.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, "gm569-work.jsonl"), cwd: h.workDir, kind: "worker", permissionPreset: "full-access",
			retain_on_disconnect: true, auto_title: false,
			context: { zgw_role: "work", zgw_work: "569a569a-0000-4000-8000-000000000569", zgw_conv: "main" },
		})).sessionId;

		const skill = join(dirname(dirname(omoUnderTest())), "omo-ai", "plugin", "skills", "git-master", "SKILL.md");
		const readDone = next("read verdict", said("GM569_READ_DONE"));
		await client.command("prompt", { sessionId: session, message: `GM569_PARENT_READ ${skill}` });
		const read = await readDone;

		const childDone = next("child verdict", (event) => {
			const done = tasks(event).find((task) => ["completed", "failed", "cancelled"].includes(task.status) && task.final_response?.includes("GM569_CHILD_DONE"));
			return done ? JSON.stringify({ status: done.status, mode: done.execution_mode, verdict: VERDICT.exec(done.final_response!)?.[0] }) : undefined;
		});
		await client.command("prompt", { sessionId: session, message: "GM569_PARENT_TASK" });
		const child = JSON.parse(await childDone) as { status: string; mode?: string; verdict?: string };
		const modes = events.flatMap(tasks).map((task) => task.execution_mode).filter((value) => value !== undefined);
		const evidence = { mode, gitMaster: gitMaster ?? null, read, child: { ...child, mode: child.mode ?? modes[0] } };
		console.log(`GM569_EVIDENCE ${JSON.stringify(evidence)}`);
		return evidence;
	} finally {
		client?.stop();
		await h?.stop();
	}
}

test("569 default omo.json: a work's git-master read and its process child's load_skills get the original skill without attribution", async () => {
	const seen = await run("process");
	expect(seen.read).toBe(ORIGINAL_ONLY);
	expect(seen.child).toMatchObject({ status: "completed", mode: "process", verdict: ORIGINAL_ONLY });
}, 300_000);

test("569 omo.json asks for the trailer, the footer and a prefix: the gateway engine still gives the original skill, also to an in-process child", async () => {
	const seen = await run("in-process", { include_co_authored_by: true, commit_footer: true, git_env_prefix: "GM569=1" });
	expect(seen.read).toBe(ORIGINAL_ONLY);
	expect(seen.child).toMatchObject({ status: "completed", mode: "in-process", verdict: ORIGINAL_ONLY });
}, 300_000);
