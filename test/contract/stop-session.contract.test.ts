import { expect, test } from "bun:test";
import { join } from "node:path";
import { OmoClient } from "../../src/omo/client.ts";
import { freePort, startHarness, within } from "./harness.ts";

// The model's stop_session tool on the real engine (operator decision, 2026-12-24): it ends the sub-tasks, the workflow and the workpool of its own
// conversation, the workflow starts no next step, another conversation's sub-task goes on, and nothing comes back with the next engine. Upstream's
// tool leaves all of them running (engine patch omo/stop-session-work). A held request that ends is the sign that a sub-task was stopped.
const child = (id: string) => ({ category: "quick", prompt: `SUBRULES_CHILD ${id}` });

test("stop_session ends the sub-tasks, workflow and workpool of its own conversation, and none of them comes back", async () => {
	const h = await startHarness({
		modelFixture: new URL("../fixtures/sub-task-rules-model.ts", import.meta.url).pathname,
		omoConfig: { categories: { quick: { model: "fake/fake-1" } }, memory: { enabled: false } },
		// No gateway answers here (bug 756: without a port the engine's extension asks the installed gateway).
		inheritedEnv: { ...process.env, ZGW_PORT: String(freePort()) },
	});
	let next: OmoClient | undefined;
	try {
		const control = async (path: string) => {
			const response = await fetch(`${h.fakeModelUrl}/__control/${path}`, { signal: AbortSignal.timeout(120_000) });
			expect(response.status).toBe(200);
			return await response.json() as string[];
		};
		const open = async (omo: OmoClient, name: string, context: Record<string, string>) => (await omo.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, `stop-${name}.jsonl`), cwd: h.workDir, permissionPreset: "full-access", retain_on_disconnect: true, auto_title: false,
			kind: context.zgw_role === "main" ? "interactive" : "worker", context,
		})).sessionId;
		/** Makes the scripted model of a session call one tool; gives the text of its result. */
		const call = async (omo: OmoClient, sessionId: string, id: string, name: string, args: unknown) => {
			await omo.command("prompt", { sessionId, message: `SUBRULES_PARENT ${id} ${Buffer.from(JSON.stringify({ name, args })).toString("base64")}` });
			return (await control(`result/${id}`))[0]!;
		};
		/** Workflows and workpools start from an eval cell only. */
		const cell = (omo: OmoClient, sessionId: string, id: string, lines: readonly string[]) =>
			call(omo, sessionId, id, "eval", { language: "js", summary: "stop fixture", on_timeout: "error", timeout: 100, code: lines.join("\n") });
		const flow = (definition: object) => [`await tool.workflow(${JSON.stringify({ action: "start", definition })});`];
		const context = { zgw_role: "main", zgw_conv: "main" };
		const main = await open(h.omo, "main", context);
		const work = await open(h.omo, "work", { zgw_role: "work", zgw_work: "stop-work", zgw_conv: "main" });
		await call(h.omo, main, "task", "task", { ...child("hold-task"), run_in_background: true, description: "Fixture sub-task" });
		await cell(h.omo, main, "flow", flow({ key: "stop", name: "Stop fixture",
			nodes: [{ id: "one", ...child("hold-one") }, { id: "two", ...child("hold-two"), dependsOn: ["one"] }] }));
		await cell(h.omo, main, "pool", [
			`const pool = await tool.workpool({ op: "create", name: "stop", agent: ${JSON.stringify(child("hold-pool"))} });`,
			`await tool.workpool({ op: "push", pool_id: pool.details.pool_id, items: [{ key: "a", input: "one" }] });`,
		]);
		await call(h.omo, work, "other", "task", { ...child("hold-other"), run_in_background: true, description: "Fixture sub-task" });
		const own = ["hold-task", "hold-one", "hold-pool"];
		for (const id of [...own, "hold-other"]) await control(`child/${id}`);

		const report = await call(h.omo, main, "stop", "stop_session", {});
		for (const id of own) await control(`gone/${id}`);
		expect(report).not.toContain("Could not stop");
		for (const kind of ["workflow", "workpool", "task"]) expect(report).toContain(`${kind} "`);
		const ids = await control("ids");
		expect(ids).not.toContain("gone/hold-other");
		expect(ids).not.toContain("child/hold-two");

		await h.stopBridge();
		const { url } = await h.spawnBridge({}, "next engine");
		const ready = Promise.withResolvers<void>();
		next = new OmoClient(url, h.token, { onEvent: () => {}, onStatus: (status) => { if (status === "ready") ready.resolve(); } });
		next.start();
		await within(ready.promise, "the next engine", 60_000);
		// A new workflow starts only after the engine has taken up what it knows of the earlier ones.
		await cell(next, await open(next, "main", context), "after", flow({ key: "after", name: "After", nodes: [{ id: "one", ...child("after") }] }));
		await control("child/after");
		for (const id of own) expect(await control(`child/${id}`)).toHaveLength(1);
		expect(await control("ids")).not.toContain("child/hold-two");
	} finally {
		next?.stop();
		await h.stop();
	}
}, 300_000);
