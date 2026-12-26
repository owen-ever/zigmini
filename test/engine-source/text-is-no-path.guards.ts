import { match, ok, strictEqual } from "node:assert/strict";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 813, the text-is-no-path patch. The engine checks every path a tool call names against the folders the OmO desktop moved
// (moved-path-guard). For `task` and `workflow` it reads all text as a command, and two apostrophes make a "path" of everything
// between them. A text longer than a path can be, or with a NUL in it, could not be looked up, so the call was refused. Such a text
// is judged now by its first part that cannot be looked up. The guards call the extension's own tool_call handler in a home of
// their own; two need lookups this computer cannot provoke and drive the probe with changed ones.
export const PATCH = patchFile("senpi", "text-is-no-path");
const FOLDER = "packages/coding-agent/src/core/extensions/builtin/moved-path-guard";
const INDEX = `${FOLDER}/index.ts`, PROBE = `${FOLDER}/resolve-async.ts`, LOOKUPS = `${FOLDER}/lookups.ts`, LOG = `${FOLDER}/guard-log.ts`;
/** Bun answers `os.homedir()` with the home the process started in, so these files get the home of the guard instead. */
const READ_HOME = [PROBE, `${FOLDER}/walk.ts`, `${FOLDER}/command-paths.ts`];

type Handler = (event: { readonly toolName: string; readonly input: object }, ctx: { readonly cwd: string }) => Promise<{ readonly block?: boolean; readonly reason?: string } | undefined>;
type Extension = (pi: { registerFilesystemPolicy(): void; on(event: string, handler: Handler): void }) => void;
interface Facts { readonly uid: number }
type Ask = (op: string, path: string, maxBytes?: number) => Promise<Facts | string>;
interface Lookups { readonly ask: Ask; waitsFor(): string | undefined; close(): void }
interface Probe { resolve(path: string): Promise<{ readonly mappedPath: string } | undefined>; close(): void }
export interface Modules {
	readonly handler: Handler;
	/** The handler of an engine whose lookup of a path that ends in NEVER does not end before `release`. */
	readonly hanging: () => Promise<{ readonly handler: Handler; readonly release: () => Promise<void> }>;
	readonly probe: (platform: undefined, lookups: Lookups) => Probe;
	readonly lookups: () => Lookups;
}
const NEVER = "never-answers";
const RELEASE = "zgwTextIsNoPathRelease";

function replaced(text: string, before: string, after: string): string {
	if (!text.includes(before)) throw new Error(`engine_source_guard_text_missing:${before}`);
	return text.replace(before, () => after);
}

function handlerOf(extension: Extension): Handler {
	let handler: Handler | undefined;
	extension({ registerFilesystemPolicy() {}, on: (event, registered) => { if (event === "tool_call") handler = registered; } });
	if (!handler) throw new Error("engine_source_guard_handler_missing");
	return handler;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const engine = await patchedSource(src, root, "senpi", "text-is-no-path", options);
	const source = { ...engine, read: (path: string) => READ_HOME.includes(path)
		? replaced(engine.read(path), 'import { homedir } from "node:os";', 'const homedir = (): string => process.env.HOME ?? "";') : engine.read(path) };
	const placed = await importPlaced(source, [...READ_HOME, INDEX, LOOKUPS]);
	return {
		handler: handlerOf(placed[INDEX]!.default as Extension),
		probe: placed[PROBE]!.createMovedPathProbe as Modules["probe"],
		lookups: placed[LOOKUPS]!.createCallLookups as Modules["lookups"],
		hanging: async () => {
			const slow = replaced(source.read(LOOKUPS), "canonical: (path) => resolveFilesystemPath(path),", `canonical: (path) => path.endsWith("${NEVER}") ? new Promise((resolve) => { globalThis.${RELEASE} = () => resolve(path); }) : resolveFilesystemPath(path),`);
			const changed = await importPlaced({ ...source, read: (path) => path === LOOKUPS ? slow : source.read(path) }, [...READ_HOME, LOOKUPS, INDEX, LOG]);
			return {
				handler: handlerOf(changed[INDEX]!.default as Extension),
				release: () => {
					(globalThis as unknown as Record<string, () => void>)[RELEASE]!();
					return (changed[LOG]!.flushGuardLog as () => Promise<void>)();
				},
			};
		},
	};
}

const MOVED = "worktrees/app/w1";
const MOVED_SESSIONS = "userdata/omo-sessions";
const HOME_ID = "0199f0d4-0000-7000-8000-000000000813";
interface Home { readonly home: string; readonly code: string; readonly old: string; readonly now: string }

/** A home whose `~/.t3/worktrees/app/w1` moved to `~/.omo/desktop`, as the desktop leaves it: the old folder itself is gone. */
async function inHome(run: (place: Home) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-text-is-no-path-"))), before = { HOME: process.env.HOME, SENPI_CODING_AGENT_DIR: process.env.SENPI_CODING_AGENT_DIR };
	const [code, old, now] = [join(home, "code"), join(home, ".t3"), join(home, ".omo/desktop")];
	for (const folder of [join(code, "src"), join(old, "worktrees/app/side"), join(now, MOVED)]) mkdirSync(folder, { recursive: true, mode: 0o700 });
	const json = (file: string, value: object) => writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
	json(join(old, "omo-desktop-moved.json"), { kind: "omo-desktop-moved", schemaVersion: 1, movedTo: now, homeId: HOME_ID, moved: [MOVED, MOVED_SESSIONS] });
	json(join(now, "omo-desktop-home.json"), { kind: "omo-desktop-data-home", appId: "com.omo.desktop", schemaVersion: 1, homeId: HOME_ID });
	writeFileSync(join(code, "file"), "x");
	Object.assign(process.env, { HOME: home, SENPI_CODING_AGENT_DIR: join(home, "agent") });
	try { await run({ home, code, old, now }); } finally {
		for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
		rmSync(home, { recursive: true, force: true });
	}
}
const reason = async (m: Modules, { code }: Home, text: string, toolName = "task"): Promise<string | undefined> =>
	(await m.handler({ toolName, input: { tasks: [{ prompt: text }] } }, { cwd: code }))?.reason;
/** Text between two apostrophes, as in "don't ... it's". */
const quoted = (text: string): string => `Do '${text}' now.`;
async function allowed(m: Modules, place: Home, texts: Readonly<Record<string, string>>): Promise<void> {
	for (const [name, text] of Object.entries(texts)) strictEqual(await reason(m, place, quoted(text)), undefined, name);
}
const movedTo = ({ now }: Home, rest: string): string => `This folder moved to ${now}. Use ${join(now, MOVED, rest)}.`;

const codeOf = (path: string): string | undefined => {
	try { lstatSync(path); return undefined; } catch (error) { return (error as NodeJS.ErrnoException).code; }
};
/** How many bytes a path may have here. The file system is asked, as each system has its own limit. */
function limit(folder: string): number {
	let length = Buffer.byteLength(folder) + 2;
	while (codeOf(folder + "/".repeat(length - Buffer.byteLength(folder) - 1) + "x") !== "ENAMETOOLONG") length++;
	return length - 1;
}
/** A path below `folder` of exactly `bytes` bytes whose last name has 40, so that a breadcrumb still fits beside that name. */
function deep(folder: string, bytes: number): string {
	const last = `/${"z".repeat(40)}`;
	let path = folder;
	const left = () => bytes - Buffer.byteLength(path) - last.length;
	while (left() > 100) path += `/${"d".repeat(49)}`;
	if (left() > 0) path += left() === 1 ? "" : `/${"e".repeat(left() - 1)}`;
	return path + last;
}
/**
 * Which starts of a text of `letter` prove that no name in `folder` is like it: from `first` letters on they are too long as a name,
 * and up to `last` a path of their length is allowed. The file system is asked again.
 */
export function proving(folder: string, letter: string): { readonly first: number; readonly last: number } {
	let first = 1;
	while (codeOf(`${folder}/${letter.repeat(first)}`) !== "ENAMETOOLONG") first++;
	let last = first;
	while (codeOf(`${folder}/${"./".repeat(roomOf(letter.repeat(last + 1)) / 2)}`) === undefined) last++;
	return { first, last };
}
/** The bytes a path as long as `name` takes below its folder when it is made of "./". */
const roomOf = (name: string): number => 2 * Math.ceil(Buffer.byteLength(name) / 2);
const shell = async (m: Modules, { code }: Home, command: string): Promise<string | undefined> =>
	(await m.handler({ toolName: "bash", input: { command } }, { cwd: code }))?.reason;
const KOREAN = "긴 글을 경로로 읽지 않게 고치고 시험을 더합니다. ".repeat(40);
const NAMES = "ab/".repeat(2000);
const TAIL = NAMES.slice(0, -1);
const PROSE = "Read src/hub.ts and web/app.js, then go on with test/unit. ".repeat(90);

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a long prompt between two apostrophes is allowed, whatever its language and lines, for task and workflow",
		run: (m) => inHome(async (place) => {
			for (const tool of ["task", "workflow"]) strictEqual(await reason(m, place, `Don't stop. ${PROSE} It's all.`, tool), undefined, tool);
			await allowed(m, place, { korean: "파일 src/hub.ts 를 읽고 고치세요. ".repeat(130), lines: "first a/b\nthen c/d\n".repeat(300), up: "../x ".repeat(1000) });
		}),
	},
	{
		name: "a long text is allowed below a missing folder, an existing one and a file, as many names or as one",
		run: (m) => inHome((place) => allowed(m, place, {
			"names below a missing folder": `none/${NAMES}`, "one name below a missing folder": `none/${"b".repeat(6000)}`,
			"names below a folder": `src/${NAMES}`, "a name and more below a folder": `src/${"b".repeat(6000)}/${NAMES}`,
			"names below a file": `file/${NAMES}`, "one name below a file": `file/${"b".repeat(6000)}`,
		})),
	},
	{
		name: "a text below a file that lies as deep as a path can go is allowed",
		run: (m) => inHome(async (place) => {
			const file = deep(place.code, limit(place.code) - 3);
			mkdirSync(join(file, ".."), { recursive: true });
			writeFileSync(file, "x");
			await allowed(m, place, { "one name": `${file}/${"n".repeat(20)}`, names: `${file}/${NAMES}` });
		}),
	},
	{
		name: "a missing breadcrumb whose path is too long is no failure below a folder that does not exist",
		run: (m) => inHome(async (place) => {
			const far = deep(place.code, limit(place.code) - 80);
			mkdirSync(far, { recursive: true });
			symlinkSync(far, join(place.code, "far"));
			await allowed(m, place, { "a path that just fits": `${place.code}/${"ab/".repeat(2000)}`.slice(0, limit(place.code) - 1).replace(/\/$/, "x"), "a short link to a deep folder": `far/${"ab/".repeat(60)}x` });
		}),
	},
	{
		name: "a too long path in the moved folder is refused with its new location: by itself, through links and with ..",
		run: (m) => inHome(async (place) => {
			symlinkSync(place.old, join(place.code, "data"));
			symlinkSync(join(place.old, MOVED), join(place.code, "gone"));
			symlinkSync(join(place.old, "worktrees/app/side"), join(place.code, "side"));
			for (const start of [`~/.t3/${MOVED}`, `data/${MOVED}`, "gone", "side/../w1", "~/.t3/none/../worktrees/app/w1"])
				strictEqual(await reason(m, place, quoted(`${start}/${TAIL}`)), movedTo(place, TAIL), start);
			const name = "b".repeat(6000);
			strictEqual(await reason(m, place, quoted(`gone/${name}`)), movedTo(place, name), "one name behind a link to a folder that is gone");
		}),
	},
	{
		name: "text of three bytes a letter is allowed whatever its length before the first slash (bug 836)",
		run: (m) => inHome(async (place) => {
			for (const letter of ["가", "あ", "漢"]) {
				const { first, last } = proving(place.code, letter);
				// Halving a text of last + 1 to 2 * first - 1 letters jumps over every start that proves something.
				for (const length of [first - 1, first, last, last + 1, 317, 400, 511, 2 * first - 1, 2 * first, 2 * last + 1])
					for (const end of ["/x", "/", ""]) strictEqual(await reason(m, place, quoted(`${end === "" ? "src/" : ""}${letter.repeat(length)}${end}`)), undefined, `${length} times ${letter}${end}`);
			}
		}),
	},
	{
		name: "a pair of surrogates at the cut does not change the answer (bug 836)",
		run: (m) => inHome(async (place) => {
			const { first } = proving(place.code, "가");
			for (const before of [first - 3, first - 2, first - 1, first])
				await allowed(m, place, { [`an emoji after ${before} letters`]: `${"가".repeat(before)}😀${"가".repeat(400 - before)}/x`, [`only emoji after ${before} letters`]: `${"가".repeat(before)}${"😀".repeat(90)}/x` });
		}),
	},
	{
		name: "a commit message in Korean and a command with many quoted file names run (bug 836)",
		run: (m) => inHome(async (place) => {
			for (const length of [317, 344, 400, 456, 511]) strictEqual(await shell(m, place, `git commit -m "${KOREAN.slice(0, length)}test/unit 를 돌렸습니다."`), undefined, `${length} letters`);
			for (const count of [31, 35, 63]) {
				const files = Array.from({ length: count }, (_, index) => `test/unit/heavy-slot-windows-${index}.test.ts`).join(" ");
				strictEqual(await shell(m, place, `FILES="${files}"; bun test $FILES`), undefined, `${count} files`);
			}
		}),
	},
	{
		name: "the shortest start that is too long decides, also when no longer one fits into the path (bug 836)",
		run: (m) => inHome(async (place) => {
			const { first } = proving(place.code, "가");
			const folder = deep(place.code, limit(place.code) - 1 - roomOf("가".repeat(first)));
			mkdirSync(folder, { recursive: true });
			for (let length = first; length < 2 * first; length += 5) strictEqual(await reason(m, place, quoted(`${folder}/${"가".repeat(length)}/x`)), undefined, `${length} letters`);
		}),
	},
	{
		name: "400 Korean letters below the moved folder are refused with their new location, by themselves and through links (bug 836)",
		run: (m) => inHome(async (place) => {
			symlinkSync(place.old, join(place.code, "data"));
			symlinkSync(join(place.old, MOVED), join(place.code, "gone"));
			const name = "가".repeat(400);
			const refused = async (when: string) => {
				for (const start of [`~/.t3/${MOVED}`, `data/${MOVED}`, "gone"])
					for (const rest of [name, `${name}/a.txt`]) strictEqual(await reason(m, place, quoted(`${start}/${rest}`)), movedTo(place, rest), `${start}, ${when}`);
			};
			await refused("the old folder is gone");
			mkdirSync(join(place.old, MOVED), { recursive: true });
			await refused("the old folder is there again");
		}),
	},
	{
		name: "a name of 16000 letters takes few lookups (bug 836)",
		run: (m) => inHome(async ({ code }) => {
			const real = m.lookups();
			let asked = 0;
			const probe = m.probe(undefined, { ...real, ask: (...args) => { asked++; return real.ask(...args); } });
			try {
				strictEqual(await probe.resolve(`${code}/${"가".repeat(16_000)}`).catch(String), undefined);
				ok(asked < 60, `${asked} lookups`);
			} finally { probe.close(); }
		}),
	},
	{
		name: "a NUL ends the path: the text before it decides",
		run: (m) => inHome(async (place) => {
			await allowed(m, place, { inside: "a/b\0c", first: "a/\0", long: `a/b\0${NAMES}` });
			strictEqual(await reason(m, place, quoted(`~/.t3/${MOVED}\0more`)), movedTo(place, ""));
			const again = join(place.old, MOVED, "a.txt");
			mkdirSync(join(again, ".."), { recursive: true });
			writeFileSync(again, "x");
			strictEqual(await m.handler({ toolName: "look_at", input: { file_path: `${again}\0more` } }, { cwd: place.code }), undefined, "a read of a file that exists");
		}),
	},
	{
		name: "a text of 10000 names takes few lookups",
		run: (m) => inHome(async ({ code }) => {
			const real = m.lookups();
			let asked = 0;
			const probe = m.probe(undefined, { ...real, ask: (...args) => { asked++; return real.ask(...args); } });
			try {
				strictEqual(await probe.resolve(`${code}/${"ab/".repeat(10_000)}x`).catch(String), undefined);
				ok(asked < 200, `${asked} lookups`);
			} finally { probe.close(); }
		}),
	},
	{
		name: "a long text below a folder another user closed is judged as a short path there is: by the folder's place and all names",
		run: (m) => inHome(async ({ code, old, now }) => {
			const real = m.lookups(), longest = limit(code);
			mkdirSync(join(old, "userdata"), { mode: 0o700 });
			// As Linux does it: a path that is too long fails first, then the closed folder, and a name's length is never looked at.
			const below = (closed: string): Ask => async (op, path, maxBytes) => {
				if (path.startsWith(`${closed}/`) && Buffer.byteLength(path) <= longest) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
				const answer = await real.ask(op, path, maxBytes);
				return path === closed && typeof answer === "object" ? { ...answer, uid: answer.uid + 1 } : answer;
			};
			const where = async (closed: string, rest: string): Promise<unknown> => {
				const probe = m.probe(undefined, { ...real, ask: below(closed) });
				try { return await probe.resolve(`${closed}/${rest}`).then((moved) => moved?.mappedPath, String); } finally { probe.close(); }
			};
			for (const rest of ["ab/x", TAIL, "b".repeat(6000), `${"b".repeat(6000)}/${TAIL}`]) {
				strictEqual(await where(join(code, "src"), rest), undefined, rest.slice(0, 10));
				strictEqual(await where(join(old, "userdata"), `omo-sessions/${rest}`), join(now, MOVED_SESSIONS, rest), rest.slice(0, 10));
			}
		}),
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a path that could be there but is too long, or whose breadcrumb is, stays refused below an existing folder",
		run: (m) => inHome(async (place) => {
			const folder = deep(place.code, limit(place.code) - 10);
			mkdirSync(folder, { recursive: true });
			for (const rest of ["n".repeat(20), "n"]) match(await reason(m, place, quoted(`${folder}/${rest}`)) ?? "allowed", /the lookup failed with ENAMETOOLONG\. Nothing was run\.$/, rest);
		}),
	},
	{
		name: "Korean text stays refused where the path leaves no room to prove anything about it (bug 836)",
		run: (m) => inHome(async (place) => {
			const { first } = proving(place.code, "가");
			const folder = deep(place.code, limit(place.code) - roomOf("가".repeat(first)));
			mkdirSync(folder, { recursive: true });
			for (const length of [first, 400, 2 * first]) match(await reason(m, place, quoted(`${folder}/${"가".repeat(length)}`)) ?? "allowed", /the lookup failed with ENAMETOOLONG\. Nothing was run\.$/, `${length} letters`);
		}),
	},
	{
		name: "a possible name behind a link stays refused when only the path to the link makes it too long",
		run: (m) => inHome(async (place) => {
			const folder = deep(place.code, limit(place.code) - 40);
			mkdirSync(folder, { recursive: true });
			symlinkSync(join(place.code, "src"), join(folder, "near"));
			match(await reason(m, place, quoted(`${folder}/near/${"n".repeat(50)}`)) ?? "allowed", /the lookup failed with ENAMETOOLONG\. Nothing was run\.$/);
		}),
	},
	{
		name: "a loop of links and a folder the user locked stay refused, with short and long text below",
		run: (m) => inHome(async (place) => {
			symlinkSync(join(place.code, "loop-b"), join(place.code, "loop-a"));
			symlinkSync(join(place.code, "loop-a"), join(place.code, "loop-b"));
			const locked = join(place.code, "locked");
			mkdirSync(join(locked, "in"), { recursive: true });
			chmodSync(locked, 0);
			try {
				for (const rest of ["x", NAMES, "b".repeat(6000)]) {
					match(await reason(m, place, quoted(`loop-a/${rest}`)) ?? "allowed", /the lookup failed with (?:ELOOP|ENAMETOOLONG)\. Nothing/);
					match(await reason(m, place, quoted(`locked/${rest}`)) ?? "allowed", /the lookup failed with (?:EACCES|ENAMETOOLONG)\. Nothing/);
				}
				const read = await m.handler({ toolName: "look_at", input: { file_path: "locked/x" } }, { cwd: place.code });
				match(read?.reason ?? "allowed", /the lookup failed with EACCES\. Nothing/, "a read");
			} finally { chmodSync(locked, 0o700); }
		}),
	},
	{
		name: "a folder that does not answer for another reason leaves the question open",
		run: (m) => inHome(async ({ code }) => {
			const folder = deep(code, limit(code) - 10), real = m.lookups();
			mkdirSync(folder, { recursive: true });
			const failing = (at: string, codes: Readonly<Record<string, string>>): Ask => async (op, path, maxBytes) => {
				const failure = path === at || (op === "canonical" && path.startsWith(`${at}/`) && codeOf(path) !== "ENAMETOOLONG") ? codes[op] : undefined;
				if (failure !== undefined) throw Object.assign(new Error(failure), { code: failure });
				return real.ask(op, path, maxBytes);
			};
			for (const [at, rest, codes] of [[folder, "n".repeat(20), { stat: "EIO" }], [join(code, "src"), "x", { canonical: "EACCES", stat: "EIO" }]] as const) {
				const probe = m.probe(undefined, { ...real, ask: failing(at, codes) });
				try { match(String(await probe.resolve(`${at}/${rest}`).catch((error: NodeJS.ErrnoException) => error.code)), /^(?:EIO|ENAMETOOLONG)$/, rest); } finally { probe.close(); }
			}
		}),
	},
	{
		name: "a descriptor of another process stays refused (macOS)",
		run: (m) => inHome(async (place) => {
			if (process.platform !== "darwin") return;
			const other = Array.from({ length: 2000 }, (_, index) => `/dev/fd/${index + 100}`).find((path) => codeOf(path) === "EBADF");
			ok(other !== undefined, "no descriptor to test with");
			match(await reason(m, place, `Read ${other} first.`) ?? "allowed", /the lookup failed with EBADF\. Nothing/);
		}),
	},
	{
		name: "a lookup that does not end refuses the call after the 2 seconds of a call",
		run: (m) => inHome(async (place) => {
			const { handler, release } = await m.hanging();
			const answer = await handler({ toolName: "task", input: { prompt: quoted(`src/${NEVER}`) } }, { cwd: place.code });
			await release();
			match(answer?.reason ?? "allowed", /did not finish within 2 seconds, the time for all 1 path\(s\) of the call\. Nothing was run\.$/);
		}),
	},
	{
		name: "short text stays allowed: below a file, with odd characters, with a name no file system holds",
		run: (m) => inHome((place) => allowed(m, place, {
			"below a file": "file/x/y", "a lone surrogate": "a\ud800b/c", unassigned: "a\u{e0fff}b/c", control: "a\u0001b/c", colon: "a:b/c", "one name": `src/${"b".repeat(300)}/x`,
		})),
	},
	{
		name: "a short path in the moved folder stays refused with its new location, also below a name no file system holds",
		run: (m) => inHome(async (place) => {
			symlinkSync(place.old, join(place.code, "data"));
			for (const start of [`~/.t3/${MOVED}`, `data/${MOVED}`]) strictEqual(await reason(m, place, quoted(`${start}/a.txt`)), movedTo(place, "a.txt"), start);
			mkdirSync(join(place.old, MOVED), { recursive: true });
			const name = "b".repeat(300);
			strictEqual(await reason(m, place, quoted(`data/${MOVED}/${name}`)), movedTo(place, name));
		}),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

const region = (anchor: string, lines: number): MutationRegion => ({ file: PATCH, anchor: `+${anchor}`, lines });
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	region("			if (isClosed(error)) throw error;", 2),
	region("		if (await tooLong(join(parent, name.slice(0, middle)), ask)) high = middle;", 2),
	region("	return (await tooLong(join(parent, start), ask)) &&", 1),
	region("export const isFolder = ", 8),
	region("	let high = parts.length;", 1),
	region("		const seen = await ask(", 6),
	region("			if (!(isClosed(error) || isTooLong(error))", 1),
	region("	const first = await firstUnseen(path, ask);", 5),
	region("		const part = isTooLong(error)", 3),
	region("		const closed = isClosed(error)", 3),
	region("		if (!isTooLong(error)) throw error;", 5),
	region("			const path = untilNul(text);", 1),
	region("		exists: (path) => pathExists(untilNul(path), ask)", 1),
	region("		if (read !== undefined && ", 5),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "nul-kept", pattern: /untilNul\((?:text|path)\)/g, replace: (found) => found.slice(9, -1) },
	{ name: "always-a-folder", pattern: /=> directory,/g, replace: () => "=> true," },
	{ name: "statement-dropped", pattern: /(?:if \(isClosed\(error\)\) throw error|if \(!isAbsent\(error\)\) throw error|await location\(file, ask\)|dir = read\.absent)(?=;)/g, replace: () => "void 0" },
	{ name: "names-dropped", pattern: /, relative\((?:part|closed), path\)/g, replace: () => "" },
	{ name: "part-undecided", pattern: /return parent;|\? parent : undefined/g, replace: (found) => found.startsWith("return") ? "return undefined;" : "? undefined : parent" },
	{ name: "wrong-half", pattern: /if \(await tooLong\(/g, replace: () => "if (!await tooLong(" },
	{ name: "half-kept", pattern: /low = middle \+ 1/g, replace: () => "low = middle + 2" },
];
