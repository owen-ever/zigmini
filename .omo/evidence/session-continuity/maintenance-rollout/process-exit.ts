import { bounded } from "../../../../src/maintenance.ts";

export type ProcessPair = {
	readonly native: number;
	readonly nativeIdentity: string;
	readonly bridge: number;
	readonly bridgeIdentity: string;
};
type ExitEvent = "ready" | "native-exited" | "bridge-exited";

export class ExitWatchError extends Error {
	override readonly name = "ExitWatchError";
}

export function watchProcessExits(pair: ProcessPair) {
	const child = Bun.spawn([
		"/usr/bin/python3", new URL("./process-exit.py", import.meta.url).pathname,
		String(pair.native), pair.nativeIdentity, String(pair.bridge), pair.bridgeIdentity,
	], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const errors = new Response(child.stderr).text();
	async function* events(): AsyncGenerator<ExitEvent> {
		const decoder = new TextDecoder();
		let buffer = "";
		for await (const chunk of child.stdout) {
			buffer += decoder.decode(chunk, { stream: true });
			let newline: number;
			while ((newline = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, newline);
				buffer = buffer.slice(newline + 1);
				switch (line) {
					case "ready":
					case "native-exited":
					case "bridge-exited": yield line; break;
					default: throw new ExitWatchError(`invalid_exit_event:${line}`);
				}
			}
		}
		const code = await child.exited;
		if (code !== 0 || buffer.length > 0) {
			throw new ExitWatchError(`exit_observer_failed:${code}:${await errors}`);
		}
	}
	const stream = events();
	return {
		async expect(expected: ExitEvent): Promise<void> {
			const event = await bounded(stream.next(), AbortSignal.timeout(125_000));
			if (event.done || event.value !== expected) {
				throw new ExitWatchError(`expected_${expected}:received_${event.value}`);
			}
		},
		async stop(): Promise<void> {
			if (child.exitCode === null) child.kill("SIGTERM");
			await bounded(child.exited, AbortSignal.timeout(5_000));
			await stream.return(undefined);
			await errors;
		},
	};
}
