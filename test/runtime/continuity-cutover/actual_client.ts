import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { BridgeClient } from "./actual_bridge_client.ts";
import { ActualFixtureError } from "./actual_process.ts";
import { record } from "../../../src/maintenance.ts";
import { assertIdle, latestTodo } from "../../../.omo/evidence/session-continuity/maintenance-rollout/cutover.ts";

type Entry = {
	readonly type?: string;
	readonly customType?: string;
	readonly data?: unknown;
	readonly message?: {
		readonly role?: string;
		readonly toolName?: string;
		readonly details?: unknown;
		readonly content?: unknown;
	};
};

export type DurableSnapshot = {
	readonly durableId: string;
	readonly routingId: string;
	readonly sessionPath: string;
	readonly sessionBytes: Buffer;
	readonly goalBytes: Buffer;
	readonly todo: string;
	readonly model: string;
	readonly thinkingLevel: string;
	readonly thinkingSelection: string;
	readonly autoCompactionEnabled: boolean;
	readonly entries: readonly Entry[];
};

function canonical(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
	if (record(value)) {
		return `{${Object.keys(value).sort().map((key) =>
			`${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
	}
	return JSON.stringify(value) ?? "undefined";
}

export async function seedDurableSession(
	client: BridgeClient,
	sessionPath: string,
	workDir: string,
	durableId: string,
): Promise<string> {
	const opened = await client.omo.command<{
		readonly sessionId: string;
		readonly state: { readonly sessionId: string };
	}>("open_session", {
		sessionPath,
		cwd: workDir,
		provider: "fake",
		modelId: "fake-1",
		permissionPreset: "read-only",
		retain_on_disconnect: true,
		kind: "interactive",
		auto_title: false,
		durableSessionId: durableId,
		context: { zgw_conv: "main", zgw_role: "main" },
	});
	if (opened.state.sessionId !== durableId) {
		throw new ActualFixtureError("native did not create the requested durable UUID");
	}
	const mark = client.events.length;
	const completed = client.wait(
		"setup assistant completion",
		(event) =>
			event.sessionId === opened.sessionId &&
			event.type === "message_end" &&
			JSON.stringify(event).includes("ACTUAL_SETUP_READY"),
		mark,
	);
	await client.omo.command("prompt", {
		sessionId: opened.sessionId,
		message: "ACTUAL_SETUP",
	});
	const response = await completed;
	await client.omo.command("prompt", { sessionId: opened.sessionId, message: "/goal pause" });
	await client.wait(
		"setup agent idle",
		(event) => event.sessionId === opened.sessionId && event.type === "agent_idle",
		client.events.indexOf(response) + 1,
	);
	await client.omo.command("set_thinking_level", { sessionId: opened.sessionId, level: "high", scope: "turn" });
	return opened.sessionId;
}

export async function openExistingSession(
	client: BridgeClient,
	sessionPath: string,
	workDir: string,
	durableId: string,
): Promise<string> {
	const opened = await client.omo.command<{
		readonly sessionId: string;
		readonly state: { readonly sessionId: string; readonly sessionFile: string };
	}>("open_session", {
		sessionPath,
		cwd: workDir,
		permissionPreset: "read-only",
		retain_on_disconnect: true,
		kind: "interactive",
		auto_title: false,
		durableSessionId: durableId,
		context: { zgw_conv: "main", zgw_role: "main" },
	});
	if (
		opened.state.sessionId !== durableId ||
		realpathSync(opened.state.sessionFile) !== realpathSync(sessionPath)
	) {
		throw new ActualFixtureError("replacement did not reopen the durable session");
	}
	return opened.sessionId;
}

function findGoal(root: string, durableId: string, entries: readonly Entry[]): string {
	const stack = [root];
	const files: string[] = [];
	while (stack.length > 0) {
		const current = stack.pop();
		if (current === undefined) break;
		for (const entry of readdirSync(current, { withFileTypes: true })) {
			const path = join(current, entry.name);
			if (entry.isDirectory()) stack.push(path);
			else if (entry.name === `${durableId}.json` && path.includes("/goal")) return path;
			else if (files.length < 20 && path.includes("/goal")) files.push(path);
		}
	}
	throw new ActualFixtureError(`goal store for ${durableId} is absent: ${JSON.stringify({
		files,
		entries: entries
			.filter((entry) =>
				entry.type === "message" &&
				(entry.message?.role === "assistant" || entry.message?.role === "toolResult"))
			.slice(-10)
			.map((entry) => JSON.stringify(entry.message).slice(0, 1_000)),
	})}`);
}

export async function snapshotDurable(
	client: BridgeClient,
	root: string,
	sessionPath: string,
	durableId: string,
): Promise<DurableSnapshot> {
	const listed = await client.omo.command<{
		readonly sessions?: readonly {
			readonly sessionId: string;
			readonly durableSessionId: string;
			readonly sessionPath?: string;
		}[];
		readonly registry?: { readonly sessions: readonly {
			readonly sessionId: string;
			readonly durableSessionId: string;
			readonly sessionPath?: string;
		}[] };
	}>("list_sessions", { include_workers: true, include_all: true });
	const sessions = listed.sessions ?? listed.registry?.sessions;
	const canonicalSessionPath = realpathSync(sessionPath);
	const row = sessions?.find((session) =>
		session.sessionPath !== undefined &&
		realpathSync(session.sessionPath) === canonicalSessionPath);
	if (!row || row.durableSessionId !== durableId) {
		throw new ActualFixtureError(`durable session row changed: ${JSON.stringify(listed)}`);
	}
	const state = await client.omo.command<{
		readonly sessionFile: string;
		readonly model: unknown;
		readonly thinkingLevel: string;
		readonly thinkingSelection: unknown;
		readonly autoCompactionEnabled: boolean;
	}>("get_state", { sessionId: row.sessionId });
	assertIdle(state);
	const reply = await client.omo.command<{ readonly entries: readonly Entry[] }>(
		"get_entries",
		{ sessionId: row.sessionId },
	);
	const goalPath = findGoal(root, durableId, reply.entries);
	const goalBytes = readFileSync(goalPath);
	const goal: unknown = JSON.parse(goalBytes.toString());
	if (!record(goal) || !record(goal.goal) || goal.goal.status !== "paused" ||
		goal.goal.threadId !== durableId) {
		throw new ActualFixtureError("fixture requires the same paused unfinished Goal");
	}
	return {
		durableId,
		routingId: row.sessionId,
		sessionPath: state.sessionFile,
		sessionBytes: readFileSync(sessionPath),
		goalBytes,
		todo: canonical(latestTodo(reply.entries)),
		model: canonical(state.model),
		thinkingLevel: state.thinkingLevel,
		thinkingSelection: canonical(state.thinkingSelection),
		autoCompactionEnabled: state.autoCompactionEnabled,
		entries: reply.entries,
	};
}

export function assertPreserved(before: DurableSnapshot, after: DurableSnapshot): void {
	if (before.durableId !== after.durableId || before.sessionPath !== after.sessionPath) {
		throw new ActualFixtureError("durable identity changed across replacement");
	}
	if (!after.sessionBytes.subarray(0, before.sessionBytes.length).equals(before.sessionBytes)) {
		throw new ActualFixtureError("durable history prefix changed across replacement");
	}
	if (!after.goalBytes.equals(before.goalBytes)) {
		throw new ActualFixtureError("Goal bytes changed before explicit continuation");
	}
	if (after.todo !== before.todo || after.model !== before.model ||
		after.thinkingLevel !== before.thinkingLevel ||
		after.thinkingSelection !== before.thinkingSelection ||
		after.autoCompactionEnabled !== before.autoCompactionEnabled) {
		throw new ActualFixtureError("todo, model or compaction controls changed across replacement");
	}
}

export async function continueOnce(
	client: BridgeClient,
	routingId: string,
	marker: string,
): Promise<void> {
	const mark = client.events.length;
	const completed = client.wait(
		"continuation assistant completion",
		(event) =>
			event.sessionId === routingId &&
			event.type === "message_end" &&
			JSON.stringify(event).includes(`ACTUAL_CONTINUATION_DONE ${marker}`),
		mark,
	);
	await client.omo.command("prompt", {
		sessionId: routingId,
		message: `ACTUAL_CONTINUATION ${marker}`,
	});
	const response = await completed;
	await client.wait(
		"continuation agent idle",
		(event) => event.sessionId === routingId && event.type === "agent_idle",
		client.events.indexOf(response) + 1,
	);
}
