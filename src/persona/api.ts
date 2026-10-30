import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hub } from "../hub.ts";
import { MEDIA_MAX_BYTES } from "../media.ts";
import type { Store } from "../store.ts";
import { mergePersonaDefinition, parsePersonaDefinition, PersonaDefinitionError, serializePersonaDefinition, type PersonaDefinition } from "./definition.ts";
import { registryMetadata } from "./fields.ts";
import { PersonaFileError, PersonaFileStore, unreadablePersona } from "./files.ts";

class PersonaApiError extends Error {
	constructor(readonly status: number, readonly code: string) {
		super(code);
	}
}

function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function source(req: Request): Promise<string> {
	const value: unknown = await req.json();
	if (!object(value) || typeof value.source !== "string") throw new PersonaApiError(400, "source_required");
	return value.source;
}

/** Only metadata leaves list endpoints; definition text is returned by the detail endpoint. */
export class PersonaApi {
	private readonly deleting = new Set<string>();

	constructor(private readonly files: PersonaFileStore, private readonly store: Store, private readonly hub: Hub) {}

	private conversation(id: string, visible = true) {
		const conv = this.store.listConversations(!visible).find((row) => row.personaId === id);
		if (!conv) throw new PersonaApiError(404, "persona_not_found");
		return conv;
	}

	private summary(id: string, definition: PersonaDefinition) {
		const conv = this.conversation(id);
		const merged = mergePersonaDefinition(definition, this.files.readDefaults());
		const applied = this.store.eventsAfter(conv.id, this.store.lastSeq(conv.id, "session.rotated"))
			.filter((event) => event.type === "persona.applied").at(-1)?.data;
		const appliedSha = object(applied) && typeof applied.sha === "string" ? applied.sha : null;
		return {
			id, name: definition.fields.name, description: definition.fields.description, icon: definition.fields.icon ?? null,
			convId: conv.id, definitionSha: merged.sha, stale: appliedSha !== null && appliedSha !== merged.sha,
		};
	}

	/** The definition text, the merged result and the field registry the editor draws its widgets from. */
	private detail(id: string) {
		const definition = this.files.read(id);
		return { ...this.summary(id, definition), source: serializePersonaDefinition(definition),
			...mergePersonaDefinition(definition, this.files.readDefaults()), registry: registryMetadata() };
	}

	private defaults() {
		return { source: this.files.readDefaults()?.source ?? "---\n{}\n---\n", registry: registryMetadata() };
	}

	private list() {
		const visible = this.store.listConversations(false);
		return this.files.list().filter(({ id }) => visible.some((conv) => conv.personaId === id))
			.map(({ id, definition }) => this.summary(id, definition));
	}

	/** Reject links at every component, including dangling links and links within another persona. */
	private path(parts: readonly string[]): string {
		let path = this.files.root;
		for (const part of parts) {
			if (!part || part === "." || part === ".." || /[/\\\0]/.test(part)) throw new PersonaApiError(400, "invalid_path");
			path = join(path, part);
			try {
				if (lstatSync(path).isSymbolicLink()) throw new PersonaApiError(400, "symlink_not_allowed");
			} catch (error) {
				if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
			}
		}
		return path;
	}

	private tree(id: string) {
		const entries: { path: string; type: "file" | "directory"; size: number }[] = [];
		const walk = (parts: readonly string[]) => {
			for (const name of readdirSync(this.path([id, "knowledge", ...parts]))) {
				const stat = lstatSync(this.path([id, "knowledge", ...parts, name]));
				if (!stat.isFile() && !stat.isDirectory()) throw new PersonaApiError(400, "unsupported_file");
				entries.push({ path: [...parts, name].join("/"), type: stat.isDirectory() ? "directory" : "file", size: stat.isFile() ? stat.size : 0 });
				if (stat.isDirectory()) walk([...parts, name]);
			}
		};
		walk([]);
		return entries;
	}

	private changed(id: string) {
		const detail = this.detail(id);
		this.hub.personaUpdated(this.summary(id, this.files.read(id)));
		return Response.json(detail);
	}

	async handle(req: Request, trusted: boolean): Promise<Response> {
		if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
		try {
			const path = new URL(req.url).pathname;
			if (path === "/api/personas") {
				if (req.method === "GET") return Response.json(this.list());
				if (req.method !== "POST") throw new PersonaApiError(405, "method_not_allowed");
				const id = this.files.create(await source(req));
				const definition = this.files.read(id);
				this.hub.createConversation(String(definition.fields.name), id);
				return new Response((await this.changed(id)).body, { status: 201, headers: { "Content-Type": "application/json" } });
			}
			if (path === "/api/personas/defaults") {
				if (req.method === "GET") return Response.json(this.defaults());
				if (req.method !== "PUT") throw new PersonaApiError(405, "method_not_allowed");
				this.files.saveDefaults(await source(req));
				for (const summary of this.list()) this.hub.personaUpdated(summary);
				return Response.json(this.defaults());
			}
			if (path === "/api/personas/trash") {
				if (req.method !== "GET") throw new PersonaApiError(405, "method_not_allowed");
				const trash = this.path([".trash"]);
				return Response.json(!existsSync(trash) ? [] : readdirSync(trash).flatMap((entry) => {
					try {
						const definition = parsePersonaDefinition(readFileSync(this.path([".trash", entry, "persona.md"]), "utf8"));
						return [{ entry, name: definition.fields.name, description: definition.fields.description, icon: definition.fields.icon ?? null }];
					} catch (error) {
						if (unreadablePersona(error) || (error instanceof PersonaApiError && error.code === "symlink_not_allowed")) return [];
						throw error;
					}
				}));
			}
			const restore = /^\/api\/personas\/trash\/([^/]+)\/restore$/.exec(path);
			if (restore?.[1]) {
				if (req.method !== "POST") throw new PersonaApiError(405, "method_not_allowed");
				const entry = decodeURIComponent(restore[1]);
				const id = /^([a-f0-9]{8})-/.exec(entry)?.[1];
				if (!id) throw new PersonaApiError(400, "invalid_trash_entry");
				const conv = this.conversation(id, false);
				this.files.restore(entry);
				this.store.setConversationHidden(conv.id, false);
				return this.changed(id);
			}
			const match = /^\/api\/personas\/([a-f0-9]{8})(?:\/(clone|delete|files|source))?$/.exec(path);
			const id = match?.[1];
			if (!id) throw new PersonaApiError(404, "not_found");
			this.conversation(id);
			if (this.deleting.has(id)) throw new PersonaApiError(409, "persona_busy");
			const action = match?.[2];
			if (!action && req.method === "GET") return Response.json(this.detail(id));
			if (!action && req.method === "PUT") {
				const value = await source(req);
				this.conversation(id);
				if (this.deleting.has(id)) throw new PersonaApiError(409, "persona_busy");
				this.files.save(id, value);
				return this.changed(id);
			}
			if (action === "files" && req.method === "GET") return Response.json(this.tree(id));
			if (action === "clone" && req.method === "POST") {
				const cloned = this.files.clone(id);
				this.hub.createConversation(String(this.files.read(cloned).fields.name), cloned);
				return this.changed(cloned);
			}
			if (action === "delete" && req.method === "POST") {
				const body: unknown = await req.json();
				this.conversation(id);
				if (!object(body) || body.name !== this.files.read(id).fields.name) throw new PersonaApiError(400, "name_mismatch");
				if (this.deleting.has(id)) throw new PersonaApiError(409, "persona_busy");
				this.deleting.add(id);
				try {
					const conv = this.conversation(id);
					const entry = await this.hub.deletePersonaConversation(conv.id, () => this.files.trash(id));
					this.hub.personaUpdated({ id, convId: conv.id, hidden: true });
					return Response.json({ entry });
				} finally {
					this.deleting.delete(id);
				}
			}
			if (action === "source" && req.method === "POST") {
				const length = Number(req.headers.get("content-length"));
				if (length > MEDIA_MAX_BYTES + 65536) throw new PersonaApiError(413, "too_large");
				const form = await req.formData();
				const file = form.get("file");
				if (!(file instanceof File) || file.size === 0) throw new PersonaApiError(400, "missing_file");
				if (file.size > MEDIA_MAX_BYTES) throw new PersonaApiError(413, "too_large");
				// Reject traversal rather than silently turning it into a different name.
				if (!file.name || file.name.startsWith(".") || /[/\\\0]/.test(file.name)) throw new PersonaApiError(400, "invalid_filename");
				let name = "";
				for (const character of file.name.replace(/[^\p{L}\p{N}._-]/gu, "_")) {
					if (Buffer.byteLength(name + character) > 180) break;
					name += character;
				}
				const bytes = new Uint8Array(await file.arrayBuffer());
				this.conversation(id);
				if (this.deleting.has(id)) throw new PersonaApiError(409, "persona_busy");
				writeFileSync(this.path([id, "knowledge", "source", name]), bytes, { flag: "wx" });
				this.hub.personaUpdated(this.summary(id, this.files.read(id)));
				return Response.json({ name, size: bytes.length }, { status: 201 });
			}
			throw new PersonaApiError(405, "method_not_allowed");
		} catch (error) {
			if (error instanceof PersonaApiError) return Response.json({ error: error.code }, { status: error.status });
			if (error instanceof PersonaDefinitionError) return Response.json({ error: "invalid_persona_definition", field: error.field }, { status: 400 });
			if (error instanceof PersonaFileError) return Response.json({ error: error.code }, { status: error.code === "exists" ? 409 : 400 });
			if (error instanceof SyntaxError || error instanceof URIError || error instanceof TypeError) return Response.json({ error: "invalid_request" }, { status: 400 });
			if (error instanceof Error && error.message === "persona_busy") return Response.json({ error: "persona_busy" }, { status: 409 });
			if (error instanceof Error && "code" in error) {
				if (error.code === "ENOENT") return Response.json({ error: "persona_not_found" }, { status: 404 });
				if (error.code === "EEXIST") return Response.json({ error: "file_exists" }, { status: 409 });
			}
			throw error;
		}
	}
}
