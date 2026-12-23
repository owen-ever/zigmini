import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import type { Socket } from "node:net";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { pathToFileURL } from "node:url";
import { type RuntimeSlot, slotSuffix } from "../runtime/paths.ts";
import type { RunningEngine } from "./ready.ts";
import { engineModules } from "./rpc-socket.ts";

/**
 * Improvement 700: how a Windows bridge drains and ends its engine host. Windows has no SIGUSR1, and a kill there skips the
 * engine's own cleanup, so the drain goes through the request file the engine watches in every platform
 * (senpi dist/modes/rpc/host-stop-intent.js), and at the deadline the running turns are aborted so the engine ends by itself.
 */

/** From the terminate request to the forced end. src/update/handoff.ts waits longer than this. */
export const ENGINE_TERMINATE_MS = 60_000;
/** How long one abort waits for its session to become idle: the engine's default, as in the check on a real PC. */
export const ABORT_GRACE_MS = 10_000;
/** A finished child can start a new turn in its parent, so the sessions still open are asked again after this long. */
export const ABORT_AGAIN_MS = 2_000;
/** The update gives the whole drain request 5 seconds (src/update/handoff-system.ts). */
export const CONTROL_WAIT_MS = 3_000;

type Log = (line: string) => void;

export interface DrainFolder {
	readonly dir: string;
	/** Tells the engine where its request file will be; without both it watches nothing. */
	readonly env: { readonly SENPI_RPC_HOST_DAEMON_DIR: string; readonly SENPI_RPC_HOST_INSTANCE_ID: string };
}

function generationsDir(run: string, slot: RuntimeSlot): string {
	return join(run, `engine${slotSuffix(slot)}`, "generations");
}

/** Made before the engine starts, because it watches the folder from its start. */
export function createDrainFolder(run: string, slot: RuntimeSlot, generation: string): DrainFolder {
	const dir = join(generationsDir(run, slot), generation);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	return { dir, env: { SENPI_RPC_HOST_DAEMON_DIR: join(run, `engine${slotSuffix(slot)}`), SENPI_RPC_HOST_INSTANCE_ID: generation } };
}

/** Removes the folder of an engine that has ended. A folder Windows still holds stays for clearDrainFolders of the next start. */
export function removeDrainFolder(dir: string, log: Log): void {
	try {
		rmSync(dir, { recursive: true, force: true });
	} catch (error) {
		log(`omo bridge: could not remove the drain folder: ${String(error)}`);
	}
}

/** Removes what a killed bridge left. Called once the new engine answers: the slot's one address is then its own, so every earlier engine has ended. */
export function clearDrainFolders(run: string, slot: RuntimeSlot, keep: string, log: Log): void {
	const dir = generationsDir(run, slot);
	for (const name of readdirSync(dir)) if (name !== keep) removeDrainFolder(join(dir, name), log);
}

/** Writes the request with the engine's own functions, so its file name and format always match the installed engine. */
export async function writeEngineDrainRequest(binary: string, env: DrainFolder["env"]): Promise<void> {
	const path = join(engineModules(binary), "@code-yeongyu/senpi/dist/modes/rpc/host-stop-intent.js");
	if (!existsSync(path)) throw new Error("engine_drain_module_missing");
	const intent: { readonly hostChildDrainRequestFile?: unknown; readonly writeDrainRequest?: unknown } = await import(pathToFileURL(path).href);
	if (typeof intent.hostChildDrainRequestFile !== "function" || typeof intent.writeDrainRequest !== "function") throw new Error("engine_drain_module_invalid");
	await intent.writeDrainRequest(intent.hostChildDrainRequestFile(env), { sender: { pid: process.pid, kind: "handoff" }, reason: "zigmini_update" });
}

interface Control {
	/** The data of a successful answer; rejects on a refusal and when the connection is lost. */
	ask(type: string, params: Readonly<Record<string, unknown>>): Promise<unknown>;
}

const ID_PREFIX = "zgw-bridge-stop-";

function control(socket: Socket): Control {
	const waiting = new Map<string, ReturnType<typeof Promise.withResolvers<unknown>>>();
	const decoder = new StringDecoder("utf8");
	let rest = "";
	let asked = 0;
	socket.on("data", (chunk: Buffer) => {
		const lines = (rest + decoder.write(chunk)).split("\n");
		rest = lines.pop() ?? "";
		for (const line of lines) {
			// Events of every session arrive here too.
			if (!line.includes(ID_PREFIX)) continue;
			const answer = JSON.parse(line) as { readonly id?: unknown; readonly success?: unknown; readonly error?: unknown; readonly data?: unknown };
			const id = String(answer.id);
			const waiter = waiting.get(id);
			waiting.delete(id);
			if (answer.success === true) waiter?.resolve(answer.data);
			else waiter?.reject(new Error(String(answer.error)));
		}
	});
	// "close" follows and fails the open questions.
	socket.on("error", () => {});
	socket.on("close", () => {
		for (const waiter of waiting.values()) waiter.reject(new Error("engine_connection_closed"));
		waiting.clear();
	});
	return {
		ask: (type, params) => {
			if (socket.destroyed) return Promise.reject(new Error("engine_connection_closed"));
			const id = `${ID_PREFIX}${++asked}`;
			const waiter = Promise.withResolvers<unknown>();
			waiting.set(id, waiter);
			socket.write(`${JSON.stringify({ id, type, ...params })}\n`);
			return waiter.promise;
		},
	};
}

async function openSessions(link: Control): Promise<string[]> {
	const { sessions } = await link.ask("list_sessions", { include_workers: true }) as { readonly sessions: readonly { readonly sessionId: string }[] };
	return sessions.map((session) => session.sessionId);
}

export interface StopIo {
	/** A connection to this engine host. */
	readonly connect: () => Promise<Socket>;
	/** Writes the drain request of this engine host. */
	readonly request: () => Promise<void>;
	readonly endTree: (pid: number) => void;
	readonly sleep: (ms: number) => Promise<unknown>;
	readonly log: Log;
}

/** Drains and ends one engine host. */
export class WindowsEngineStop {
	private link: Promise<Control> | null = null;
	private ending: Promise<void> | null = null;

	constructor(private readonly host: RunningEngine & { readonly exited: Promise<unknown> }, private readonly io: StopIo) {}

	/** Rejects when the request could not be written; the engine then keeps running as before. */
	async drain(): Promise<void> {
		// A draining engine refuses every new connection, so the one the aborts need hours later is opened now, and it counts only
		// once the engine has answered on it.
		this.link ??= this.io.connect().then(async (socket) => {
			const link = control(socket);
			await openSessions(link);
			return link;
		});
		const refused = (error: unknown) => this.io.log(`omo bridge: no control connection to the engine, its turns cannot be aborted at the deadline: ${String(error)}`);
		await Promise.race([this.link.then(() => {}, refused), this.io.sleep(CONTROL_WAIT_MS)]);
		await this.io.request();
	}

	/** Never rejects: the bridge answers the request at once and the update watches the engine's state. */
	terminate(): Promise<void> {
		return this.ending ??= this.endByDeadline();
	}

	private async endByDeadline(): Promise<void> {
		void this.abortTurns().catch((error: unknown) => this.io.log(`omo bridge: stopped aborting turns: ${String(error)}`));
		await Promise.race([this.host.exited, this.io.sleep(ENGINE_TERMINATE_MS)]);
		if (this.host.exitCode !== null) return;
		this.io.log(`omo bridge: the engine is still running ${ENGINE_TERMINATE_MS / 1000}s after the terminate request; ending it`);
		this.io.endTree(this.host.pid);
	}

	private async abortTurns(): Promise<void> {
		// Also without a drain before: only a draining engine exits once its sessions are closed.
		await this.drain().catch((error: unknown) => this.io.log(`omo bridge: drain request failed: ${String(error)}`));
		const link = await this.link!;
		// Ends when the engine exits, which closes the connection.
		for (;;) {
			await Promise.all((await openSessions(link)).map((sessionId) => link.ask("abort", { sessionId, awaitIdle: true, graceMs: ABORT_GRACE_MS })
				.catch((error: unknown) => this.io.log(`omo bridge: abort of session ${sessionId} failed: ${String(error)}`))));
			await this.io.sleep(ABORT_AGAIN_MS);
		}
	}
}
