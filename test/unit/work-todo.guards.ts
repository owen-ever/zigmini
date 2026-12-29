import { deepStrictEqual, equal } from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultChecker } from "../../src/security-check.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules { readonly todo: typeof import("../../src/work-todo.ts"); readonly screens: typeof import("../../src/work-screens.ts") }
export const load = async (src: string): Promise<Modules> => ({ todo: await import(join(src, "work-todo.ts")), screens: await import(join(src, "work-screens.ts")) });

const checker = defaultChecker(), home = ["", "Users", "example"].join("/"), privacy = { checker, home };
const token = ["ghp", "A".repeat(36)].join("_");
type Task = readonly [text: string, status?: string];
const phases = (...lists: readonly (readonly [string, ...Task[]])[]) => ({ schema: "v2", ask: { text: "the user's request" },
	phases: lists.map(([name, ...tasks]) => ({ name, tasks: tasks.map(([content, status = "pending"]) => ({ content, status })) })) });
/** The lines as the engine writes them: type and customType first. */
const entry = (data: unknown) => `${JSON.stringify({ type: "custom", customType: "senpi.todo-state", data, id: "e", parentId: null, timestamp: "2026-01-01T00:00:00Z" })}\n`;
const other = (text: string) => `${JSON.stringify({ type: "message", id: "m", parentId: null, message: { role: "assistant", content: text } })}\n`;
const HEAD = `${JSON.stringify({ type: "session", id: "s" })}\n`;
async function inFile(run: (path: string) => Promise<void>) {
	const dir = mkdtempSync(join(tmpdir(), "work-todo-"));
	try { await run(join(dir, "session.jsonl")); } finally { rmSync(dir, { recursive: true }); }
}
const named = (data: unknown) => (data as { phases: { name: string }[] } | undefined)?.phases[0]?.name;

/** One work and the screens that look at it. */
function world(m: Modules, path: string) {
	const asked: string[] = [];
	const api = new m.todo.WorkTodoApi({ checker, home, work: (id) => { asked.push(id); return id === "w" ? { sessionPath: path } : null; }, envelope: (type, data, conv) => JSON.stringify({ type, conv, data }) });
	const screen = () => {
		const got: string[] = [];
		const it = { send: (text: string) => got.push(text), got, names: () => got.map((text) => { const { list } = JSON.parse(text).data; return list === null ? null : named(list); }) };
		return it;
	};
	return { api, asked, screen,
		say: (it: { send(text: string): unknown }, type: string, workId = "w") => api.message(it, { type, data: { workId } }),
		/** The engine wrote the list entry and then the result of its tool. */
		tool: (toolName = "todo", role = "toolResult") => api.onEvent("w", { type: "entry_appended", entry: { type: "message", message: { role, toolName } } } as Parameters<typeof api.onEvent>[1]),
		/** Every read that was asked for is over. Waiting must not read by itself, or a missed event would not be seen. */
		async over() { const { reads } = api as unknown as { reads: Map<string, Promise<void>> }; while (reads.size > 0) await Promise.all(reads.values()); } };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the list keeps its words, its order and its states, without the request it serves and without secrets", run({ todo }) {
		deepStrictEqual(todo.workTodoList(phases(["Read", ["Open the file", "completed"], ["Open the file", "abandoned"]], ["Write", ["  Two  words ", "in_progress"], ["Last"]], ["Later"]), privacy), { phases: [
			{ name: "Read", tasks: [{ text: "Open the file", status: "completed" }, { text: "Open the file", status: "abandoned" }] },
			{ name: "Write", tasks: [{ text: "  Two  words ", status: "in_progress" }, { text: "Last", status: "pending" }] },
			{ name: "Later", tasks: [] },
		] });
		deepStrictEqual(todo.workTodoList(phases([`In ${home}/a`, [`Use ${token}`]]), privacy), { phases: [{ name: "In ~/a", tasks: [{ text: "Use [redacted]", status: "pending" }] }] });
	} },
	{ name: "what is no list, or holds no task, is no list", run({ todo }) {
		const bad = [undefined, null, [], "x", {}, { phases: "x" }, { phases: [] }, phases(["Only a name"]), { phases: [null] }, { phases: [{ name: 1, tasks: [] }] }, { phases: [{ name: "a", tasks: "x" }] },
			{ phases: [{ name: "a", tasks: [null] }] }, { phases: [{ name: "a", tasks: [{ content: 1, status: "pending" }] }] }, phases(["a", ["b", "unheard of"]])];
		deepStrictEqual(bad.map((data) => todo.workTodoList(data, privacy)), bad.map(() => null));
	} },
	{ name: "the newest whole entry of the file is the list, not one inside another entry and not one that is still being written", run: ({ todo }) => inFile(async (path) => {
		deepStrictEqual(await todo.newestTodo(path), { end: 0 });
		writeFileSync(path, HEAD + other("no list"));
		deepStrictEqual(await todo.newestTodo(path), { end: (HEAD + other("no list")).length });
		const whole = HEAD + entry(phases(["one", ["t"]])) + entry(phases(["two", ["t"]])) + other("then") +
			`${JSON.stringify({ type: "compaction", kept: [JSON.parse(entry(phases(["inside", ["t"]])))], text: entry(phases(["quoted", ["t"]])) })}\n`;
		writeFileSync(path, whole + entry(phases(["half", ["t"]])).slice(0, -9));
		const found = await todo.newestTodo(path);
		deepStrictEqual([named(found.data), found.end], ["two", whole.length]);
		writeFileSync(path, whole + entry(phases(["half", ["t"]])));
		equal(named((await todo.newestTodo(path, found.end)).data), "half");
	}) },
	{ name: "a later search starts where the last one ended, and starts over in a shorter file", run: ({ todo }) => inFile(async (path) => {
		writeFileSync(path, HEAD + entry(phases(["one", ["t"]])));
		const { end } = await todo.newestTodo(path);
		deepStrictEqual(await todo.newestTodo(path, end), { end });
		appendFileSync(path, other("more"));
		deepStrictEqual(await todo.newestTodo(path, end), { end: end + other("more").length });
		appendFileSync(path, entry(phases(["two", ["t"]])));
		equal(named((await todo.newestTodo(path, end)).data), "two");
		writeFileSync(path, HEAD + entry(phases(["new", ["t"]])));
		equal(named((await todo.newestTodo(path, 10_000)).data), "new");
	}) },
	{ name: "an entry is found wherever the steps through a long file cut it", run: ({ todo }) => inFile(async (path) => {
		const mebibyte = 1024 * 1024, list = entry(phases(["far", ["t".repeat(100)]])), rest = (size: number) => other("x".repeat(size - other("").length));
		// The step ends inside the start of the entry, at its line break, and right before it.
		for (const inside of [0, 1, 2, 30, 57, 58, 59, list.length]) {
			writeFileSync(path, HEAD + other("before") + list + rest(mebibyte + inside - list.length));
			const found = await todo.newestTodo(path);
			deepStrictEqual([inside, named(found.data), found.end], [inside, "far", statSync(path).size]);
		}
		const long = entry(phases(["long", ["t".repeat(2.5 * mebibyte)]]));
		writeFileSync(path, HEAD + long + other("after"));
		equal(named((await todo.newestTodo(path)).data), "long");
	}) },
	{ name: "a screen gets the list when it opens the work and every change after that, and nothing else", run: (m) => inFile(async (path) => {
		writeFileSync(path, HEAD + entry(phases(["one", ["t"]])));
		const w = world(m, path), a = w.screen(), b = w.screen();
		deepStrictEqual([w.say(a, "work.todo.open"), w.say(a, "work.chat.open"), w.api.message(a, { type: "hello" })], [true, false, false]);
		await w.over();
		deepStrictEqual(JSON.parse(a.got[0]!), { type: "work.todo", conv: "work:w", data: { workId: "w", list: { phases: [{ name: "one", tasks: [{ text: "t", status: "pending" }] }] } } });
		w.say(b, "work.todo.open");
		await w.over();
		deepStrictEqual([a.names(), b.names()], [["one"], ["one"]], "a screen that comes later is no news for the first");
		appendFileSync(path, entry(phases(["two", ["t"]])));
		// Nothing else than the result of the list's own tool is a sign of a change.
		w.tool("bash");
		w.tool("todo", "assistant");
		w.api.onEvent("w", { type: "entry_appended", entry: { type: "custom" } } as Parameters<typeof w.api.onEvent>[1]);
		w.api.onEvent("w", { type: "message_end", entry: { type: "message", message: { role: "toolResult", toolName: "todo" } } } as unknown as Parameters<typeof w.api.onEvent>[1]);
		w.api.onEvent("w", { type: "entry_appended" } as Parameters<typeof w.api.onEvent>[1]);
		w.api.onEvent("w", { type: "entry_appended", entry: { type: "message", message: { role: "toolResult", toolName: 5 } } } as unknown as Parameters<typeof w.api.onEvent>[1]);
		await w.over();
		deepStrictEqual([a.names(), b.names()], [["one"], ["one"]]);
		w.tool();
		await w.over();
		w.tool();
		await w.over();
		deepStrictEqual([a.names(), b.names()], [["one", "two"], ["one", "two"]]);
		equal(w.say(a, "work.todo.close"), true);
		w.api.leave(b);
		appendFileSync(path, entry(phases(["three", ["t"]])));
		w.tool();
		await w.over();
		deepStrictEqual([a.names(), b.names()], [["one", "two"], ["one", "two"]]);
	}) },
	{ name: "a work stays shown until the last screen of it leaves, and only the screens that show it hear of it", run({ screens: { WorkScreens } }) {
		const screens = new WorkScreens(), [a, b] = [[], []].map((got: string[]) => ({ got, send: (text: string) => got.push(text) })) as [Heard, Heard];
		for (const [work, screen] of [["w", a], ["w", b], ["v", a]] as const) screens.show(work, screen);
		screens.leave(a, "w");
		screens.send("w", "one");
		deepStrictEqual([screens.works(), a.got, b.got], [["w", "v"], [], ["one"]]);
		screens.leave(b);
		deepStrictEqual([screens.shown("w"), screens.shown("v"), screens.works()], [false, true, ["v"]]);
	} },
	{ name: "only works on a screen are read, and a change whose event was missed is found with the next change of the works", run: (m) => inFile(async (path) => {
		writeFileSync(path, HEAD + other("no list"));
		const w = world(m, path), a = w.screen();
		w.tool();
		w.api.changed();
		w.say(a, "work.todo.open", "unknown");
		w.say(a, "work.todo.close");
		deepStrictEqual([w.api.message(a, { type: "work.todo.open" }), w.api.message(a, { type: "work.todo.open", data: { workId: 5 } })], [true, true]);
		await Promise.resolve();
		deepStrictEqual(w.asked, ["unknown", "", ""], "nothing was read for a work that nobody looks at");
		w.say(a, "work.todo.open");
		await w.over();
		appendFileSync(path, entry(phases(["one", ["t"]])));
		w.api.changed();
		await w.over();
		// Another file in the place of the first: its list counts, and none is none.
		writeFileSync(path, HEAD);
		w.api.changed();
		await w.over();
		deepStrictEqual(a.names(), [null, "one", null]);
	}) },
	{ name: "a list that was opened and left again before it was read is not sent", run: (m) => inFile(async (path) => {
		writeFileSync(path, HEAD + entry(phases(["one", ["t"]])));
		const w = world(m, path), a = w.screen(), b = w.screen();
		w.say(b, "work.todo.open");
		await w.over();
		w.say(a, "work.todo.open");
		w.say(a, "work.todo.close");
		await w.over();
		deepStrictEqual([a.names(), b.names()], [[], ["one"]]);
	}) },
];

interface Heard { readonly got: string[]; send(text: string): unknown }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-todo.ts", anchor: "export function workTodoList(" },
	{ file: "src/work-todo.ts", anchor: "async function lineAt(" },
	{ file: "src/work-todo.ts", anchor: "export async function newestTodo(" },
	{ file: "src/work-todo.ts", anchor: "message(screen: Screen, {" },
	{ file: "src/work-todo.ts", anchor: "onEvent(workId: string, {" },
	{ file: "src/work-todo.ts", anchor: "changed(): void {" },
	{ file: "src/work-todo.ts", anchor: "private read(workId: string" },
	{ file: "src/work-screens.ts", anchor: "leave(screen: Screen, workId?: string): void {" },
	{ file: "src/work-screens.ts", anchor: "send(workId: string, text: string, only?: Screen): void {" },
];
