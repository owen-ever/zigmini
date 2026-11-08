import { strictEqual, ok } from "node:assert/strict";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import { consume, request as collaborationRequest } from "../fixtures/agent-collaboration-store.ts";
import { BASE, load as loadApi, request, removeFile, upload } from "./agent-api.guards.ts";
import { fixture, payload, sha, load as loadArtifacts } from "./agent-collaboration-artifacts.guards.ts";

export async function load(src: string) {
	return { ...await loadArtifacts(src), apiModules: await loadApi(src) };
}

export const API_GUARDS: readonly Guard<Awaited<ReturnType<typeof load>>>[] = [
	{ name: "file origin follows copy identity across upload reuse and restore", async run(modules) {
		// Given an actual materialized copy archived before a new user upload takes its path.
		using w = fixture(modules);
		const m = modules.apiModules;
		const files = new m.files.AgentFileStore({ ZIGMINI_HOME: w.dir });
		strictEqual(files.root, realpathSync(w.root));
		const id = files.create(BASE);
		w.actor(id);
		w.db.query("INSERT INTO fixture_policy VALUES (?,?,1)").run("main", id);
		w.db.query("INSERT INTO fixture_policy VALUES (?,?,1)").run(id, id);
		const stage = w.store.beginAgentStage({ operationKey: "origin", source: { kind: "agent_path", path: "source/input", sha256: sha(payload().bytes) },
			target: { agentId: id, convId: id, lifecycleEpoch: 1 }, ownerPrincipalRef: "fixture-owner", authority: null }, w.main, w.gate);
		const artifact = await w.artifacts.stage(stage.transferId, async () => payload());
		const accepted = w.store.acceptAgentRequest({ ...collaborationRequest("origin", id), files: [artifact.id] }, w.main, w.gate);
		const binding = consume(w, accepted.requestId);
		const copy = w.artifacts.importSource({ requestId: accepted.requestId, artifactId: artifact.id, readOperationId: "origin-copy" }, binding); ok(copy);
		const hub = new m.hub.Hub(w.store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
			{ cwd: w.dir, sessionDir: join(w.dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko" }, () => undefined);
		const api = new m.api.AgentApi(files, w.store, hub);
		const deleted = await api.handle(removeFile(id, copy.path), true);
		strictEqual(deleted.status, 200);
		const archive: unknown = await deleted.json(); ok(typeof archive === "object" && archive !== null && "entry" in archive && typeof archive.entry === "string");
		strictEqual((await api.handle(upload(id, copy.name), true)).status, 201);
		// When the original copy is restored under the collision suffix.
		const restored = await api.handle(request(`/${id}/files/trash/${encodeURIComponent(archive.entry)}/restore`, "POST"), true);
		strictEqual(restored.status, 200);
		const restoration: unknown = await restored.json(); ok(typeof restoration === "object" && restoration !== null && "path" in restoration);
		// Then only the restored physical copy has collaboration origin; the new user upload does not.
		const listing: unknown = await (await api.handle(request(`/${id}/files`), true)).json(); ok(Array.isArray(listing));
		const origin = (path: unknown) => {
			const row: unknown = listing.find((item: unknown) => typeof item === "object" && item !== null && "path" in item && item.path === path);
			ok(typeof row === "object" && row !== null && "origin" in row);
			return row.origin;
		};
		strictEqual(origin(copy.path), "user-upload");
		strictEqual(origin(restoration.path), "collaboration-copy");
	} },
];
