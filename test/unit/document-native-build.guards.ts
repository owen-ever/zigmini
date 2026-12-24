import { deepStrictEqual, match, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Guard, importClosure, type MutationRegion } from "../fixtures/mutation.ts";

// Bug 729 guards: every test file that needs the Swift document reader uses one shared build. Each guard runs the real harness in
// its own processes, from a copy of the tree whose Swift files it may change, with a counting stand-in for xcrun first on PATH.

const HARNESS = "test/fixtures/attachments/documents/native-harness.ts";
const SHARED = "test/fixtures/attachments/documents/native-build.ts";
const READER_SOURCE = "host/document-reader/DocumentRead.swift";
export const COPY = [HARNESS, "host/document-reader/Protocol.swift", READER_SOURCE];
export const ROOT = join(import.meta.dir, "../..");
export const NATIVE_SUPPORTED = process.platform === "darwin" && process.arch === "arm64";
const DAY = 24 * 60 * 60 * 1000;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: SHARED, anchor: "async function withLock" },
	{ file: SHARED, anchor: "function damaged" },
	{ file: SHARED, anchor: "export async function copySharedBuild" },
	{ file: HARNESS, anchor: "async function sharedPrograms" },
	{ file: HARNESS, anchor: "export async function prepareNativeBuild" },
];

export const load = async (_src: string, root: string): Promise<string> => root;

interface Compiler {
	readonly version?: string;
	/** The reader compile writes its pid to `<gate>.started` and then waits for a line in `<gate>`; both are FIFOs. */
	readonly gate?: string;
	/** The generator compile leaves a partial file and fails. */
	readonly fails?: boolean;
	/** The reader compile also changes its source, as an edit during the compile does. */
	readonly edits?: boolean;
}

interface Rig {
	readonly dir: string;
	readonly tree: string;
	readonly cache: string;
	/** What was compiled so far, in order. */
	readonly compiles: () => string[];
	/** A folder with a stand-in for xcrun. */
	readonly compiler: (options?: Compiler) => string;
	readonly start: (bin: string, env?: Record<string, string>, code?: string) => Bun.Subprocess<"ignore", "pipe", "pipe">;
	/** One test process: build(), then the reader and the fixture it got, then cleanup(). */
	readonly build: (bin: string, env?: Record<string, string>) => Promise<string>;
}

async function withRig(root: string, run: (rig: Rig) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "document-native-build-"));
	try {
		const tree = join(dir, "tree"), log = join(dir, "compiles"), cache = join(dir, "cache");
		for (const path of [...COPY, ...importClosure(root, COPY)]) {
			mkdirSync(dirname(join(tree, path)), { recursive: true });
			cpSync(join(root, path), join(tree, path));
		}
		writeFileSync(log, "");
		const probe = `import { build, cleanup, fixture, nativeBuild } from ${JSON.stringify(join(tree, HARNESS))};
try {
	await build();
	console.log("PROBE " + await Bun.file((await nativeBuild()).executable).text() + new TextDecoder().decode(await fixture("text")));
} finally { await cleanup(); }`;
		let bins = 0;
		const rig: Rig = { dir, tree, cache,
			compiles: () => readFileSync(log, "utf8").split("\n").filter(Boolean),
			compiler: ({ version = "1", gate, fails = false, edits = false } = {}) => {
				const bin = join(dir, `bin-${bins++}`);
				mkdirSync(bin);
				writeFileSync(join(bin, "xcrun"), `#!/bin/sh
case "$*" in *--version*) echo "Swift test ${version}"; exit 0 ;; esac
while [ "$#" -gt 0 ]; do
	case "$1" in
		*Generate.swift) kind=generator; source=$1 ;;
		*DocumentRead.swift) kind=reader; source=$1 ;;
		-o) shift; output=$1 ;;
	esac
	shift
done
echo "$kind" >> '${log}'
sum=$(cksum < "$source")
if [ "$kind" = reader ]; then
	${gate === undefined ? ":" : `echo $$ > '${gate}.started'; read -r go < '${gate}'`}
	${edits ? `echo "// edited" >> "$source"` : ":"}
	printf 'reader %s ' "$sum" > "$output"
else
	${fails ? `printf partial > "$output"; exit 1` : ":"}
	printf '#!/bin/sh\\nprintf "fixture ${"%s"}" > "$1/text.pdf"\\n' "$sum" > "$output"
fi
chmod +x "$output"
`, { mode: 0o700 });
				return bin;
			},
			start: (bin, env = {}, code = probe) => Bun.spawn([process.execPath, "-e", code], { cwd: tree, stdin: "ignore", stdout: "pipe", stderr: "pipe",
				env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, TMPDIR: dir, ZGW_DOCUMENT_NATIVE_CACHE: cache, ...env } }),
			build: async (bin, env) => {
				const { exit, out, err } = await end(rig.start(bin, env));
				strictEqual(exit, 0, `${out}\n${err}`);
				return probed(out);
			},
		};
		await run(rig);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

async function end(child: Bun.Subprocess<"ignore", "pipe", "pipe">): Promise<{ exit: number; out: string; err: string }> {
	const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
	return { exit, out, err };
}

const probed = (out: string): string => /^PROBE (.*)$/m.exec(out)?.[1] ?? "";
const cksum = async (path: string): Promise<string> => (await Bun.$`cksum < ${path}`.text()).trim();
/** The generation folders in the cache; one is one finished or unfinished build. */
const generations = (rig: Rig): string[] => readdirSync(rig.cache).filter((name) => name.includes(".gen-"));
const only = (rig: Rig): string => {
	const [name, ...more] = generations(rig);
	deepStrictEqual(more, []);
	return join(rig.cache, name!);
};

/** Starts a process whose reader compile stands still, and returns once it does: the pid of that compile. */
async function standing(rig: Rig): Promise<{ child: Bun.Subprocess<"ignore", "pipe", "pipe">; compile: number; go: () => Promise<void> }> {
	const gate = join(rig.dir, "gate");
	await Bun.$`mkfifo ${gate} ${`${gate}.started`}`.quiet();
	const child = rig.start(rig.compiler({ gate }));
	const started = Bun.spawn(["cat", `${gate}.started`], { stdout: "pipe" });
	void child.exited.then(() => started.kill());
	return { child, compile: Number(await new Response(started.stdout).text()), go: async () => { await Bun.$`echo go > ${gate}`.quiet(); } };
}

export const GUARDS: readonly Guard<string>[] = [
	{ name: "bug 729: a second test process compiles nothing and gets the same reader and fixtures", run: (root) => withRig(root, async (rig) => {
		const bin = rig.compiler();
		const expected = `reader ${await cksum(join(rig.tree, READER_SOURCE))} fixture ${await cksum(join(rig.tree, dirname(HARNESS), "Generate.swift"))}`;
		strictEqual(await rig.build(bin), expected);
		deepStrictEqual(rig.compiles(), ["reader", "generator"]);
		strictEqual(await rig.build(bin), expected);
		deepStrictEqual(rig.compiles(), ["reader", "generator"]);
	}) },
	{ name: "bug 729: a process that needs a build in progress waits for it and compiles nothing", run: (root) => withRig(root, async (rig) => {
		const first = await standing(rig);
		const second = rig.start(rig.compiler());
		let out = "";
		const decoder = new TextDecoder();
		// The first build goes on once the second process says that it waits, or has ended without waiting.
		let released = false;
		for await (const chunk of second.stdout) {
			out += decoder.decode(chunk, { stream: true });
			if (!released && out.includes("DOCUMENT_NATIVE_WAIT")) { released = true; await first.go(); }
		}
		if (!released) await first.go();
		const done = await end(first.child);
		deepStrictEqual([done.exit, await second.exited, released], [0, 0, true]);
		notStrictEqual(probed(out), "");
		strictEqual(probed(out), probed(done.out));
		strictEqual(done.out.includes("DOCUMENT_NATIVE_WAIT"), false);
		deepStrictEqual(rig.compiles(), ["reader", "generator"]);
	}) },
	{ name: "bug 729: a killed builder leaves no lock and no result, and its half build is removed", run: (root) => withRig(root, async (rig) => {
		const first = await standing(rig);
		first.child.kill("SIGKILL");
		await first.child.exited;
		process.kill(first.compile, "SIGKILL");
		const half = only(rig);
		match(await rig.build(rig.compiler()), /^reader \d+ \d+ fixture \d+ \d+$/);
		deepStrictEqual(rig.compiles(), ["reader", "reader", "generator"]);
		notStrictEqual(only(rig), half);
	}) },
	{ name: "bug 729: another compiler version, reader source or generator source gets its own build", run: (root) => withRig(root, async (rig) => {
		const one = rig.compiler(), two = rig.compiler({ version: "2" });
		const original = await rig.build(one);
		await rig.build(two);
		strictEqual(rig.compiles().length, 4);
		strictEqual(await rig.build(one), original);
		strictEqual(rig.compiles().length, 4);
		appendFileSync(join(rig.tree, READER_SOURCE), "// changed\n");
		const reader = await rig.build(one);
		strictEqual(rig.compiles().length, 6);
		ok(reader.startsWith(`reader ${await cksum(join(rig.tree, READER_SOURCE))} `));
		const generator = join(rig.tree, dirname(HARNESS), "Generate.swift");
		appendFileSync(generator, "// changed\n");
		ok((await rig.build(one)).endsWith(`fixture ${await cksum(generator)}`));
		strictEqual(rig.compiles().length, 8);
	}) },
	{ name: "bug 729: a changed or missing file of the shared build is never used", run: (root) => withRig(root, async (rig) => {
		const bin = rig.compiler();
		const original = await rig.build(bin);
		let compiled = 2;
		for (const [name, damage] of [
			["document-reader", (path: string) => writeFileSync(path, readFileSync(path, "utf8").replace("reader", "READER"))],
			["generate", (path: string) => writeFileSync(path, readFileSync(path, "utf8").replace("fixture", "FIXTURE"))],
			["generate", (path: string) => rmSync(path)],
			["digests.json", (path: string) => writeFileSync(path, "{")],
		] as const) {
			const [link] = readdirSync(rig.cache).filter((entry) => /^[0-9a-f]{64}$/.test(entry));
			damage(join(rig.cache, link!, "omo", name));
			strictEqual(await rig.build(bin), original, name);
			compiled += 2;
			strictEqual(rig.compiles().length, compiled, name);
		}
		strictEqual(await rig.build(bin), original);
		strictEqual(rig.compiles().length, compiled);
	}) },
	{ name: "bug 729: a mutated reader source neither enters nor reads the shared build", run: (root) => withRig(root, async (rig) => {
		const bin = rig.compiler(), mutated = join(rig.dir, "DocumentRead.swift");
		writeFileSync(mutated, `${readFileSync(join(rig.tree, READER_SOURCE), "utf8")}// mutant\n`);
		const env = { DOCUMENT_READER_SOURCE: mutated };
		const mutant = await rig.build(bin, env);
		ok(mutant.startsWith(`reader ${await cksum(mutated)} `));
		strictEqual(existsSync(rig.cache), false);
		const original = await rig.build(bin);
		ok(original.startsWith(`reader ${await cksum(join(rig.tree, READER_SOURCE))} `));
		const shared = only(rig);
		strictEqual(await rig.build(bin, env), mutant);
		strictEqual(only(rig), shared);
		strictEqual(await rig.build(bin), original);
		strictEqual(rig.compiles().length, 6);
	}) },
	{ name: "bug 729: a failed compile and a source edited during the compile publish nothing", run: (root) => withRig(root, async (rig) => {
		for (const [options, error] of [[{ fails: true }, "ERR_ASSERTION"], [{ edits: true }, "native source changed during compile"]] as const) {
			const failed = await end(rig.start(rig.compiler(options)));
			notStrictEqual(failed.exit, 0);
			ok(failed.err.includes(error), failed.err);
			deepStrictEqual(readdirSync(rig.cache), ["build.lock"]);
		}
		const before = rig.compiles().length;
		match(await rig.build(rig.compiler()), /^reader \d+ \d+ fixture \d+ \d+$/);
		strictEqual(rig.compiles().length, before + 2);
	}) },
	{ name: "bug 729: cleanup removes the private folder and keeps the shared build; an unused build goes after some days", run: (root) => withRig(root, async (rig) => {
		await rig.build(rig.compiler());
		deepStrictEqual(readdirSync(rig.dir).filter((name) => name.startsWith("document-reader-t4-")), []);
		const old = only(rig);
		deepStrictEqual(readdirSync(join(old, "omo")).sort(), ["digests.json", "document-reader", "generate"]);
		const past = new Date(Date.now() - 4 * DAY);
		for (const mark of ["last-used", "inventory.json"]) utimesSync(join(old, mark), past, past);
		await rig.build(rig.compiler({ version: "2" }));
		notStrictEqual(only(rig), old);
	}) },
	{ name: "bug 729: a process that cannot take the lock compiles nothing and says so", run: (root) => withRig(root, async (rig) => {
		mkdirSync(join(rig.cache, "build.lock"), { recursive: true });
		const { exit, out, err } = await end(rig.start(rig.compiler()));
		notStrictEqual(exit, 0, out);
		match(err, /document_native_lock_failed/);
		deepStrictEqual(rig.compiles(), []);
	}) },
	{ name: "bug 729: the preparation makes the build the tests then use, and leaves no private folder", run: (root) => withRig(root, async (rig) => {
		const bin = rig.compiler();
		const prepared = await end(rig.start(bin, {}, `await (await import(${JSON.stringify(join(rig.tree, HARNESS))})).prepareNativeBuild();`));
		strictEqual(prepared.exit, 0, prepared.err);
		deepStrictEqual(rig.compiles(), ["reader", "generator"]);
		deepStrictEqual(readdirSync(rig.dir).filter((name) => name.startsWith("document-reader-t4-")), []);
		match(await rig.build(bin), /^reader /);
		deepStrictEqual(rig.compiles(), ["reader", "generator"]);
	}) },
];
