// Notes 990 and 991 (work a07edfeb): which measured heavy commands a memory limit would have stopped.
// Usage: bun calc.ts <a copy of .durations.jsonl>. It reads that one file and prints JSON.
interface Line { kind: string; mem: number; exit: number; ms: number; at: string; cmd: string; out?: true }

const GIB = 1024 ** 3;
const text = await Bun.file(process.argv[2]!).text();
const lines: (Line & { line: number })[] = text.trim().split("\n").map((row, index) => ({ ...JSON.parse(row), line: index + 1 }));
// `out`: the command worked in a virtual machine, so `mem` holds only the client on the host.
const measured = lines.filter((line) => !line.out);
const outside = lines.filter((line) => line.out);
const count = (rows: readonly Line[], kind: string) => rows.filter((row) => row.kind === kind).length;
const passed = (rows: readonly Line[]) => rows.filter((row) => row.exit === 0).length;
const gib = (bytes: number) => Number((bytes / GIB).toFixed(2));

const limits = [8, 16, 24].flatMap((ramGiB) => [50, 60, 75, 90].map((percent) => {
	const limitGiB = ramGiB * percent / 100;
	const stopped = measured.filter((line) => line.mem > limitGiB * GIB);
	return {
		ramGiB, percent, limitGiB, stopped: stopped.length, test: count(stopped, "test"), mutation: count(stopped, "mutation"), build: count(stopped, "build"),
		exit0: passed(stopped), exitOther: stopped.length - passed(stopped), commands: new Set(stopped.map((line) => line.cmd)).size,
	};
}));

console.log(JSON.stringify({
	input: { sha256: new Bun.CryptoHasher("sha256").update(text).digest("hex"), lines: lines.length, first: lines[0]!.at, last: lines.at(-1)!.at },
	measured: { runs: measured.length, exit0: passed(measured), commands: new Set(measured.map((line) => line.cmd)).size },
	outside: {
		runs: outside.length, exit0: passed(outside), android: count(outside, "android"), mutation: count(outside, "mutation"), test: count(outside, "test"),
		mostOnHostGiB: gib(Math.max(...outside.map((line) => line.mem))),
	},
	limits,
	over4GiB: measured.filter((line) => line.mem > 4 * GIB).sort((a, b) => b.mem - a.mem)
		.map(({ line, kind, mem, exit, ms, at, cmd }) => ({ line, kind, gib: gib(mem), exit, seconds: Math.round(ms / 1_000), at, cmd })),
}, null, 1));

export {};
