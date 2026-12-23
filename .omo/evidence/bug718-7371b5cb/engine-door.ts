
import { mkdtempSync, writeFileSync } from "node:fs"; import { join } from "node:path"; import { tmpdir } from "node:os";
const eng = process.argv[2]!;
const { dispatchSessionBinding } = await import(join(eng, "dist/modes/rpc/session-held.js"));
const { holdSessionFile } = await import(join(eng, "dist/core/session-holders.js"));
const dir = mkdtempSync(join(tmpdir(), "held718-")); const file = join(dir, "zgw-main.jsonl");
writeFileSync(file, JSON.stringify({ type: "session", id: "s-1", version: 3, cwd: dir }) + "\n");
const hold = holdSessionFile(file, "s-1", { cwd: dir, expectExisting: true }); // what an open session does
const tally: Record<string, number> = {}; const ms: number[] = [];
for (let i = 0; i < 100; i++) {
	const got: number[] = []; const binding = { handle: async (c: any) => { got.push(c.n); } }; const t = performance.now();
	await Promise.all([1, 2, 3].map((n) => dispatchSessionBinding({ type: "prompt", n }, { sessionPath: file, durableSessionId: "s-1" }, binding, () => {}, async () => [])));
	ms.push(performance.now() - t); tally[got.join("")] = (tally[got.join("")] ?? 0) + 1;
}
hold.release(); ms.sort((a, b) => a - b);
console.log(JSON.stringify({ tally, medianMs: +ms[50]!.toFixed(1), maxMs: +ms[99]!.toFixed(1) })); process.exit(0);
