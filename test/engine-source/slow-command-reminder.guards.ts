import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Engine 5.1.188 sends Claude Opus 5.6 a hidden message after a command of more than 15 seconds: split slow commands and run the parts at the
// same time (senpi#9393). The operator takes it (2026-12-24), but where heavy slots are in use the model first decides whether the command
// belongs in one. The gateway names its slot folder in ZGW_HEAVY_SLOTS_DIR; the user's switch is a file in it, read for every message.
const NAME = "slow-command-reminder";
const BUILTIN = "packages/coding-agent/src/core/extensions/builtin/index.ts";
const HOST_ENV = "packages/coding-agent/src/modes/rpc/host-daemon-env.ts";
const PATCH = patchFile("senpi", NAME);
const FOLDER = "ZGW_HEAVY_SLOTS_DIR";
const DISPATCH = "packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts";

type Handler = (event: object, ctx: object) => void;
interface Extension { readonly id: string; readonly factory: (pi: object) => void }
export interface Modules {
	readonly extensions: readonly Extension[];
	readonly released: readonly Extension[];
	readonly daemonEnvironment: (env: Record<string, string>) => Record<string, string | undefined>;
	/** Makes a session one of a registered agent. */
	readonly govern: (session: object, constraint: object) => void;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const [own, released] = [await importPlaced(source, [BUILTIN, HOST_ENV, DISPATCH]), await importPlaced(upstreamSource("senpi"), [BUILTIN])];
	return { extensions: own[BUILTIN]!.builtinExtensions as readonly Extension[], released: released[BUILTIN]!.builtinExtensions as readonly Extension[],
		daemonEnvironment: own[HOST_ENV]!.daemonEnvironment as Modules["daemonEnvironment"], govern: own[DISPATCH]!.requireExternalPermissionAuthority as Modules["govern"] };
}

/** The texts one session gets after commands of `seconds` each; `before` runs before each command. The commands are far enough apart for a message each. */
function texts(extensions: readonly Extension[], seconds: readonly number[], { before = () => {}, session = {}, model = "claude-opus-5-6" }:
	{ readonly before?: (index: number) => void; readonly session?: object; readonly model?: string } = {}): string[] {
	const sent: string[] = [];
	const clock = performance.now;
	const handlers = new Map<string, Handler>();
	extensions.find(({ id }) => id === NAME)?.factory({ on: (event: string, handler: Handler) => handlers.set(event, handler),
		sendMessage: (message: { readonly content: string }) => sent.push(message.content) });
	const ctx = { model: { id: model }, sessionManager: session };
	try {
		seconds.forEach((length, index) => {
			before(index);
			performance.now = () => index * 600_000;
			handlers.get("tool_execution_start")?.({ toolName: "bash", toolCallId: `call-${index}` }, ctx);
			performance.now = () => index * 600_000 + length * 1000;
			handlers.get("tool_execution_end")?.({ toolName: "bash", toolCallId: `call-${index}` }, ctx);
		});
	} finally {
		performance.now = clock;
	}
	return sent;
}

/** Runs with a slot folder named to the engine: its switch file holds `text`, or there is none (null). */
function withSlots<T>(text: string | null, run: (dir: string) => T): T {
	const root = mkdtempSync(join(tmpdir(), "zgw-engine-slots-"));
	const dir = join(root, "heavy-slots");
	const known = process.env[FOLDER];
	try {
		mkdirSync(dir);
		if (text !== null) writeFileSync(join(dir, ".switch"), text);
		process.env[FOLDER] = dir;
		return run(dir);
	} finally {
		if (known === undefined) delete process.env[FOLDER]; else process.env[FOLDER] = known;
		rmSync(root, { recursive: true, force: true });
	}
}

/** The heavy slot comes first, and the released advice to split whole test suites is gone. */
function heavyFirst(text: string | undefined): void {
	ok(text !== undefined, "no message was sent");
	const at = ["zigmini heavy check --", "zigmini heavy <test|build|mutation> --", "at the same time in one tool call"].map((part) => text.indexOf(part));
	ok(at.every((place) => place >= 0) && at[0]! < at[1]! && at[1]! < at[2]!, `order ${at.join(",")}`);
	ok(!text.includes("Split slow commands, such as test suites"), "it still tells the model to split test suites");
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "with heavy slots in use the message asks for the heavy slot before it speaks of splitting", run: ({ extensions }) => {
		for (const text of [null, "on\n"]) withSlots(text, () => heavyFirst(texts(extensions, [16])[0]));
	} },
	{ name: "the switch counts from the next message on", run: ({ extensions, released }) => withSlots("off\n", (dir) => {
		const [off, on, again] = texts(extensions, [16, 16, 16], { before: (index) => writeFileSync(join(dir, ".switch"), index === 1 ? "on\n" : "off\n") });
		heavyFirst(on);
		deepStrictEqual([off, again], texts(released, [16, 16]));
	}) },
	{ name: "a task host, which runs the sub-tasks, gets the slot folder", run: ({ daemonEnvironment }) =>
		strictEqual(daemonEnvironment({ [FOLDER]: "/slots", ZGW_KEEPER_DIR: "/keeper" })[FOLDER], "/slots") },
];

/** Holds on both engines. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "without heavy slots the released message is sent as it is", run: ({ extensions, released }) => {
		const plain = texts(released, [16]);
		strictEqual(plain.length, 1);
		withSlots("off\n", () => deepStrictEqual(texts(extensions, [16]), plain));
		withSlots(null, (dir) => { process.env[FOLDER] = join(dir, "missing"); deepStrictEqual(texts(extensions, [16]), plain); });
		withSlots(null, () => { delete process.env[FOLDER]; deepStrictEqual(texts(extensions, [16]), plain); });
	} },
	{ name: "a registered agent, which has no zigmini command, gets the released message", run: ({ extensions, released, govern }) => withSlots("on\n", () => {
		const session = {};
		govern(session, {});
		deepStrictEqual(texts(extensions, [16], { session }), texts(released, [16]));
	}) },
	{ name: "a quick command and another model get no message", run: ({ extensions }) => withSlots("on\n", () => {
		deepStrictEqual([texts(extensions, [14]), texts(extensions, [60], { model: "claude-sonnet-5-6" })], [[], []]);
	}) },
	{ name: "every built-in extension of the release is there, in the same order", run: ({ extensions, released }) =>
		deepStrictEqual(extensions.map(({ id }) => id), released.map(({ id }) => id)) },
];
export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const BEHAVIOR_GUARDS = GUARDS;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function heavySlotsInUse(session: object): boolean {", lines: 6 },
	{ file: PATCH, anchor: "+\t/^ZGW_HEAVY_SLOTS_DIR$/u,", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "folder-not-asked", pattern: /!dir \|\| !existsSync\(dir\) \|\| /g, replace: () => "!dir || " },
	{ name: "agent-not-asked", pattern: / \|\| restrictedExecutor\(session\) !== undefined/g, replace: () => "" },
	{ name: "missing-switch-is-off", pattern: /!existsSync\(file\) \|\|/g, replace: () => "existsSync(file) &&" },
	{ name: "switch-inverted", pattern: /!== "off"/g, replace: () => "=== \"off\"" },
	{ name: "name-changed", pattern: /ZGW_HEAVY_SLOTS_DIR\$/g, replace: () => "ZGW_HEAVY_SLOT_DIR$" },
];
