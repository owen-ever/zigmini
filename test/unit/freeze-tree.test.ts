import { expect, test } from "bun:test";
import * as freeze from "../fixtures/freeze-tree.ts";
import { GUARDS } from "./freeze-tree.guards.ts";

for (const guard of GUARDS) test(guard.name, () => guard.run(freeze));

test("a real shell that keeps starting short-lived processes is frozen without ESRCH, and only its own tree", async () => {
	// Given a shell that runs /usr/bin/true in a loop, so its table read always can list a child that is about to exit.
	const shell = Bun.spawn(["/bin/sh", "-c", "while :; do /usr/bin/true; done"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	let stopped: number[] = [];
	try {
		for (let round = 0; round < 20; round++) {
			// When its tree is frozen.
			stopped = freeze.freezeTree(shell.pid);
			// Then the shell comes first and every other stopped pid is still its child while the tree is frozen.
			const parents = new Map(freeze.psTable().map((row) => [row.pid, row.ppid]));
			expect(stopped[0]).toBe(shell.pid);
			for (const pid of stopped.slice(1)) expect(parents.get(pid)).toBe(shell.pid);
			for (const pid of stopped) process.kill(pid, "SIGCONT");
			stopped = [];
		}
	} finally {
		shell.kill("SIGKILL");
		for (const pid of stopped.slice(1)) process.kill(pid, "SIGKILL");
		await shell.exited;
	}
});
