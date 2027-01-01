#!/usr/bin/env bun
/**
 * Starts an installed engine as a new computer would and calls its standard tools once each, before anybody gets that engine. The home is empty,
 * and PATH has the engine, Bun and the folders of the system only. A made-up model in this process asks for the tools, so no request costs anything.
 *
 *   bun host/omo-check/source/trial.ts <engine folder> <empty folder> <report.json> [--python <folder>] [--path <folder>]
 *
 * --python   a folder with a Python of 3.10 or later: then the engine has to offer it. Without it the only Python is one that says 3.9.6.
 * --path     another folder behind the others on PATH, such as the one of Windows with the launcher py.exe.
 *
 * The build runs it on every engine (build.ts). Bugs 1002 to 1007 were all of one kind: the engine took for granted what the computers of
 * developers have, and nobody saw it, because every check ran on such a computer.
 *
 * Not called: web search, library documentation and the code search on GitHub, whose services may be down while the engine is fine, and the
 * pictures and answers that need an account.
 */
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const windows = process.platform === "win32";

export interface Call {
	readonly id: string;
	readonly tool: string;
	readonly args: Readonly<Record<string, unknown>>;
	readonly wants: RegExp;
}
export interface Answer { readonly id: string; readonly text?: string; readonly error?: string; readonly ms?: number }
export interface Report {
	readonly answers: readonly Answer[];
	/** The languages of the eval tool, as the model is told. */
	readonly languages: readonly string[];
	readonly failed?: string;
}

interface SkillScript { readonly skill: string; readonly script: string; readonly args: string; readonly wants: RegExp }
const SKILL_SCRIPTS: readonly SkillScript[] = [
	{ skill: "browser", script: "scripts/browser-doctor.mjs", args: "--json", wants: /"state"/ },
	{ skill: "ulw-plan", script: "scripts/scaffold-plan.mjs", args: "", wants: /slug/i },
	{ skill: "ulw-research", script: "scripts/report-tools.mjs", args: "--help", wants: /fact/ },
	{ skill: "visual-qa", script: "scripts/visual-qa.mjs", args: "--help", wants: /image-diff/ },
];

/** The program with which the documents of a skill start `script`. A document that starts it in two ways, or not at all, is an error. */
export function documentedProgram(documents: readonly string[], script: string): string {
	const command = new RegExp(`([\\w./-]+)[ \\t]+"(?:\\$SKILL_DIR|<skill-root>|<skill>)/${script.replaceAll(".", "\\.")}"`, "g");
	const programs = new Set(documents.flatMap((text) => [...text.matchAll(command)].map((match) => match[1]!)));
	if (programs.size !== 1) throw new Error(`engine_trial_skill_command:${script}:${[...programs].join(",") || "none"}`);
	return [...programs][0]!;
}

function skillCommand(engine: string, { skill, script, args }: SkillScript): string {
	const folder = join(engine, "node_modules/omo-ai/plugin/skills", skill);
	const documents = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".md")).map((path) => readFileSync(join(folder, path), "utf8"));
	return `${documentedProgram(documents, script)} "${join(folder, script).replaceAll("\\", "/")}" ${args}`;
}

const cell = (code: string) => ({ language: "js", summary: "trial", code: `const call = async (name, args) => { const answer = await tool[name](args); print((answer.hasError ? "HAS_ERROR " : "") + answer.text); };\n${code}` });
const inCell = (id: string, name: string, args: object, wants: RegExp): Call => ({ id, tool: "eval", args: cell(`await call(${JSON.stringify(name)}, ${JSON.stringify(args)});`), wants });

/** Every call of a trial, in order. `page` is an address that answers with a page. */
export function trialCalls(engine: string, folder: string, page: string, python: boolean): Call[] {
	const shell = (id: string, command: string, wants: RegExp) => inCell(id, "bash", { command }, wants);
	const shape = { pattern: "console.log($A)", language: "javascript", paths: ["."] };
	return [
		{ id: "write, and the comment checker", tool: "write", args: { path: "made.js", content: "// This function adds two numbers together\n// It returns the sum of the two numbers\nexport function add(a, b) {\n  return a + b;\n}\n" },
			wants: /^Successfully wrote[\s\S]*comment-checker found issues/ },
		{ id: "edit", tool: "edit", args: { path: "made.js", edits: [{ oldText: "return a + b;", newText: "return b + a;" }] }, wants: /^Successfully replaced 1 block/ },
		{ id: "read", tool: "read", args: { path: "notes.txt" }, wants: /needle in the text/ },
		{ id: "read a picture", tool: "read", args: { path: "dot.png" }, wants: /image\/png/ },
		{ id: "eval js", tool: "eval", args: cell("print(6 * 7, process.versions.bun);"), wants: /^42 \d/ },
		...(python ? [{ id: "eval py", tool: "eval", args: { language: "py", summary: "trial", code: "import sys\nprint(6 * 7, sys.version_info[:2] >= (3, 10))" }, wants: /^42 True/ }] : []),
		inCell("grep", "grep", { pattern: "needle", path: "." }, /notes\.txt\n2: needle in the text/),
		inCell("grep that needs ripgrep", "grep", { pattern: "needle(?= in)", path: "." }, /notes\.txt\n2: needle in the text/),
		inCell("glob with a folder", "glob", { pattern: "sub/**/*.md" }, /^(?=[\s\S]*sub\/b\.md)(?=[\s\S]*sub\/deep\/c\.md)(?![\s\S]*top\.md)/),
		shell("bash, and a computer without Node.js", "echo hi; command -v node || echo without node", /^hi\nwithout node/),
		{ id: "bash in the background", tool: "eval", args: cell(`const started = await tool.bash({ command: "echo ready", run_in_background: true }), id = /bash_\\d+/.exec(started.text)[0];
let text = started.text;
for (let left = 100; left > 0 && !/exit_code: 0/.test(text); left--) { await Bun.sleep(100); text += (await tool.bash_output({ bash_id: id })).text; }
print(text);`), wants: /ready[\s\S]*exit_code: 0/ },
		...(windows ? [inCell("powershell", "powershell", { command: "Write-Output (6 * 7)" }, /^42/)] : []),
		inCell("monitor", "monitor", { description: "trial", command: "echo READY", filter: "^READY$" }, /^Monitor started/),
		// Two at once: the first calls of a new computer share one download (bug 1004).
		{ id: "ast-grep, first calls at once", tool: "eval", args: cell(`await Promise.all([1, 2].map(() => call("mcp__ast_grep_search", ${JSON.stringify(shape)})));`), wants: /^\{[\s\S]*"ok":true[\s\S]*hello\.js[\s\S]*\{[\s\S]*"ok":true[\s\S]*hello\.js/ },
		inCell("language server", "lsp_diagnostics", { filePath: "bad.ts" }, /NOT INSTALLED/),
		{ id: "webfetch", tool: "webfetch", args: { url: page }, wants: /a page for the trial/ },
		{ id: "memory", tool: "memory", args: { command: "create", reason: "trial", file_path: "notes/trial.md", description: "trial", file_text: "hello", source: "agent" },
			// The memory is a Git repository, and a new Windows PC has no Git.
			wants: windows ? /committed locally|^Git is required for memory storage/ : /committed locally/ },
		{ id: "todo", tool: "todo", args: { op: "init", items: ["one", "two"] }, wants: /0\/2 DONE/ },
		{ id: "tool search", tool: "tool_search", args: { query: "search code by syntax" }, wants: /mcp__ast_grep_search/ },
		inCell("thread list", "thread_list", {}, /"kind":"ok"/),
		inCell("schedule list", "schedule_prompt", { action: "list" }, /^No scheduled jobs/),
		{ id: "completion", tool: "eval", args: cell('print(await completion("Say OK"));'), wants: /^OK/ },
		{ id: "sub task without an account", tool: "task", args: { prompt: "Say OK.", task_summary: "trial", category: "quick", run_in_background: false }, wants: /has no usable model/ },
		{ id: "question", tool: "ask_user_question", args: { questions: [{ header: "trial", question: "Trial?", multiSelect: false, options: [{ label: "a" }, { label: "b" }] }], waitForAnswer: false }, wants: /^Question accepted/ },
		...SKILL_SCRIPTS.map((one) => shell(`skill ${one.skill}`, skillCommand(engine, one), one.wants)),
		// uv stands where its installer puts it, which is not on PATH, and notes which Python it is told to install for (bug 1007).
		...(windows ? [] : [shell("data preparation", `bash "${join(engine, "node_modules/omo-ai/plugin/skills/data-scientist/scripts/ensure-py-deps.sh")}" 2>&1 && cat "${join(folder, "uv-python.txt")}"`,
			/\/py-cp\d+\n\/[^\n]*python[\d.]*\s*$/)]),
	];
}

/** Why an engine is not one to give to anybody. Empty when every tool answered as it should. */
export function trialProblems(calls: readonly Call[], { answers, languages, failed }: Report, python: boolean): string[] {
	const problems = failed === undefined ? [] : [`engine_trial_stopped: ${failed}`];
	for (const { id, wants } of calls) {
		const answer = answers.find((one) => one.id === id), said = answer?.error ?? answer?.text ?? "no answer";
		if (answer?.text === undefined || !wants.test(answer.text)) problems.push(`engine_trial_tool: ${id}: ${said.slice(0, 300).replaceAll("\n", " / ")}`);
	}
	if (!languages.includes("js")) problems.push(`engine_trial_languages: js is not offered (${languages.join(", ")})`);
	if (languages.includes("py") !== python) problems.push(`engine_trial_languages: py is ${python ? "not offered, although there is a usable Python" : "offered, although there is no usable Python"}`);
	return problems;
}

const PICTURE = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC";
function writeProject(project: string): void {
	mkdirSync(join(project, "sub/deep"), { recursive: true });
	const files = { "hello.js": "export function hello(name) {\n  console.log('hello ' + name);\n}\n", "notes.txt": "first line\nneedle in the text\nlast line\n",
		"bad.ts": "export const count: number = 'text';\n", "top.md": "needle\n", "sub/b.md": "needle\n", "sub/deep/c.md": "needle\n" };
	for (const [path, text] of Object.entries(files)) writeFileSync(join(project, path), text);
	writeFileSync(join(project, "dot.png"), Buffer.from(PICTURE, "base64"));
}

function program(path: string, script: string): void {
	writeFileSync(path, `#!/bin/sh\n${script}\n`);
	chmodSync(path, 0o755);
}

/** The environment of a new computer below `folder`. Nothing of the caller's reaches the engine. */
function newComputer(engine: string, folder: string, python: string | undefined, more: string | undefined): Record<string, string> {
	const home = join(folder, "home"), bin = join(folder, "bin"), system = process.env.SystemRoot ?? "";
	for (const name of ["home/.local/bin", "bin", "tmp", "sessions"]) mkdirSync(join(folder, name), { recursive: true });
	if (windows) copyFileSync(process.execPath, join(bin, "bun.exe"));
	else {
		symlinkSync(realpathSync(process.execPath), join(bin, "bun"));
		if (python === undefined) program(join(bin, "python3"), '[ "$1" = --version ] && { echo "Python 3.9.6"; exit 0; }\nexec /usr/bin/python3 "$@"');
		program(join(home, ".local/bin/uv"), `while [ $# -gt 0 ]; do
  case "$1" in
    --python) echo "$2" > "${join(folder, "uv-python.txt")}" ;;
    --target) for name in polars pyarrow; do mkdir -p "$2/$name"; echo > "$2/$name/__init__.py"; done ;;
  esac
  shift
done`);
	}
	const modules = join(engine, "node_modules");
	const path = [python, join(modules, ".bin"), join(modules, "omo-ai/node_modules/.bin"), bin,
		...(windows ? [join(system, "System32"), join(system, "System32/WindowsPowerShell/v1.0")] : ["/usr/bin", "/bin", "/usr/sbin", "/sbin"]), more];
	return {
		HOME: home, TMPDIR: join(folder, "tmp"), LANG: "en_US.UTF-8", SHELL: "/bin/sh", BUN_INSTALL: join(folder, "bun"), DO_NOT_TRACK: "1", OMO_DISABLE_TELEMETRY: "1",
		OMO_HOME: join(home, ".omo"), OMO_MEMORY_HOME: join(home, ".omo/memory"), ZIGMINI_HOME: join(folder, "zigmini"), ZGW_HOME: join(folder, "zigmini"), ZGW_PORT: "1",
		PATH: path.filter((one) => one !== undefined).join(delimiter),
		...(windows ? { USERPROFILE: home, APPDATA: join(home, "AppData/Roaming"), LOCALAPPDATA: join(home, "AppData/Local"), TEMP: join(folder, "tmp"), TMP: join(folder, "tmp"),
			SystemRoot: system, SystemDrive: process.env.SystemDrive ?? "", ComSpec: process.env.ComSpec ?? "", PATHEXT: ".COM;.EXE;.BAT;.CMD" } : {}),
	};
}

interface Tool { readonly function: { readonly name: string; readonly parameters?: { readonly properties?: { readonly language?: Readonly<Record<string, unknown>> } } } }
interface Message { readonly role: string; readonly content?: string | readonly { readonly type: string; readonly text?: string }[] }
const textOf = ({ content }: Message): string => typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? `[${part.type}]`).join("\n");
const ASK = "ENGINE_TRIAL_CALL ";

/** A model that asks for the call named in the last message of the person, and ends the turn when it has the answer. */
function madeUpModel(calls: () => readonly Call[], answered: (id: string, text: string) => void, tools: (list: readonly Tool[]) => void) {
	const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: "trial", object: "chat.completion.chunk", created: 0, model: "trial", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
	const stream = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	return Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 0, async fetch(request) {
		const { pathname } = new URL(request.url);
		if (pathname === "/page") return new Response("<html><body><h1>a page for the trial</h1></body></html>", { headers: { "content-type": "text/html" } });
		if (pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "trial" }] });
		if (!pathname.endsWith("/chat/completions")) return new Response("", { status: 404 });
		const { messages, tools: list } = await request.json() as { messages: Message[]; tools?: Tool[] };
		const at = messages.map((message) => message.role === "user" && textOf(message).includes(ASK)).lastIndexOf(true);
		const id = at < 0 ? undefined : textOf(messages[at]!).split(ASK).at(-1)!.split("\n")[0]!.trim(), call = calls().find((one) => one.id === id);
		if (call === undefined) return stream(chunk({ role: "assistant", content: "OK" }, null) + chunk({}, "stop"));
		tools(list ?? []);
		const results = messages.slice(at + 1).filter((message) => message.role === "tool");
		if (results.length === 0) {
			const asked = { index: 0, id: `call_${messages.length}`, type: "function", function: { name: call.tool, arguments: JSON.stringify(call.args) } };
			return stream(chunk({ role: "assistant", tool_calls: [asked] }, null) + chunk({}, "tool_calls"));
		}
		answered(call.id, results.map(textOf).join("\n"));
		return stream(chunk({ role: "assistant", content: "done" }, null) + chunk({}, "stop"));
	} });
}

async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
	const late = Promise.withResolvers<never>(), timer = setTimeout(() => late.reject(new Error(`${what}: no answer in ${ms} ms`)), ms);
	try {
		return await Promise.race([promise, late.promise]);
	} finally {
		clearTimeout(timer);
	}
}

interface Frame { readonly type: string; readonly id?: string; readonly success?: boolean; readonly data?: Record<string, unknown>; readonly command?: string; readonly error?: string }
interface Socket { write(text: string): void; on(event: "data", listener: (data: Buffer) => void): void; destroy(): void }

/** Runs the calls on the engine in `engine` and returns what it answered. `folder` must be empty. */
export async function runTrial(engine: string, folder: string, { python, path }: { readonly python?: string; readonly path?: string } = {}): Promise<{ readonly calls: readonly Call[]; readonly report: Report }> {
	if (existsSync(folder) && readdirSync(folder).length > 0) throw new Error("engine_trial_folder_not_empty");
	const env = newComputer(engine, folder, python, path), agent = join(env.OMO_HOME!, "agent"), project = join(folder, "project"), sessions = join(folder, "sessions");
	console.log(`ENGINE_TRIAL home ${env.HOME} zigmini ${env.ZIGMINI_HOME} port ${env.ZGW_PORT} bun ${env.BUN_INSTALL}`);
	writeProject(project);
	let calls: Call[] = [], languages: string[] = [];
	const waiting = new Map<string, (text: string) => void>(), answers: Answer[] = [];
	const model = madeUpModel(() => calls, (id, text) => waiting.get(id)?.(text), (list) => {
		const shown = JSON.stringify({ ...list.find((one) => one.function.name === "eval")?.function.parameters?.properties?.language, description: "" });
		languages = ["js", "py", "rb", "jl"].filter((name) => shown.includes(`"${name}"`));
	});
	calls = trialCalls(engine, folder, `http://127.0.0.1:${model.port}/page`, python !== undefined);
	mkdirSync(agent, { recursive: true });
	const settings = { "models.json": { providers: { trial: { baseUrl: `http://127.0.0.1:${model.port}/v1`, api: "openai-completions", apiKey: "none", models: [{ id: "trial", reasoning: false, input: ["text", "image"] }] } } },
		"settings.json": { defaultProvider: "trial", defaultModel: "trial", permissionPreset: "full-access" }, "auth.json": { trial: { type: "api_key", key: "none" } } };
	for (const [name, value] of Object.entries(settings)) writeFileSync(join(agent, name), JSON.stringify(value));
	const address = join(folder, "rpc.sock");
	const child = Bun.spawn([process.execPath, join(engine, "node_modules/omo-ai/bin/omo.js"), "--mode", "rpc", "--listen", `unix://${address}`, "--session-dir", sessions],
		{ cwd: folder, env: { ...env, OMO_CODING_AGENT_DIR: agent, SENPI_CODING_AGENT_DIR: agent }, stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
	let socket: Socket | undefined, failed: string | undefined;
	try {
		const listening = Promise.withResolvers<void>();
		let said = "";
		// Read to the end: an engine that writes into a full pipe stands still.
		const read = async (stream: ReadableStream<Uint8Array>) => {
			for await (const part of stream) if ((said += new TextDecoder().decode(part)).includes("rpc listening on")) listening.resolve();
		};
		void read(child.stdout);
		void read(child.stderr);
		void child.exited.then((code) => listening.reject(new Error(`the engine ended with ${code}: ${said.slice(-1500)}`)));
		await within(listening.promise, 60_000, "start");
		const senpi = join(engine, "node_modules/@code-yeongyu/senpi"), entry = (JSON.parse(readFileSync(join(senpi, "package.json"), "utf8")) as { exports: Record<string, string | { import: string }> }).exports["./rpc-protocol"]!;
		const { connectAuthenticatedRpcSocket } = await import(pathToFileURL(join(senpi, typeof entry === "string" ? entry : entry.import)).href) as
			{ connectAuthenticatedRpcSocket: (path: string, signal: undefined, options: { keyRoot: string }) => Promise<{ socket: Socket }> };
		const connection = (await within(connectAuthenticatedRpcSocket(address, undefined, { keyRoot: agent }), 60_000, "connect")).socket;
		socket = connection;
		const pending = new Map<string, { resolve: (data: Record<string, unknown>) => void; reject: (error: Error) => void }>();
		let rest = "";
		connection.on("data", (data) => {
			const lines = (rest += data.toString()).split("\n");
			rest = lines.pop()!;
			for (const line of lines) {
				const frame = JSON.parse(line) as Frame, asked = frame.type === "response" ? pending.get(frame.id ?? "") : undefined;
				if (asked === undefined) continue;
				pending.delete(frame.id!);
				if (frame.success === true) asked.resolve(frame.data ?? {});
				else asked.reject(new Error(`${frame.command}: ${frame.error}`));
			}
		});
		const command = (type: string, parameters: object) => within(new Promise<Record<string, unknown>>((resolveIt, reject) => {
			const id = `trial-${type}-${Math.random().toString(36).slice(2)}`;
			pending.set(id, { resolve: resolveIt, reject });
			connection.write(`${JSON.stringify({ id, type, ...parameters })}\n`);
		}), 120_000, type);
		const { sessionId } = await command("open_session", { sessionPath: join(sessions, "trial.jsonl"), cwd: project, permissionPreset: "full-access", kind: "interactive", promptSurface: "app",
			retain_on_disconnect: true, provider: "trial", modelId: "trial", context: { zgw_role: "main" } });
		for (const { id } of calls) {
			const from = performance.now(), answer = Promise.withResolvers<string>();
			waiting.set(id, answer.resolve);
			try {
				// The engine also starts turns of its own here, for the monitor and for the command in the background. Then this message follows that turn.
				await command("prompt", { sessionId, message: `${ASK}${id}`, streamingBehavior: "followUp" });
				const text = await within(answer.promise, 120_000, id);
				answers.push({ id, text, ms: Math.round(performance.now() - from) });
			} catch (error) {
				answers.push({ id, error: error instanceof Error ? error.message : String(error) });
				await command("abort", { sessionId });
			}
		}
	} catch (error) {
		failed = error instanceof Error ? error.message : String(error);
	} finally {
		socket?.destroy();
		// On Windows a signal ends only the engine itself, not the servers it started.
		if (windows) Bun.spawnSync([join(process.env.SystemRoot ?? "", "System32/taskkill.exe"), "/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
		else child.kill("SIGTERM");
		await within(child.exited, 15_000, "stop").catch(() => child.kill("SIGKILL"));
		await model.stop(true);
	}
	return { calls, report: { answers, languages, ...(failed === undefined ? {} : { failed }) } };
}

if (import.meta.main) {
	const { positionals, values } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: { python: { type: "string" }, path: { type: "string" } } });
	const [engine, folder, file] = positionals.map((path) => resolve(path));
	if (engine === undefined || folder === undefined || file === undefined) throw new Error("usage: trial.ts <engine folder> <empty folder> <report.json> [--python <folder>] [--path <folder>]");
	const { calls, report } = await runTrial(engine, folder, values);
	const problems = trialProblems(calls, report, values.python !== undefined);
	const places = [[join(folder, "home"), "<home>"], [folder, "<folder>"], [engine, "<engine>"]] as const;
	writeFileSync(file, `${places.reduce((text, [path, name]) => text.replaceAll(JSON.stringify(path).slice(1, -1), name), JSON.stringify({ problems, ...report }, null, 2))}\n`);
	// The conversation of a session is never thrown away, not even this one.
	cpSync(join(folder, "sessions"), `${file}.sessions`, { recursive: true });
	for (const problem of problems) console.error(problem);
	console.log(`ENGINE_TRIAL_RESULT ${calls.length - problems.filter((one) => one.startsWith("engine_trial_tool")).length}/${calls.length} tools, languages ${report.languages.join(" ")}`);
	process.exit(problems.length === 0 ? 0 : 1);
}
