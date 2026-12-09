/**
 * Agent isolation todo 10 (plan BC3/BC5, GAP-2/GAP-6): the scope halves of the restricted LSP and AST launch of a registered agent
 * (host/omo-bridge/agent-control.ts). The tool fences themselves (network targets, MCP servers, terminal handles, threads, models,
 * child authority) are enforced in the engine patches (host/omo-check/patches/omo-5.1.79-agent-isolation-t*.patch); the gateway keeps
 * no second copy of them.
 */
import { createHash } from "node:crypto";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AgentContentError, AgentContentFiles, type ContentVersion } from "../../src/agent/file-core.ts";

/**
 * Agent isolation todo 10 (plan BC3/BC5, GAP-2/GAP-6): the LSP and AST tools of a registered agent. Each call runs in its own restricted
 * launch (host/omo-bridge/agent-execution.ts createCodeRunner) over a descriptor copy of the agent's knowledge folder, the approved
 * project root. These are the scope halves of that launch: the call's paths moved into the copy (codeCallArgs), every path or file URI a
 * result names moved back or withheld (scopeCodeResult), and the files the call changed in the copy (codeChanges), which the agent's
 * write boundary then admits all or none.
 */
export type CodeKind = "lsp" | "ast";
/** The tool names of each kind as the engine's runtime serves them (the LSP daemon's tool names, the ast-grep server's tools). */
export const CODE_TOOLS: Readonly<Record<CodeKind, readonly string[]>> = {
	lsp: ["diagnostics", "goto_definition", "find_references", "symbols", "prepare_rename", "rename"],
	ast: ["search", "rewrite", "scan"],
};
/** The calls whose changes are published (the catalog's local_write rows lsp_rename and mcp__ast_grep_rewrite); every other call is read only. */
export const codeWrites = (kind: CodeKind, tool: string) => (kind === "lsp" && tool === "rename") || (kind === "ast" && tool === "rewrite");
export const OUTSIDE_SCOPE = "[outside-scope]";

export class CodeScopeError extends Error {
	constructor(readonly reason: string) { super(reason); }
}

const insidePath = (root: string, path: string) => {
	const part = relative(root, path);
	return part === "" || (!isAbsolute(part) && part !== ".." && !part.startsWith(`..${sep}`));
};

/**
 * The knowledge path a call names, moved into the copy. `~` is the agent's runtime home as the native tools expand it; a relative
 * path is relative to `base` (the knowledge folder, or the call's mapped working folder). A path outside the knowledge folder, empty
 * or with a NUL byte is refused before anything runs.
 */
function intoCopy(raw: unknown, base: string, scope: { readonly knowledge: string; readonly copy: string; readonly home: string }): string {
	if (typeof raw !== "string" || raw === "" || raw.includes("\0")) throw new CodeScopeError("agent_code_path_invalid");
	const lexical = resolve(base, raw.replace(/^~(?=\/|$)/, scope.home));
	if (!insidePath(scope.knowledge, lexical)) throw new CodeScopeError("agent_path_outside_knowledge");
	return join(scope.copy, relative(scope.knowledge, lexical));
}

/**
 * The arguments of one LSP or AST call with every path moved from the knowledge folder into its copy. LSP: `filePath`. AST: `workdir`
 * (default: the knowledge folder), every entry of `paths` (relative to the working folder) and a scan's `ruleFile`. Any path outside the
 * knowledge folder refuses the whole call; an unknown tool is refused too.
 */
export function codeCallArgs(kind: CodeKind, tool: string, args: Record<string, unknown>,
	scope: { readonly knowledge: string; readonly copy: string; readonly home: string }): Record<string, unknown> {
	if (!CODE_TOOLS[kind]?.includes(tool)) throw new CodeScopeError("agent_code_tool_unknown");
	if (kind === "lsp") return { ...args, filePath: intoCopy(args.filePath, scope.knowledge, scope) };
	const workdir = args.workdir === undefined ? scope.copy : intoCopy(args.workdir, scope.knowledge, scope);
	const knowledgeWorkdir = join(scope.knowledge, relative(scope.copy, workdir));
	const out: Record<string, unknown> = { ...args, workdir };
	if (args.paths !== undefined) {
		if (!Array.isArray(args.paths)) throw new CodeScopeError("agent_code_path_invalid");
		out.paths = args.paths.map((path) => intoCopy(path, knowledgeWorkdir, scope));
	}
	if (args.ruleFile !== undefined) out.ruleFile = intoCopy(args.ruleFile, knowledgeWorkdir, scope);
	return out;
}

/** An absolute path in text: not after a word, a dot, a slash, a colon, `~`, `-` or `<`, up to a space, a quote, a bracket or a colon. */
const ABSOLUTE_PATH = /(?<![\w.~/:<-])\/[^\s"'`<>()[\]{},;:]+/g;
const FILE_URI = /file:\/\/[^\s"'`<>()[\]{},;]+/g;

/**
 * A result of the launch as the model may see it: every path and file URI of the copy names the knowledge folder instead, and every
 * other absolute path or file URI (a system file, the runtime, a target the sandbox refused) is withheld as OUTSIDE_SCOPE and counted.
 * A text part that holds JSON (the ast-grep server's payload) is mapped value by value, and object keys (an LSP workspace edit is keyed
 * by file URI) are mapped like text. Nothing else of the result changes.
 */
export function scopeCodeResult<T>(result: T, scope: { readonly knowledge: string; readonly copy: string }): { readonly result: T; readonly withheld: number } {
	let withheld = 0;
	const forms: [string, string][] = [[pathToFileURL(scope.copy).href, pathToFileURL(scope.knowledge).href], [scope.copy, scope.knowledge]];
	if (scope.copy.startsWith("/private/")) forms.push([scope.copy.slice("/private".length), scope.knowledge]);
	const text = (value: string): string => {
		let out = value;
		for (const [from, to] of forms) out = out.split(from).join(to);
		out = out.replace(FILE_URI, (uri) => {
			let path: string;
			try { path = fileURLToPath(uri); } catch { withheld++; return `file://${OUTSIDE_SCOPE}`; }
			if (insidePath(scope.knowledge, path)) return uri;
			withheld++;
			return `file://${OUTSIDE_SCOPE}`;
		});
		return out.replace(ABSOLUTE_PATH, (path) => {
			if (path === "/" || insidePath(scope.knowledge, path)) return path;
			withheld++;
			return OUTSIDE_SCOPE;
		});
	};
	const walk = (value: unknown): unknown => {
		if (typeof value === "string") {
			const trimmed = value.trim();
			if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
				try { return JSON.stringify(walk(JSON.parse(value))); } catch { /* not JSON: mapped as text */ }
			}
			return text(value);
		}
		if (Array.isArray(value)) return value.map(walk);
		if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [text(key), walk(item)]));
		return value;
	};
	return { result: walk(result) as T, withheld };
}

/** One file of the copy, by its path relative to the copy and the sha256 of its bytes; a link or special entry has the digest null. */
export type CodeSnapshot = ReadonlyMap<string, string | null>;
export interface CodeChange { readonly path: string; readonly kind: "changed" | "created" | "deleted" | "special" }

/** What a launch changed in its copy: every path whose digest differs, appeared or disappeared, in path order. */
export function codeChanges(before: CodeSnapshot, after: CodeSnapshot): CodeChange[] {
	const out: CodeChange[] = [];
	for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
		const was = before.get(path), now = after.get(path);
		if (!after.has(path)) out.push({ path, kind: "deleted" });
		else if (now === null) out.push({ path, kind: "special" });
		else if (!before.has(path)) out.push({ path, kind: "created" });
		else if (was !== now) out.push({ path, kind: "changed" });
	}
	return out;
}

/** A code server sees descriptor copies, never the live knowledge tree. Publication uses the same SDK file queues as native edits. */
export interface CodeProjectDeps {
	readonly knowledge: string;
	readonly check: (path: string, write: boolean, bytes?: Uint8Array) => void;
	readonly queue: <T>(path: string, action: () => Promise<T>) => Promise<T>;
	/**
	 * Todo 22 (D10): fills the copy by another rule than "the whole knowledge folder" (a collaboration peer request: agent-control.ts
	 * peerScanCopy). The launch's baseline is then taken from that copy.
	 */
	readonly fill?: (into: string) => void;
}
type CodeFile = { readonly bytes: Buffer; readonly identity: ContentVersion };
const CODE_LIMITS = { files: 4096, bytes: 64 * 1024 * 1024 } as const;
const codeDigest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sameVersion = (a: ContentVersion, b: ContentVersion) =>
	a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs && a.ancestry === b.ancestry;

function codeFiles(root: string, check: (path: string) => void): Map<string, CodeFile> {
	const files = new Map<string, CodeFile>();
	let bytes = 0;
	using core = new AgentContentFiles(root);
	const walk = (parts: readonly string[]) => {
		for (const entry of core.list(parts)) {
			// Knowledge ownership metadata is neither project input nor a tool output.
			if (parts.length === 0 && [".lock", ".lock.claim", ".file-trash", ".trash"].includes(entry.name)) continue;
			const next = [...parts, entry.name], path = join(root, ...next);
			check(path);
			if (entry.kind === "directory") { walk(next); continue; }
			if (entry.kind !== "file" || entry.nlink !== 1n) throw new CodeScopeError("agent_code_not_regular");
			const file = core.readWithIdentity(next);
			bytes += file.bytes.byteLength;
			if (files.size >= CODE_LIMITS.files || bytes > CODE_LIMITS.bytes) throw new CodeScopeError("agent_code_project_limit");
			files.set(next.join("/"), file);
		}
	};
	check(root);
	walk([]);
	return files;
}

export class CodeProject {
	private before: ReadonlyMap<string, CodeFile> | undefined;
	constructor(private readonly deps: CodeProjectDeps) {}

	copy(into: string): void {
		if (this.deps.fill) {
			this.deps.fill(into);
			this.before = codeFiles(into, () => {});
			return;
		}
		const files = codeFiles(this.deps.knowledge, path => this.deps.check(path, false));
		using target = new AgentContentFiles(into);
		for (const [path, file] of files) {
			target.write({ segments: path.split("/"), bytes: file.bytes, beforeMutation: () => this.deps.check(join(this.deps.knowledge, path), false) });
		}
		this.before = files;
	}

	async apply(from: string, write: boolean): Promise<string[]> {
		const before = this.before;
		if (before === undefined) throw new CodeScopeError("agent_code_copy_missing");
		this.deps.check(this.deps.knowledge, false);
		const after = codeFiles(from, () => {});
		const changes = codeChanges(new Map([...before].map(([path, file]) => [path, codeDigest(file.bytes)])),
			new Map([...after].map(([path, file]) => [path, codeDigest(file.bytes)])));
		if (!write && changes.length > 0) throw new CodeScopeError("agent_code_readonly_changed");
		// Symbol rename and AST text rewrites change existing files. Resource create/delete is never silently approximated.
		if (changes.some(change => change.kind !== "changed")) throw new CodeScopeError("agent_code_resource_operation");
		// Only changed files remain (in path order), so each one is in both snapshots.
		const targets = changes.map(change => ({ path: change.path, old: before.get(change.path)!, next: after.get(change.path)! }));
		const lock = (index: number): Promise<string[]> => {
			const target = targets[index];
			if (target !== undefined) return this.deps.queue(join(this.deps.knowledge, target.path), () => lock(index + 1));
			using core = new AgentContentFiles(this.deps.knowledge);
			const remaining = new Set(targets);
			const admitAll = () => {
				this.deps.check(this.deps.knowledge, false);
				for (const { path, old, next } of remaining) {
					this.deps.check(join(this.deps.knowledge, path), true, next.bytes);
					if (!sameVersion(old.identity, core.readWithIdentity(path.split("/")).identity)) throw new AgentContentError("file_changed", 409);
				}
			};
			// All targets, current authority and original descriptor versions pass before the first byte is changed.
			admitAll();
			for (const target of targets) {
				core.write({ segments: target.path.split("/"), bytes: target.next.bytes, expectedIdentity: target.old.identity, beforeMutation: admitAll });
				remaining.delete(target);
			}
			return Promise.resolve(targets.map(target => target.path));
		};
		return lock(0);
	}
}
