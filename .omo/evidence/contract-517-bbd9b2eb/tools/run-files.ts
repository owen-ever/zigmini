// Work bbd9b2eb (improvement 517): runs chosen contract files the way scripts/test-split.ts does (same engine, temp folder and environment).
// Usage: bun run-files.ts <worktree> <outDir> <name> <slow|fast> <file>...
import { chownSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [root, out, name, mode, ...files] = process.argv.slice(2) as [string, string, string, string, ...string[]];
mkdirSync(out, { recursive: true });
const split = await import(join(root, "scripts/test-split.ts"));
const { removeOwnedTemp } = await import(join(root, "test/fixtures/owned-temp.ts"));
if (split.needsContractEngine(process.env)) {
	const { buildContractEngine } = await import(join(root, "test/fixtures/contract-engine.ts"));
	process.env.ZGW_OMO_BIN = await buildContractEngine();
}
const log = (line: string) => console.log(line);
const temp = split.runTemp(() => {
	const dir = mkdtempSync("/tmp/zgw-test-");
	chownSync(dir, process.getuid!(), process.getgid!());
	return dir;
}, (dir: string) => removeOwnedTemp(dir), log);
let child: ReturnType<typeof Bun.spawn> | null = null;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => {
	child?.kill(signal);
	void (child?.exited ?? Promise.resolve()).then(() => { temp.end(); process.exit(143); });
});
// 8700-trace: mode "trace" gives the test engine a listener of ours as its default gateway port, where an engine without
// ZGW_WORK_URL would otherwise call port 8700. Only the method, the path and whether the host was the default are kept.
const seen: Record<string, number> = {};
const trace = mode === "trace" ? Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
	const key = `${req.method} ${new URL(req.url).pathname}`; seen[key] = (seen[key] ?? 0) + 1;
	return Response.json({ error: "unauthorized" }, { status: 401 });
} }) : null;
if (trace) process.env.ZGW_PORT = String(trace.port);
const started = Date.now();
const runner = (tmp: string) => async (list: readonly string[]) => {
	child = Bun.spawn([process.execPath, "test", ...list.map((f) => `./${f}`)], { cwd: root, stdio: ["inherit", "inherit", "inherit"],
		env: { ...split.runEnv(process.env, tmp), ZGW_HARNESS_TIMING: join(out, `${name}.jsonl`), ...(mode === "slow" ? { ZGW_EXPERIMENT_SLOW: "1" } : {}) } });
	return await child.exited;
};
const code = await split.runInTemp({ shared: files, alone: [], parked: [] }, temp, runner, log);
writeFileSync(join(out, `${name}.exit.json`), JSON.stringify({ name, mode, files, exit: code, startedAt: new Date(started).toISOString(), ms: Date.now() - started }));
trace?.stop(true);
if (trace) writeFileSync(join(out, `${name}.trace.json`), JSON.stringify(seen, null, 1));
process.exit(code);
