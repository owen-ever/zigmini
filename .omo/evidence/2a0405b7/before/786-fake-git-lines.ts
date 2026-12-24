// Usage: bun lines.ts <checkout> <rounds>. The guard's steps (watchInput with a limit of 100 ms, 3 checks); counts how many calls of the fake git wrote their line.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os"; import { join } from "node:path";
const hs = await import(join(process.argv[2]!, "host/heavy-slot.ts")), rounds = Number(process.argv[3]), path = process.env.PATH;
for (const warm of [false, true]) { const seen = new Map<number, number>();
	for (let i = 0; i < rounds; i++) { const dir = mkdtempSync(join(tmpdir(), "zgw-lines-")), bin = join(dir, "bin"), pids = join(dir, "pids"); mkdirSync(bin);
		writeFileSync(join(bin, "git"), "#!/bin/sh\n[ \"$1\" = first-start ] && exit 0\necho $$ >> \"" + pids + "\"\nexec sleep 30\n"); chmodSync(join(bin, "git"), 0o755);
		if (warm) await Bun.spawn([join(bin, "git"), "first-start"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exited;
		process.env.PATH = bin + ":" + path; const watch = hs.watchInput(dir, join(dir, "marker"), { intervalMs: 600_000, gitLimitMs: 100 }); await watch.ready; for (let k = 0; k < 3; k++) await watch.check(); watch.stop(); process.env.PATH = path;
		const n = existsSync(pids) ? readFileSync(pids, "utf8").trim().split("\n").length : 0; seen.set(n, (seen.get(n) ?? 0) + 1); rmSync(dir, { recursive: true, force: true }); }
	console.log((warm ? "first start over before (the fix)" : "as it is") + ": lines written, times seen: " + [...seen].sort((a, b) => a[0] - b[0]).map(([n, c]) => n + " lines x" + c).join(", ") + " (the guard needs 4)"); }
process.exit(0);
