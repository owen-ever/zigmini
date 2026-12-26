import { readFileSync, writeFileSync } from "node:fs";

/**
 * A heavy command with a tree of processes, for test/unit/windows-heavy.test.ts: `root <file>` starts a detached child and a child
 * that ends at once and leaves a detached grandchild, writes the pids of both and its own to <file>, prints "ready" and runs
 * on; `leave <file>` ends then. Every process holds the standard output, so it closes when the last one has ended.
 */
const [mode, file = ""] = process.argv.slice(2);
const start = (next: string, detached: boolean) => Bun.spawn([process.execPath, import.meta.path, next, file], { stdin: "ignore", stdout: "inherit", stderr: "ignore", detached, windowsHide: true });

if (mode === "leaf") setInterval(() => {}, 1_000);
else if (mode === "middle") {
	const leaf = start("leaf", true);
	leaf.unref();
	writeFileSync(file, String(leaf.pid));
} else {
	const child = start("leaf", true);
	child.unref();
	await start("middle", false).exited;
	writeFileSync(file, JSON.stringify([process.pid, child.pid, Number(readFileSync(file, "utf8"))]));
	console.log("ready");
	if (mode === "root") setInterval(() => {}, 1_000);
}
