import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { record } from "../../../src/maintenance.ts";
import { NATIVE_LIFECYCLE_PREFIX } from "../../../src/omo/lifecycle.ts";
import { within } from "../../contract/harness.ts";

/** Captures actual stdout bytes; the owning RPC proxy is not an input. */
export class GatewayLogStream {
	readonly records: Record<string, unknown>[] = [];
	readonly chunks: string[] = [];
	private partial = "";
	private consumer: Subprocess<"pipe", "pipe", "pipe"> | undefined;
	private receiptDrain: Promise<void> | undefined;
	private stderr: Promise<string> | undefined;
	private planDir: string | undefined;
	private writes = Promise.resolve();
	readonly receipts: Record<string, unknown>[] = [];
	private readonly ready = Promise.withResolvers<void>();

	write(text: string): void {
		this.chunks.push(text);
		const consumer = this.consumer;
		if (consumer?.exitCode === null) {
			this.writes = this.writes.then(async () => {
				if (consumer.exitCode !== null) return;
				consumer.stdin.write(text);
				await consumer.stdin.flush();
			});
			void this.writes.catch((error: unknown) => this.ready.reject(error));
		}
		this.partial += text;
		for (;;) {
			const end = this.partial.indexOf("\n");
			if (end < 0) break;
			const line = this.partial.slice(0, end);
			this.partial = this.partial.slice(end + 1);
			if (!line.startsWith(NATIVE_LIFECYCLE_PREFIX)) continue;
			const value: unknown = JSON.parse(line.slice(NATIVE_LIFECYCLE_PREFIX.length));
			if (!record(value)) throw new TypeError("invalid gateway lifecycle log");
			this.records.push(value);
		}
	}

	end(): void {
		this.consumer?.stdin.end();
	}

	async observe(plan: Record<string, unknown>): Promise<void> {
		this.planDir = mkdtempSync(join(tmpdir(), "zgw-parking-consumer-"));
		const path = join(this.planDir, "plan.json");
		writeFileSync(path, JSON.stringify(plan));
		const consumer = Bun.spawn(["bun", new URL("../../../host/omo-check/observe-parking.ts", import.meta.url).pathname, path], {
			stdin: "pipe", stdout: "pipe", stderr: "pipe",
		});
		// Install raw stdout forwarding before the external consumer can announce T0.
		this.consumer = consumer;
		this.stderr = new Response(consumer.stderr).text();
		this.receiptDrain = (async () => {
			const reader = consumer.stdout.getReader();
			const decoder = new TextDecoder();
			let partial = "";
			try {
				for (;;) {
					const { done, value } = await reader.read();
					if (done) break;
					partial += decoder.decode(value, { stream: true });
					for (;;) {
						const end = partial.indexOf("\n");
						if (end < 0) break;
						const line = partial.slice(0, end);
						partial = partial.slice(end + 1);
						const receipt: unknown = JSON.parse(line);
						if (!record(receipt)) throw new TypeError("invalid observer receipt");
						this.receipts.push(receipt);
						if (receipt.status === "READY") this.ready.resolve();
					}
				}
				this.ready.reject(new Error("observer exited before READY"));
			} finally { reader.releaseLock(); }
		})();
		void this.receiptDrain.catch((error: unknown) => this.ready.reject(error));
		await within(this.ready.promise, "external stdout observer subscribed", 10_000);
	}

	async result(): Promise<Record<string, unknown>> {
		const consumer = this.consumer;
		if (!consumer) throw new TypeError("observer not started");
		const code = await within(consumer.exited, "external stdout observer exit", 155_000);
		await this.writes;
		await this.receiptDrain;
		const error = await this.stderr;
		if (error) throw new Error(`observer stderr: ${error}`);
		const terminal = this.receipts.filter((receipt) => receipt.status !== "READY");
		if (terminal.length !== 1 || !terminal[0]) throw new TypeError("observer terminal count");
		return { ...terminal[0], exitCode: code, pid: consumer.pid };
	}

	async stop(): Promise<void> {
		const consumer = this.consumer;
		try {
			if (consumer) {
				consumer.stdin.end();
				if (consumer.exitCode === null) consumer.kill("SIGTERM");
				await within(consumer.exited, "owned observer cleanup", 10_000);
				await this.receiptDrain;
				await this.stderr;
			}
		} finally {
			if (this.planDir) rmSync(this.planDir, { recursive: true, force: true });
			this.consumer = undefined;
		}
	}
}
