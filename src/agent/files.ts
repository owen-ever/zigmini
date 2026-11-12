import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { runtimePaths, type Env } from "../runtime/paths.ts";
import { say, type Text } from "../server-text.ts";
import { AGENT_SCHEMA, parseAgentDefinition, AgentDefinitionError, mergeAgentDefinition, validateCollaborationTargets, migrateAgentFields, readAgentFrontmatter, serializeAgentDefinition, validateAgentFields, type AgentDefinition } from "./definition.ts";
import { AGENT_FIELDS } from "./fields.ts";
import { migrateLegacyAgentFiles } from "./legacy-files.ts";

export function agentTrashEntry(id: string, timestamp: string): string {
	return `${id}-${timestamp}`;
}

/** A UTC ISO time as toISOString writes it; null for any other text, so Date.parse never rolls Feb 30 or hour 25 over. */
export function utcIsoTime(text: string): number | null {
	const at = Date.parse(text);
	return Number.isFinite(at) && new Date(at).toISOString() === text ? at : null;
}

/** Trash names retain the UTC ISO timestamp used by the file store, including colons; NaN for an impossible time. */
export function agentTrashTimestamp(entry: string): number | null {
	const timestamp = /-(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/.exec(entry)?.[1];
	return timestamp === undefined ? null : utcIsoTime(timestamp) ?? Number.NaN;
}

/**
 * A deleted knowledge file is kept as agents/.file-trash/<id>/<UTC ISO time>-<path>, with only "%", "/" and the control
 * characters U+0000-U+001F and U+007F of the path escaped as %XX (uppercase hex), so any name the agent wrote comes back.
 * The path stays readable and short: base64 would push a 180-byte upload name past the 255-byte limit.
 */
export function agentFileTrashName(path: string, timestamp: string): string {
	return `${timestamp}-${path.replace(/[%/\u0000-\u001f\u007f]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)}`;
}

/** The deletion time and the original path of a file archive entry; null for any name the store did not write. */
export function parseAgentFileTrashName(entry: string): { readonly deletedAt: number; readonly path: string } | null {
	const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)-((?:[^%/\u0000-\u001f\u007f]|%(?:25|2F|[01][0-9A-F]|7F))+)$/su.exec(entry);
	if (!match?.[1] || !match[2]) return null;
	const deletedAt = utcIsoTime(match[1]);
	if (deletedAt === null) return null;
	return { deletedAt, path: match[2].replace(/%([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))) };
}

/** A broken entry must not prevent the other agents from being listed. */
export function unreadableAgent(error: unknown): boolean {
	return error instanceof AgentDefinitionError || error instanceof AgentFileError
		|| (error instanceof Error && "code" in error
			&& ["ENOENT", "EACCES", "EPERM", "ENOTDIR", "EISDIR", "ELOOP"].includes(String(error.code)));
}

const COPY_SUFFIX: Text = { en: " copy", ko: " 사본" };
/** What parseNew reads for a required text the new agent does not have yet; it never leaves the preview. */
const NEW_AGENT_PLACEHOLDER = "new agent";

/**
 * A definition without a schema is the v1 format; write the number, so the editor never has to show it. The line goes
 * first and the rest stays byte for byte; a frontmatter that cannot take a leading line (a flow map) is re-serialized.
 */
function withSchema(source: string): string {
	const definition = parseAgentDefinition(source);
	if (definition.fields.schema !== undefined) return source;
	const block = source.replace(/^---(\r?\n)/, `---$1schema: ${AGENT_SCHEMA}$1`);
	try {
		if (parseAgentDefinition(block).fields.schema === AGENT_SCHEMA) return block;
	} catch (error) {
		if (!(error instanceof AgentDefinitionError)) throw error;
	}
	return serializeAgentDefinition({ ...definition, fields: { schema: AGENT_SCHEMA, ...definition.fields } });
}

export class AgentFileError extends Error {
	constructor(readonly code: "path" | "exists" | "id", message: string) {
		super(message);
		this.name = "AgentFileError";
	}
}

/** Synchronous file operations keep each gateway mutation uninterrupted by another request. */
export class AgentFileStore {
	readonly root: string;
	private lastTime = 0;

	constructor(env: Env = process.env) {
		const root = resolve(runtimePaths(env).agents);
		mkdirSync(root, { recursive: true });
		if (lstatSync(root).isSymbolicLink()) throw new AgentFileError("path", "Agent root cannot be a symlink");
		this.root = realpathSync(root);
		migrateLegacyAgentFiles(this.root);
	}

	/** Check existing ancestors too, so a missing child cannot bypass a symlink check. */
	private checked(path: string): string {
		const target = resolve(this.root, path);
		const inside = (candidate: string): boolean => {
			const rel = relative(this.root, candidate);
			return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
		};
		if (!inside(target)) throw new AgentFileError("path", "Path escapes agent root");
		let existing = target;
		while (!existsSync(existing)) {
			// Dangling symlinks must not be mistaken for new files.
			try {
				if (lstatSync(existing).isSymbolicLink()) throw new AgentFileError("path", "Dangling agent symlink");
			} catch (error) {
				if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
			}
			existing = dirname(existing);
		}
		if (!inside(realpathSync(existing))) throw new AgentFileError("path", "Symlink escapes agent root");
		return target;
	}

	private folder(id: string): string {
		if (!/^[a-f0-9]{8}$/.test(id)) throw new AgentFileError("id", "Invalid agent id");
		return this.checked(id);
	}

	private timestamp(): string {
		this.lastTime = Math.max(Date.now(), this.lastTime + 1);
		return new Date(this.lastTime).toISOString();
	}

	create(input: string): string {
		const source = withSchema(input);
		const id = randomUUID().slice(0, 8);
		validateCollaborationTargets({ agentId: id, fields: mergeAgentDefinition(parseAgentDefinition(source), this.readDefaults()).fields, knownIds: new Set(this.list().map(agent => agent.id)) });
		const folder = this.folder(id);
		mkdirSync(folder);
		mkdirSync(join(folder, "knowledge/source"), { recursive: true });
		mkdirSync(join(folder, "knowledge/outputs"), { recursive: true });
		mkdirSync(join(folder, "knowledge/notes/daily"), { recursive: true });
		writeFileSync(join(folder, "knowledge/MEMORY.md"), "", { flag: "wx" });
		writeFileSync(join(folder, "agent.md"), source, { flag: "wx" });
		return id;
	}

	read(id: string): AgentDefinition {
		return parseAgentDefinition(readFileSync(this.checked(join(this.folder(id), "agent.md")), "utf8"));
	}

	list(): readonly { readonly id: string; readonly definition: AgentDefinition }[] {
		return readdirSync(this.root, { withFileTypes: true })
			.filter((entry) => !entry.name.startsWith(".") && (entry.isDirectory() || entry.isSymbolicLink()))
			.flatMap((entry) => {
				try {
					return [{ id: entry.name, definition: this.read(entry.name) }];
				} catch (error) {
					if (unreadableAgent(error)) return [];
					throw error;
				}
			});
	}

	private saveFile(path: string, source: string): void {
		const file = this.checked(path);
		const history = this.checked(join(dirname(file), file === join(this.root, "defaults.md") ? ".history" : "history"));
		if (existsSync(file)) {
			mkdirSync(history, { recursive: true });
			let previous = this.checked(join(history, `${this.timestamp()}.md`));
			while (existsSync(previous)) previous = this.checked(join(history, `${this.timestamp()}.md`));
			copyFileSync(file, previous);
		}
		writeFileSync(file, source);
		if (existsSync(history)) {
			const entries = readdirSync(history).filter((name) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\.md$/.test(name)).sort().reverse();
			for (const name of entries.slice(20)) unlinkSync(this.checked(join(history, name)));
		}
	}

	save(id: string, source: string): void {
		validateCollaborationTargets({ agentId: id, fields: mergeAgentDefinition(this.parse(source), this.readDefaults()).fields, knownIds: new Set(this.list().map(agent => agent.id)) });
		this.saveFile(join(this.folder(id), "agent.md"), withSchema(source));
	}

	/** `source` as a save of it reads back (schema 1 filled in, parsed and validated); nothing is written. */
	parse(source: string): AgentDefinition {
		return parseAgentDefinition(withSchema(source));
	}

	/**
	 * A new agent's text before its required texts are written (agent-ux int): a missing or blank name or description reads as a
	 * placeholder, so the permission fields, which do not depend on them, can be evaluated as a save would read them. `filled`
	 * names the fields that hold the placeholder; nothing is written.
	 */
	parseNew(source: string): { readonly definition: AgentDefinition; readonly filled: readonly string[] } {
		const { fields, body } = readAgentFrontmatter(source);
		const filled = AGENT_FIELDS.filter((field) => field.required && field.type === "string" && !field.name.includes("."))
			.map((field) => field.name).filter((name) => fields[name] === undefined || (typeof fields[name] === "string" && !fields[name].trim()));
		if (filled.length === 0) return { definition: this.parse(source), filled };
		const complete = { schema: AGENT_SCHEMA, ...fields, ...Object.fromEntries(filled.map((name) => [name, NEW_AGENT_PLACEHOLDER])) };
		validateAgentFields(complete);
		return { definition: { fields: migrateAgentFields(complete), body, kind: "agent", source }, filled };
	}

	readDefaults(): AgentDefinition | undefined {
		const file = this.checked("defaults.md");
		return existsSync(file) ? parseAgentDefinition(readFileSync(file, "utf8"), "defaults") : undefined;
	}

	saveDefaults(source: string): void {
		const defaults = parseAgentDefinition(source, "defaults");
		const agents = this.list(), knownIds = new Set(agents.map(agent => agent.id));
		validateCollaborationTargets({ agentId: null, fields: defaults.fields, knownIds });
		for (const agent of agents) validateCollaborationTargets({ agentId: agent.id, fields: mergeAgentDefinition(agent.definition, defaults).fields, knownIds });
		this.saveFile(join(this.root, "defaults.md"), source);
	}

	/** Clone only regular source files and directories; never carry symlinks into the new agent. */
	private copy(source: string, target: string): void {
		const file = this.checked(source);
		const destination = this.checked(target);
		const stat = lstatSync(file);
		if (stat.isSymbolicLink()) throw new AgentFileError("path", "Cannot clone a symlink");
		if (stat.isDirectory()) {
			mkdirSync(destination, { recursive: true });
			for (const name of readdirSync(file)) this.copy(join(file, name), join(destination, name));
		} else {
			copyFileSync(file, destination);
		}
	}

	clone(id: string): string {
		const definition = this.read(id);
		const original = this.folder(id);
		// Validate the copy set before allocating the new agent.
		const validate = (path: string): void => {
			const stat = lstatSync(this.checked(path));
			if (stat.isSymbolicLink()) throw new AgentFileError("path", "Cannot clone a symlink");
			if (stat.isDirectory()) for (const name of readdirSync(path)) validate(join(path, name));
		};
		validate(join(original, "knowledge/source"));
		validate(join(original, "knowledge/MEMORY.md"));
		const cloned = this.create(serializeAgentDefinition({
			...definition, fields: { ...definition.fields, name: `${definition.fields.name}${say(COPY_SUFFIX)}` },
		}));
		this.copy(join(original, "knowledge/source"), join(this.folder(cloned), "knowledge/source"));
		this.copy(join(original, "knowledge/MEMORY.md"), join(this.folder(cloned), "knowledge/MEMORY.md"));
		return cloned;
	}

	trash(id: string): string {
		const source = this.folder(id);
		const trash = this.checked(".trash");
		mkdirSync(trash, { recursive: true });
		let entry = agentTrashEntry(id, this.timestamp());
		while (existsSync(this.checked(join(trash, entry)))) entry = agentTrashEntry(id, this.timestamp());
		renameSync(source, this.checked(join(trash, entry)));
		return entry;
	}

	restore(entry: string): string {
		const match = /^([a-f0-9]{8})-\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.exec(entry);
		const id = match?.[1];
		if (!id) throw new AgentFileError("id", "Invalid trash entry");
		const target = this.folder(id);
		if (existsSync(target)) throw new AgentFileError("exists", "Agent id already exists");
		renameSync(this.checked(join(".trash", entry)), target);
		return id;
	}

	/** Restores an archive entry under a fresh id, for an entry whose own id is taken; never touches the live folder. */
	restoreAs(entry: string): string {
		if (!/^[a-f0-9]{8}-\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(entry)) throw new AgentFileError("id", "Invalid trash entry");
		const source = this.checked(join(".trash", entry));
		if (!lstatSync(source).isDirectory()) throw new AgentFileError("path", "Trash entry is not a folder");
		let id = randomUUID().slice(0, 8);
		while (existsSync(this.folder(id))) id = randomUUID().slice(0, 8);
		renameSync(source, this.folder(id));
		return id;
	}
}
