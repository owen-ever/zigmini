/**
 * Agent isolation todo 6: the abort path of an agent tool engine fixture (test/fixtures/agent-tool-engine.ts).
 *
 * The fixture starts this process before it makes anything and keeps its stdin open. It names each temp root it owns
 * ("root <absolute path>") and writes "released" once its own teardown has run. When stdin closes without "released" (the
 * fixture's process died: killed by the kernel at an access to the operator's home, or by a crash), this process stops every
 * process a contract root owns (test/fixtures/owned-processes.py --stop) and moves each root to the Trash, then prints one
 * receipt line. It only ever touches roots of the fixture's own kinds directly under the temp folder.
 */
import { randomUUID } from "node:crypto";
import { existsSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";

/** A root this reaper may stop and move: a contract root or an attachment world root directly under `tmp`. */
export function reapable(root: string, tmp: string): boolean {
	const name = root.startsWith(`${tmp}/`) ? root.slice(tmp.length + 1) : "";
	return !name.includes("/") && (name.startsWith("zgw-contract-") || name.startsWith("attachment-api-"));
}

/** Reads the fixture's lines until stdin closes (nothing is done before that); returns the roots to reap, or null after a release. */
export async function readOrders(input: ReadableStream<Uint8Array>, tmp: string): Promise<string[] | null> {
	const lines = (await new Response(input).text()).split("\n");
	if (lines.includes("released")) return null;
	return lines.filter((line) => line.startsWith("root ") && reapable(line.slice(5), tmp)).map((line) => line.slice(5));
}

if (import.meta.main) {
	const roots = await readOrders(Bun.stdin.stream(), realpathSync(tmpdir()));
	if (roots !== null) {
		let processes = 0, trashed = 0;
		for (const root of roots) {
			if (!existsSync(root)) continue;
			if (basename(root).startsWith("zgw-contract-")) {
				const stopped = Bun.spawnSync(["python3", "-I", join(import.meta.dir, "owned-processes.py"), root, "--stop"]);
				if (stopped.exitCode !== 0) throw new Error(`fixture_reaper_stop_failed:${stopped.stderr.toString().trim()}`);
				processes += (JSON.parse(stopped.stdout.toString()) as { stopped: number[] }).stopped.length;
			}
			renameSync(root, join(homedir(), ".Trash", `${basename(root)}-${randomUUID()}`));
			trashed++;
		}
		console.log("AGENT_TOOL_FIXTURE_REAPED", JSON.stringify({ roots: roots.length, processes, trashed }));
	}
}
