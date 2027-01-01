import { deepStrictEqual, match, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 1007: the data-prep-python patch. The data-scientist skill's ensure-py-deps.sh named its folder after the given Python, let uv pick another
// one for the packages and ended with 0. The guards run the script with programs of their own for uv and Python, never the network. The Python
// program hands everything to the real one but the questions for its own path and version, so the script's import check runs for real.
const NAME = "data-prep-python";
const PATCH = patchFile("omo", NAME);
const SKILL = "packages/shared-skills/skills/data-scientist";
const SCRIPT = `${SKILL}/scripts/ensure-py-deps.sh`;

export interface Modules {
	readonly script: string;
	readonly python: string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const asked = Bun.spawn(["python3", "-c", "import sys; print(sys.executable)"], { stdout: "pipe" });
	const python = (await new Response(asked.stdout).text()).trim();
	if (await asked.exited !== 0 || python === "") throw new Error("data_prep_python_without_python3");
	return { script: source.read(SCRIPT), python, targets: source.targets };
}

const PACKAGES = ["polars", "pyarrow"] as const;
const WORKS = "", BROKEN = "raise ImportError('built for another Python')\n";

interface Run {
	readonly code: number;
	readonly out: string;
	readonly err: string;
}

interface Computer {
	/** The folder the script has to answer with. */
	readonly site: string;
	readonly home: string;
	/** What sys.executable answers; uv has to get this. */
	readonly executable: string;
	readonly python: (path: string, lineEnd?: string) => string;
	readonly uv: (path: string) => string;
	/** Which uv program was started, and with what; empty when none was. */
	readonly asked: () => string[][];
	readonly put: (folder: string, name: typeof PACKAGES[number], text?: string) => void;
	readonly run: (options?: Options) => Promise<Run>;
	/** Starts a run whose uv stops with only polars written; it returns once uv is there. `go` lets uv finish. */
	readonly held: (options?: Options) => Promise<{ readonly signal: () => void; readonly go: () => Promise<Run> }>;
}

interface Options {
	readonly args?: readonly string[];
	readonly env?: Record<string, string>;
}

const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** A computer with blanks in every path, whose PATH has python3, mkdir and rm, and no uv until a guard puts one there. */
async function computer(m: Modules, use: (c: Computer) => Promise<void>): Promise<void> {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "zgw-1007-python-")));
	const root = join(base, "a computer"), bin = join(root, "own bin"), home = join(root, "own home"), cache = join(root, "own cache"), log = join(root, "uv.log");
	const script = join(root, "ensure-py-deps.sh"), executable = join(root, "the real one", "python3");
	const program = (path: string, body: string) => {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `#!/bin/bash\n${body}`);
		chmodSync(path, 0o755);
		return path;
	};
	// Installs into --target what FAKE_PACKAGE says, and writes to stdout as a tool may. With FAKE_HOLD it waits for a line on stdin with one
	// package written, and fails if the folder was removed meanwhile; with FAKE_FAIL it fails there.
	const uv = (path: string) => program(path, [
		`{ printf '%s\\t' "$0" "$@"; printf '\\n'; } >>${quoted(log)}`,
		`echo 'Resolved 2 packages'`,
		`put() { mkdir -p "$1/$2"; printf '%s' "\${FAKE_PACKAGE-}" >"$1/$2/__init__.py"; }`,
		`put "$6" polars`,
		`if [ -n "\${FAKE_HOLD-}" ]; then : >"$6/mine.$$"; echo HELD; read -r _; [ -f "$6/mine.$$" ] || exit 3; fi`,
		`[ -z "\${FAKE_FAIL-}" ] || exit 2`,
		`put "$6" pyarrow`,
	].join("\n"));
	try {
		for (const folder of [home, bin]) mkdirSync(folder, { recursive: true });
		for (const tool of ["mkdir", "rm"]) symlinkSync(Bun.which(tool)!, join(bin, tool));
		writeFileSync(script, m.script);
		const version = Bun.spawn([m.python, "-c", "import sys; print(f'cp{sys.version_info[0]}{sys.version_info[1]}')"], { stdout: "pipe" });
		const tag = (await new Response(version.stdout).text()).trim(), site = join(cache, `py-${tag}`);
		const python = (path: string, lineEnd = "\\n") => program(path, [
			`case "$2" in`,
			`*'print(sys.executable)'*) printf '%s${lineEnd}' ${quoted(executable)} ;;`,
			`*'print(f"cp'*) printf '%s${lineEnd}' ${tag} ;;`,
			`*) exec ${quoted(m.python)} "$@" ;;`,
			`esac`,
		].join("\n"));
		python(join(bin, "python3"));
		// With FAKE_RACE another run puts its folder in place just before this one does.
		program(join(bin, "mv"), `if [ -n "\${FAKE_RACE-}" ]; then mkdir -p "$2"; /bin/cp -R "$1/polars" "$1/pyarrow" "$2/"; fi\nexec ${quoted(Bun.which("mv")!)} "$@"\n`);
		const start = ({ args = [], env = {} }: Options = {}) => Bun.spawn(["/bin/bash", script, ...args], { cwd: root, stdin: "pipe", stdout: "pipe", stderr: "pipe",
			env: { PATH: bin, HOME: home, OMO_DATA_SCIENTIST_CACHE: cache, PYTHONDONTWRITEBYTECODE: "1", ...env } });
		const ended = async (child: ReturnType<typeof start>, err: Promise<string>): Promise<Run> => {
			const [out, told, code] = await Promise.all([new Response(child.stdout).text(), err, child.exited]);
			return { code, out, err: told };
		};
		await use({ home, executable, python, uv, site,
			// The run's own folder carries its process number.
			asked: () => existsSync(log) ? readFileSync(log, "utf8").split("\n").slice(0, -1).map((line) => line.split("\t").slice(0, -1).map((word) => word.replace(/(\/py-cp\d*)\.\d+$/, "$1.<run>"))) : [],
			put(folder, name, text = WORKS) {
				mkdirSync(join(folder, name), { recursive: true });
				writeFileSync(join(folder, name, "__init__.py"), text);
			},
			run(options) {
				const child = start(options);
				void child.stdin.end();
				return ended(child, new Response(child.stderr).text());
			},
			async held({ args, env } = {}) {
				const child = start({ args, env: { ...env, FAKE_HOLD: "1" } });
				const reader = child.stderr.getReader(), decoder = new TextDecoder();
				let err = "";
				const more = async () => {
					const { value, done } = await reader.read();
					err += decoder.decode(value);
					return !done;
				};
				while (!err.includes("HELD")) if (!await more()) throw new Error(`data_prep_python_uv_not_held:${err}`);
				return {
					signal: () => child.kill("SIGTERM"),
					go() {
						void child.stdin.write("\n");
						void child.stdin.end();
						return ended(child, (async () => { while (await more()); return err; })());
					},
				};
			} });
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
}

/** The names in the cache folder: the folders of the interpreters, and what a run left beside them. */
const left = (c: Computer) => existsSync(dirname(c.site)) ? readdirSync(dirname(c.site)) : [];
const onPath = (c: Computer) => c.uv(join(c.home, "..", "own bin", "uv"));
const inHome = (c: Computer) => c.uv(join(c.home, ".local", "bin", "uv"));
const install = (c: Computer, uv: string) => [uv, "pip", "install", "--python", c.executable, "--target", `${c.site}.<run>`, ...PACKAGES];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "uv gets the path python prints for sys.executable, not the name", run: (m) => computer(m, async (c) => {
		const uv = onPath(c);
		strictEqual((await c.run()).code, 0);
		deepStrictEqual(c.asked(), [install(c, uv)]);
	}) },
	{ name: "a Windows Python ends its lines with CR LF, and neither the folder's name nor the path for uv keeps the CR", run: (m) => computer(m, async (c) => {
		const uv = onPath(c);
		c.python(join(c.home, "..", "own bin", "python3"), "\\r\\n");
		const run = await c.run();
		deepStrictEqual([run.code, run.out, c.asked()], [0, `${c.site}\n`, [install(c, uv)]]);
	}) },
	{ name: "uv that is only in ~/.local/bin, where its installer puts it, is used", run: (m) => computer(m, async (c) => {
		const uv = inHome(c), run = await c.run();
		deepStrictEqual([run.code, run.out, c.asked()], [0, `${c.site}\n`, [install(c, uv)]]);
	}) },
	{ name: "a folder that python cannot import from is replaced", run: (m) => computer(m, async (c) => {
		const uv = onPath(c), old = join(c.site, "of the other Python");
		for (const name of PACKAGES) c.put(c.site, name, BROKEN);
		writeFileSync(old, "");
		const run = await c.run();
		// A traceback about the old folder would read like a failure of this run.
		deepStrictEqual([run.code, run.out, c.asked(), existsSync(old), run.err.includes("ImportError")], [0, `${c.site}\n`, [install(c, uv)], false, false]);
	}) },
	...PACKAGES.map((missing): Guard<Modules> => ({ name: `a ${missing} that python finds elsewhere does not count as installed in the folder`, run: (m) => computer(m, async (c) => {
		const uv = onPath(c), elsewhere = join(c.home, "elsewhere");
		for (const name of PACKAGES) c.put(elsewhere, name);
		for (const name of PACKAGES) if (name !== missing) c.put(c.site, name);
		mkdirSync(join(c.site, missing), { recursive: true });
		strictEqual((await c.run({ env: { PYTHONPATH: elsewhere } })).code, 0);
		deepStrictEqual(c.asked(), [install(c, uv)]);
	}) })),
	{ name: "an installation whose packages cannot be imported ends with an error and prints no folder", run: (m) => computer(m, async (c) => {
		onPath(c);
		const run = await c.run({ env: { FAKE_PACKAGE: BROKEN } });
		deepStrictEqual([run.code, run.out, c.asked().length], [1, "", 1]);
		match(run.err, /cannot import polars and pyarrow from /);
	}) },
	{ name: "a failed installation leaves no folder under the final name, and nothing beside it", run: (m) => computer(m, async (c) => {
		onPath(c);
		const run = await c.run({ env: { FAKE_FAIL: "1" } });
		deepStrictEqual([run.code, run.out, left(c)], [2, "", []]);
	}) },
	{ name: "a failed installation leaves the folder that python could not import from as it was", run: (m) => computer(m, async (c) => {
		onPath(c);
		for (const name of PACKAGES) c.put(c.site, name, BROKEN);
		const run = await c.run({ env: { FAKE_FAIL: "1" } });
		deepStrictEqual([run.code, readdirSync(c.site).sort(), left(c).length], [2, ["polars", "pyarrow"], 1]);
	}) },
	{ name: "an interrupted run removes the folder it was filling", run: (m) => computer(m, async (c) => {
		onPath(c);
		const first = await c.held();
		first.signal();
		const run = await first.go();
		deepStrictEqual([run.code === 0, run.out, left(c)], [false, "", []]);
	}) },
	{ name: "a python that names no version is refused, and no folder is removed", run: (m) => computer(m, async (c) => {
		onPath(c);
		const silent = join(c.home, "silent python"), unnamed = join(c.site, "..", "py-"), kept = join(unnamed, "kept");
		writeFileSync(silent, "#!/bin/bash\n");
		chmodSync(silent, 0o755);
		mkdirSync(unnamed, { recursive: true });
		writeFileSync(kept, "");
		const run = await c.run({ args: [silent] });
		deepStrictEqual([run.code, run.out, existsSync(kept), c.asked()], [1, "", true, []]);
	}) },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a folder that another run puts in place at the last moment gets nothing of this run inside", run: (m) => computer(m, async (c) => {
		onPath(c);
		const run = await c.run({ env: { FAKE_RACE: "1" } });
		deepStrictEqual([run.code, run.out, readdirSync(c.site).sort(), left(c).length], [0, `${c.site}
`, ["polars", "pyarrow"], 1]);
	}) },
	{ name: "a second run while the first is still installing does not disturb it, and both answer with the one folder", run: (m) => computer(m, async (c) => {
		onPath(c);
		const first = await c.held(), second = await c.run();
		writeFileSync(join(c.site, "of the second"), "");
		const one = await first.go();
		deepStrictEqual([one.code, one.out, second.code, second.out], [0, `${c.site}\n`, 0, `${c.site}\n`]);
		deepStrictEqual([PACKAGES.map((name) => existsSync(join(c.site, name, "__init__.py"))), existsSync(join(c.site, "of the second")), left(c).length], [[true, true], true, 1]);
	}) },
	{ name: "the only line on stdout is the folder, whatever uv and the packages print", run: (m) => computer(m, async (c) => {
		onPath(c);
		const run = await c.run({ env: { FAKE_PACKAGE: "print('hello from a package')\n" } });
		deepStrictEqual([run.code, run.out], [0, `${c.site}\n`]);
	}) },
	{ name: "uv on PATH is preferred to the one in ~/.local/bin", run: (m) => computer(m, async (c) => {
		const uv = onPath(c);
		inHome(c);
		strictEqual((await c.run()).code, 0);
		deepStrictEqual(c.asked().map(([started]) => started), [uv]);
	}) },
	{ name: "without uv the script says so and ends with 1", run: (m) => computer(m, async (c) => {
		const run = await c.run();
		deepStrictEqual([run.code, run.out], [1, ""]);
		match(run.err, /uv is required \(see references\/uv-setup\.md\)/);
	}) },
	{ name: "a file in ~/.local/bin that cannot be run is no uv", run: (m) => computer(m, async (c) => {
		chmodSync(inHome(c), 0o644);
		const run = await c.run();
		deepStrictEqual([run.code, c.asked()], [1, []]);
		match(run.err, /uv is required/);
	}) },
	{ name: "a folder that python can import from is kept and uv is not called, also when the packages are elsewhere too", run: (m) => computer(m, async (c) => {
		onPath(c);
		const elsewhere = join(c.home, "elsewhere"), old = join(c.site, "kept");
		for (const name of PACKAGES) for (const folder of [c.site, elsewhere]) c.put(folder, name);
		writeFileSync(old, "");
		const run = await c.run({ env: { PYTHONPATH: elsewhere } });
		deepStrictEqual([run.code, run.out, c.asked(), existsSync(old)], [0, `${c.site}\n`, [], true]);
	}) },
	{ name: "an interpreter given as an argument with blanks in its path is used", run: (m) => computer(m, async (c) => {
		onPath(c);
		const given = c.python(join(c.home, "my tools", "py thon")), run = await c.run({ args: [given] });
		deepStrictEqual([run.code, run.out, c.asked().length], [0, `${c.site}\n`, 1]);
	}) },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the script and what the skill says about it", run: ({ targets }) => deepStrictEqual([...targets].sort(),
		[`${SKILL}/references/execution-surfaces.md`, `${SKILL}/references/uv-setup.md`, SCRIPT].sort()) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["+TAG=\"${TAG", "+UV=\"$(command -v uv", "+if [ -z \"$UV\" ] && ", "+if [ -z \"$UV\" ]; then", "+[ -n \"$TAG\" ]", "+sys.path.insert(", "+import polars, pyarrow", "+sys.exit(", "+usable() {",
		"+if ! usable \"$SITE_DIR\"", "+  NEW_DIR=", "+  trap ", "+  PY_EXE=\"$(", "+  PY_EXE=\"${", "+  \"$UV\" pip", "+  usable \"$NEW_DIR\"", "+  if ! usable \"$SITE_DIR\"", "+    rm -rf \"$SITE_DIR\"", "+    rm -rf \"$SITE_DIR/"]
		.map((anchor) => ({ file: PATCH, anchor, lines: 1 })),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "test-negated", pattern: /\[ (?:! )?(?=-[dnxz] )/g, replace: (open) => open === "[ " ? "[ ! " : "[ " },
	{ name: "if-negated", pattern: /(?<=\bif )! /g, replace: () => "" },
	{ name: "home-uv-before-path", pattern: /\[ -z "\$UV" \] && (?=\[ -x )/g, replace: () => "" },
	{ name: "unrunnable-uv-taken", pattern: / && \[ -x "\$HOME\/\.local\/bin\/uv" \]/g, replace: () => "" },
	{ name: "check-after-the-others", pattern: /sys\.path\.insert\(0, /g, replace: () => "sys.path.append(" },
	{ name: "one-package-unimported", pattern: /(?<=^\+import polars), pyarrow/g, replace: () => "" },
	{ name: "one-package-anywhere", pattern: /\(polars, pyarrow\)\)\)/g, replace: () => "(polars, polars)))" },
	{ name: "any-place-counts", pattern: /sys\.exit\(not all\(/g, replace: () => "sys.exit(0 and all(" },
	{ name: "check-on-stdout", pattern: /(?<="\$1") 1>&2/g, replace: () => "" },
	{ name: "old-folder-told", pattern: /(?<=usable "\$SITE_DIR") 2>\/dev\/null/g, replace: () => "" },
	{ name: "folder-kept", pattern: /rm -rf "\$SITE_DIR"$/g, replace: () => ":" },
	{ name: "nested-left", pattern: /rm -rf "\$SITE_DIR\/\$\{NEW_DIR##\*\/\}"/g, replace: () => ":" },
	{ name: "shared-folder", pattern: /(?<=NEW_DIR="\$SITE_DIR)\.\$\$(?=")/g, replace: () => "" },
	{ name: "own-folder-left", pattern: /trap 'rm -rf "\$NEW_DIR"' EXIT/g, replace: () => ":" },
	{ name: "tag-line-end-kept", pattern: /TAG="\$\{TAG%\$'\\r'\}"/g, replace: () => ":" },
	{ name: "name-to-uv", pattern: /--python "\$PY_EXE"/g, replace: () => '--python "$PYTHON_BIN"' },
	{ name: "line-end-kept", pattern: /PY_EXE="\$\{PY_EXE%\$'\\r'\}"/g, replace: () => ":" },
	{ name: "uv-on-stdout", pattern: /(?<=polars pyarrow) 1>&2/g, replace: () => "" },
];
