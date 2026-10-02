#!/usr/bin/env bun
/**
 * One-shot account runtime replacement. No DB connections, deployment, Goal
 * edits, pin changes or service-path migration. The gateway owns admission.
 * The separately reviewed operator owns process replacement, not this session.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { bounded, record } from "../../src/maintenance.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { assertDrainProtocol, assertIdle, canonical, digest, Hold, requireFact } from "../../.omo/evidence/session-continuity/maintenance-rollout/cutover.ts";

export interface CutoverConfig {
	readonly gateway: string;
	readonly bridge: string;
	readonly tokenFile: string;
	readonly sessionDir: string;
	readonly permissionPreset: string;
	readonly protectedFiles: readonly string[];
	readonly candidate: string;
}
type Row = {
	readonly sessionId: string;
	readonly durableSessionId: string;
	readonly sessionPath: string;
	readonly cwd: string;
	readonly kind: "interactive" | "worker";
	readonly context: Readonly<Record<string, string>>;
};
export type SessionSnapshot = {
	readonly row: Row;
	readonly controls: string;
	readonly bytes: number;
	readonly history: string;
	readonly goal: string | null;
};
type Ledger = { readonly sha256: string; readonly conversations: readonly Record<string, unknown>[] };
type Admission = {
	readonly owner: string | null;
	readonly blocker: string | null;
	readonly ledger: Ledger;
};
export interface Lifecycle {
	/** Subscribe before any process signal; bind exact incarnations and ownership. */
	prepare(): Promise<void>;
	/** Must require native normal NOTE_EXIT before retiring the bridge. */
	replace(): Promise<void>;
	/** Stop only observers, never kill a possibly active native generation. */
	stop(): Promise<void>;
}
export type CutoverReceipt = {
	readonly status: "verified";
	readonly cutoff: string;
	readonly sessionIds: readonly string[];
};

function object(value: unknown, code: string): Record<string, unknown> {
	requireFact(record(value), code);
	return value;
}
function text(value: unknown, code: string): string {
	requireFact(typeof value === "string" && value.length > 0, code);
	return value;
}
const token = (config: CutoverConfig) => readFileSync(config.tokenFile, "utf8").trim();
export async function admission(config: CutoverConfig, body?: Record<string, unknown>): Promise<Admission> {
	const url = new URL("/internal/cutover", config.gateway);
	requireFact(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname), "gateway_not_loopback");
	const response = await fetch(url, {
		method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(15_000),
		headers: { authorization: `Bearer ${token(config)}`, "content-type": "application/json" },
		...(body ? { body: JSON.stringify(body) } : {}),
	});
	requireFact(response.headers.get("content-type")?.includes("application/json"), "cutover_contract_unavailable");
	const value = object(await response.json(), "cutover_reply_invalid");
	requireFact(response.ok, typeof value.error === "string" ? value.error : "cutover_http_failed");
	requireFact(value.version === 1 && value.contract === "peer-preserving-cutover-v1", "cutover_contract_unavailable");
	requireFact(value.retainedRebind === true, "cutover_rebind_contract_unavailable");
	requireFact(value.permissionPreset === config.permissionPreset, "gateway_permission_mismatch");
	requireFact(value.owner === null || typeof value.owner === "string", "cutover_owner_invalid");
	requireFact(value.blocker === null || typeof value.blocker === "string", "cutover_blocker_invalid");
	const ledger = object(value.ledger, "cutover_ledger_invalid");
	requireFact(Array.isArray(ledger.conversations) && ledger.conversations.every(record) &&
		typeof ledger.sha256 === "string" && ledger.sha256 === digest(JSON.stringify(ledger.conversations)),
		"cutover_ledger_invalid");
	return { owner: value.owner, blocker: value.blocker, ledger: { sha256: ledger.sha256, conversations: ledger.conversations } };
}
export async function connectNative(config: CutoverConfig): Promise<OmoClient> {
	const ready = Promise.withResolvers<void>();
	const client = new OmoClient(config.bridge, token(config), {
		onEvent() {},
		onStatus(status, detail) {
			if (status === "ready") ready.resolve();
			else if (detail) ready.reject(new Hold("native_connect_failed", detail));
		},
	});
	client.start();
	try {
		await bounded(ready.promise, AbortSignal.timeout(10_000));
		return client;
	} catch (error) { client.stop(); throw error; }
}
const rpc = (client: OmoClient, type: string, params: Record<string, unknown> = {}) =>
	bounded(client.command(type, params), AbortSignal.timeout(15_000));

function controls(state: Record<string, unknown>): string {
	const model = object(state.model, "native_model_missing");
	return canonical({
		// Preserve the complete model definition without copying optional private headers into receipts.
		model: { provider: text(model.provider, "native_provider_missing"),
			id: text(model.id, "native_model_id_missing"), sha256: digest(canonical(model)) },
		thinkingLevel: state.thinkingLevel, thinkingSelection: state.thinkingSelection,
		autoCompactionEnabled: state.autoCompactionEnabled,
		serviceTier: state.serviceTier, fastMode: state.fastMode,
	});
}
function goalHash(config: CutoverConfig, uuid: string): string | null {
	const path = join(config.sessionDir, "extensions/goal", `${uuid}.json`);
	return existsSync(path) ? digest(readFileSync(path)) : null;
}
export function protectedHashes(config: CutoverConfig): string {
	return digest(canonical(config.protectedFiles.map((path) => [path, digest(readFileSync(path))])));
}
async function gatewayRecovery(config: CutoverConfig) {
	const socket = new WebSocket(new URL("/ws", config.gateway).href.replace(/^http/, "ws"));
	const opened = Promise.withResolvers<void>();
	const ready = Promise.withResolvers<void>();
	// A later gateway-ready must follow the actual disconnect, not its current snapshot.
	let disconnected = false;
	socket.onopen = () => opened.resolve();
	socket.onerror = () => opened.reject(new Hold("gateway_watch_failed"));
	socket.onmessage = (message) => {
		const value: unknown = JSON.parse(String(message.data));
		if (!record(value) || value.type !== "omo.status" || !record(value.data)) return;
		if (value.data.status !== "ready") disconnected = true;
		else if (disconnected) ready.resolve();
	};
	try {
		await bounded(opened.promise, AbortSignal.timeout(10_000));
		return { ready: ready.promise, stop: () => socket.close() };
	} catch (error) { socket.close(); throw error; }
}
export async function snapshots(config: CutoverConfig, client: OmoClient, ledger: Ledger): Promise<readonly SessionSnapshot[]> {
	assertDrainProtocol(await rpc(client, "get_protocol_info"));
	const listed = object(await rpc(client, "list_sessions", { include_workers: true, include_all: true }), "native_registry_invalid");
	requireFact(Array.isArray(listed.sessions) && listed.sessions.length > 0, "native_registry_empty");
	const result: SessionSnapshot[] = [];
	const identities = new Set<string>();
	for (const raw of listed.sessions) {
		const row = object(raw, "native_row_invalid");
		const state = object(await rpc(client, "get_state", { sessionId: row.sessionId }), "native_state_invalid");
		// Live tool/UI waits and queued requests are activity; stored inbox/Goal are not.
		assertIdle(state);
		const veto = object(await rpc(client, "check_reload_veto", { sessionId: row.sessionId }), "native_veto_invalid");
		requireFact(veto.cancelled === false, "native_reload_veto", veto.reason);
		const context = object(row.context, "native_context_invalid");
		requireFact(Object.values(context).every((value) => typeof value === "string"), "native_context_invalid");
		const kind = row.kind;
		requireFact(kind === "interactive" || kind === "worker", "native_kind_invalid");
		requireFact(row.status === "open" && row.attachments === 1, "native_owner_ambiguous");
		const uuid = text(row.durableSessionId, "native_uuid_missing");
		const path = text(row.sessionPath, "native_path_missing");
		requireFact(/^[0-9a-f-]{36}$/.test(uuid) && !identities.has(uuid), "native_uuid_ambiguous");
		identities.add(uuid);
		requireFact(resolve(path).startsWith(`${resolve(config.sessionDir)}/`) &&
			state.sessionId === uuid && state.sessionFile === path, "native_path_mismatch");
		const conv = ledger.conversations.find((value) => value.id === context.zgw_conv);
		requireFact(conv, "native_gateway_owner_missing");
		requireFact(kind === "interactive"
			? context.zgw_role === "main" && conv.path === path
			: context.zgw_role === "work" && Array.isArray(conv.works) &&
				conv.works.some((work: unknown) => record(work) && work.id === context.zgw_work &&
					work.path === path && work.cwd === state.cwd), "native_gateway_owner_mismatch");
		const bytes = readFileSync(path);
		const header: unknown = JSON.parse(bytes.toString("utf8").split("\n")[0] ?? "");
		requireFact(record(header) && header.id === uuid, "native_header_mismatch");
		// Persist only digests, never full user history or credentials in the receipt.
		result.push({
			row: { sessionId: text(row.sessionId, "native_handle_missing"), durableSessionId: uuid,
				sessionPath: path, cwd: text(state.cwd, "native_cwd_missing"), kind,
				context: Object.fromEntries(Object.entries(context).map(([key, value]) => [key, text(value, "native_context_invalid")])) },
			controls: controls(state), bytes: bytes.length, history: digest(bytes), goal: goalHash(config, uuid),
		});
	}
	return result.sort((a, b) => a.row.durableSessionId.localeCompare(b.row.durableSessionId));
}

export async function preserve(config: CutoverConfig, client: OmoClient, before: readonly SessionSnapshot[], reopen: boolean, attachments = 1): Promise<void> {
	const listed = object(await rpc(client, "list_sessions", { include_workers: true, include_all: true }), "native_registry_invalid");
	requireFact(Array.isArray(listed.sessions), "native_registry_invalid");
	for (const saved of before) {
		const row = saved.row;
		let sessionId: unknown;
		if (reopen) {
			const opened = object(await rpc(client, "open_session", {
				sessionPath: row.sessionPath, durableSessionId: row.durableSessionId, cwd: row.cwd,
				kind: row.kind, context: row.context, permissionPreset: config.permissionPreset,
				retain_on_disconnect: true, auto_title: false,
			}), "native_reopen_failed");
			sessionId = opened.sessionId;
		} else {
			const current = listed.sessions.find((value: unknown) => record(value) && value.durableSessionId === row.durableSessionId);
			requireFact(record(current) && current.sessionPath === row.sessionPath &&
				current.kind === row.kind && current.attachments === attachments &&
				canonical(current.context) === canonical(row.context), "native_peer_changed");
			sessionId = current.sessionId;
		}
		const state = object(await rpc(client, "get_state", { sessionId }), "native_state_invalid");
		assertIdle(state);
		requireFact(state.sessionId === row.durableSessionId && state.sessionFile === row.sessionPath &&
			state.cwd === row.cwd && controls(state) === saved.controls, "protected_session_changed",
			{ uuid: row.durableSessionId, before: saved.controls, after: controls(state) });
		const bytes = readFileSync(row.sessionPath);
		requireFact(bytes.length >= saved.bytes && digest(bytes.subarray(0, saved.bytes)) === saved.history, "protected_history_changed");
		requireFact(goalHash(config, row.durableSessionId) === saved.goal, "protected_goal_changed");
	}
	const final = object(await rpc(client, "list_sessions", { include_workers: true, include_all: true }), "native_registry_invalid");
	requireFact(Array.isArray(final.sessions) && final.sessions.length === before.length &&
		final.sessions.every((row: unknown) => record(row) && before.some((saved) =>
			row.durableSessionId === saved.row.durableSessionId && row.sessionPath === saved.row.sessionPath &&
			row.kind === saved.row.kind && canonical(row.context) === canonical(saved.row.context))), "native_peer_set_changed");
}

/** Runtime effects are isolated behind the existing lifecycle primitives, not mocked native state. */
export async function executeCutover(
	config: CutoverConfig, lifecycle: Lifecycle, journal: (stage: string, data?: unknown) => void,
): Promise<CutoverReceipt> {
	const id = crypto.randomUUID();
	let client: OmoClient | undefined;
	let fenced = false;
	let drainAttempted = false;
	let releaseAttempted = false;
	let cutoff = "";
	let recovery: Awaited<ReturnType<typeof gatewayRecovery>> | undefined;
	try {
		const initial = await admission(config);
		requireFact(initial.owner === null, "cutover_already_held");
		requireFact(initial.blocker === null, initial.blocker ?? "cutover_blocked");
		client = await connectNative(config);
		const before = await snapshots(config, client, initial.ledger);
		const protectedBefore = protectedHashes(config);
		await lifecycle.prepare();
		journal("checked", { id, cutoff: initial.ledger.sha256, sessions: before, protectedBefore });
		cutoff = initial.ledger.sha256;
		// If this response is lost, query status only; never assume acquisition failed.
		try {
			const held = await admission(config, { operation: "acquire", id, cutoff });
			requireFact(held.owner === id && held.ledger.sha256 === cutoff, "cutover_acquisition_unknown");
			fenced = true;
		} catch (error) {
			const observed = await admission(config);
			fenced = observed.owner === id;
			throw error;
		}
		journal("fenced", { id, cutoff });
		await preserve(config, client, before, false);
		const held = await admission(config);
		requireFact(held.owner === id && held.ledger.sha256 === cutoff && held.blocker === null, "cutover_fence_changed");
		requireFact(protectedHashes(config) === protectedBefore, "protected_files_changed");
		recovery = await gatewayRecovery(config);
		client.stop(); client = undefined;
		journal("drain-attempted");
		drainAttempted = true;
		await lifecycle.replace();
		await bounded(recovery.ready, AbortSignal.timeout(30_000));
		journal("replacement-ready");
		client = await connectNative(config);
		await preserve(config, client, before, true);
		requireFact(protectedHashes(config) === protectedBefore, "protected_files_changed");
		const stable = await admission(config);
		requireFact(stable.owner === id && stable.ledger.sha256 === cutoff, "cutover_input_changed");
		journal("preserved", { sessionIds: before.map((value) => value.row.durableSessionId) });
		releaseAttempted = true;
		await admission(config, { operation: "release", id, cutoff, retainedPaths: before.map((saved) => saved.row.sessionPath) });
		// Bind all interactive peers through their normal owning gateway, not a new identity.
		for (const saved of before.filter((value) => value.row.kind === "interactive")) {
			const response = await fetch(new URL(`/api/commands?conv=${encodeURIComponent(saved.row.context.zgw_conv ?? "")}`, config.gateway),
				{ signal: AbortSignal.timeout(15_000) });
			requireFact(response.ok, "gateway_peer_rebind_failed");
		}
		// HTTP success is not preservation. Require both the controller's retained
		// attachment and the owning gateway, and compare the actual final state.
		await preserve(config, client, before, false, 2);
		requireFact(protectedHashes(config) === protectedBefore, "protected_files_changed");
		const released = await admission(config);
		requireFact(released.owner === null && released.ledger.sha256 === cutoff, "cutover_input_changed",
			{ expected: cutoff, actual: released.ledger, owner: released.owner });
		journal("gateway-preserved");
		journal("verified");
		return { status: "verified", cutoff, sessionIds: before.map((value) => value.row.durableSessionId) };
	} catch (error) {
		let rollback = "none";
		if (fenced && !drainAttempted && !releaseAttempted) {
			releaseAttempted = true;
			try {
				await admission(config, { operation: "release", id, cutoff });
				rollback = "fence-released-original-generation-retained";
			} catch (failure) {
				rollback = failure instanceof Error ? failure.message : String(failure);
			}
		}
		journal("HOLD", { id, cutoff, drainAttempted, releaseAttempted, rollback,
			error: error instanceof Error ? error.message : String(error), automaticRetry: false });
		throw error;
	} finally {
		client?.stop();
		recovery?.stop();
		await lifecycle.stop();
	}
}

export function saveReceipt(directory: string, stage: string, data: unknown): void {
	mkdirSync(directory, { recursive: true, mode: 0o700 });
	writeFileSync(join(directory, `${stage}.json`), JSON.stringify(data, null, 2) + "\n", { flag: "wx", mode: 0o600 });
}
