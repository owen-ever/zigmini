import { strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The four watcher cases run in AgentConversationGuardTest on the JVM, against real mutated ChatState bytecode.
export async function runAgentAndroidGuards(seed: number): Promise<string> {
	const root = join(import.meta.dir, "../..");
	const evidence = mkdtempSync(join(tmpdir(), "zgw-agent-android-"));
	try {
		const child = Bun.spawn(
			["bash", "./android/build.sh", "mutation", String(seed), "dev.zigmini.app.AgentConversationMutationTest"],
			{ cwd: root, env: { ...process.env, ZGW_MUTATION_EVIDENCE_DIR: evidence },
				stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(240_000) },
		);
		const [stdout, stderr, code] = await Promise.all([
			new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
		]);
		const file = readdirSync(evidence).find((name) => name.startsWith("android-agent-conversation-"));
		const log = file ? readFileSync(join(evidence, file), "utf8") : "";
		const output = `${stdout}\n${stderr}`.replaceAll(root, "<worktree>").replaceAll(evidence, "<mutation-temp>");
		strictEqual(code, 0, `${output}\n${log}`);
		strictEqual(log.length > 0, true, "JVM mutation evidence must be present");
		return log;
	} finally {
		rmSync(evidence, { recursive: true, force: true });
	}
}
