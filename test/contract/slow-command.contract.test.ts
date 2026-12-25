import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHarness } from "./harness.ts";

// After a command of more than 15 seconds the engine tells Claude Opus 5.6 to split slow commands and run the parts at the same time (senpi#9393).
// Operator decision, 2026-12-24: the model first decides whether the command belongs in a heavy slot. The gateway's bridge names the slot folder,
// and the engine reads the user's switch in it for every reminder. A sub-task runs in another process, which gets the folder's name too.
const MODEL = "claude-opus-5-6";
const SPLIT = "Split";
const FIRST = "First decide whether a slow command belongs in a heavy slot.";
/** Longer than the engine's 15 seconds. A model reaches the shell from an eval cell only. Not `sleep`, which the engine puts in the background at once. */
const SLOW = { language: "js", summary: "slow command fixture", on_timeout: "error", timeout: 60,
	code: `await tool.bash(${JSON.stringify({ command: "perl -e 'select undef, undef, undef, 16'" })});` };

test("a slow command of Opus 5.6 brings the heavy slot decision into the next request of main and of a sub-task, and not while the slots are off", async () => {
	const h = await startHarness({
		modelFixture: new URL("../fixtures/sub-task-rules-model.ts", import.meta.url).pathname, moreModels: [MODEL],
		omoConfig: { categories: { quick: { model: `fake/${MODEL}` } }, memory: { enabled: false } },
	});
	try {
		const slots = join(h.home, "heavy-slots");
		mkdirSync(slots, { recursive: true });
		const turn = (on: boolean) => writeFileSync(join(slots, ".switch"), on ? "on\n" : "off\n");
		const call = (id: string, name: string, args: unknown) => `SUBRULES_PARENT ${id} ${Buffer.from(JSON.stringify({ name, args })).toString("base64")}`;
		const main = async (name: string, message: string) => {
			const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", {
				sessionPath: join(h.sessionDir, `slow-${name}.jsonl`), cwd: h.workDir, permissionPreset: "full-access", retain_on_disconnect: true, auto_title: false,
				kind: "interactive", context: { zgw_role: "main", zgw_conv: "main" },
			});
			await h.omo.command("set_model", { sessionId, provider: "fake", modelId: MODEL });
			await h.omo.command("prompt", { sessionId, message });
		};
		/** What the very next request holds behind the slow command's result (engine patch senpi/slow-command-reminder). */
		const after = async (id: string) => {
			const response = await fetch(`${h.fakeModelUrl}/__control/after/${id}`, { signal: AbortSignal.timeout(90_000) });
			return (await response.json() as string[])[0]!;
		};

		turn(true);
		await main("on", call("slow-main", "eval", SLOW));
		await main("parent", call("begin", "task", { category: "quick", run_in_background: true, description: "Fixture sub-task",
			prompt: `SUBRULES_CHILD slow-task ${call("slow-child", "eval", SLOW)}` }));
		for (const id of ["slow-main", "slow-child"]) expect(await after(id), id).toContain(FIRST);

		turn(false);
		await main("off", call("slow-off", "eval", SLOW));
		const off = await after("slow-off");
		expect(off).toContain(SPLIT);
		expect(off).not.toContain("heavy slot");
	} finally { await h.stop(); }
}, 240_000);
