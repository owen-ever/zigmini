// Usage: bun hang.ts <checkout> <rounds>. Runs one guard of test/unit/heavy-slot-order.guards.ts again and again.
import { join } from "node:path";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
const root = process.argv[2]!, rounds = Number(process.argv[3]), others = Number(process.argv[4] ?? 0);
/** Starts one script that did not exist before and gives the time until its first line. */
async function newScript(repeat = 1): Promise<number[]> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-new-script-")), file = join(dir, "s"), times: number[] = [];
	writeFileSync(file, "#!/bin/sh\n# " + crypto.randomUUID() + "\necho started\n"); chmodSync(file, 0o755);
	for (let i = 0; i < repeat; i++) { const from = performance.now(); const p = Bun.spawn([file], { stdin: "ignore", stdout: "pipe", stderr: "ignore" }); await p.stdout.getReader().read(); times.push(Math.round(performance.now() - from)); p.kill(9); await p.exited; }
	rmSync(dir, { recursive: true, force: true }); return times;
}
let busy = true; const load2 = Array.from({ length: others }, async () => { while (busy) await newScript(); });
const t = []; for (let i = 0; i < 20; i++) t.push(await newScript(2)); const show = (k: number) => { const s = t.map((x) => x[k]!).sort((a, b) => a - b); return "min " + s[0] + " median " + s[10] + " max " + s.at(-1) + " ms"; };
console.log("others starting new scripts at the same time: " + others + "; first start of a new script " + show(0) + "; second start " + show(1));
for (const [label, file] of [["as it is", "heavy-slot-order.guards.ts"], ["first start over before the guard counts", "x-first-start.guards.ts"]] as const) {
	const g = await import(join(root, "test/unit", file)); const load = async () => ({ hs: await import(join(root, "host/heavy-slot.ts")) });
	const guard = Object.values(g).flatMap((v) => Array.isArray(v) ? v : []).find((x: any) => typeof x?.name === "string" && x.name.startsWith("514 F2: a git that never answers"));
	if (!guard) throw new Error("guard not found in " + file);
	const modules = await load(); let failed = 0; const why = new Map<string, number>();
	for (let i = 0; i < rounds; i++) try { await (guard as any).run(modules); } catch (e) { failed++; const m = String((e as Error).message).split("\n")[0]!.replace(/'\/.*?'/, "<file>").slice(0, 90); why.set(m, (why.get(m) ?? 0) + 1); }
	console.log(label + ": failed " + failed + " of " + rounds + " " + JSON.stringify([...why]));
}
busy = false; await Promise.all(load2); process.exit(0);
