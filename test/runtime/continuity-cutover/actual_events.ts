import {
	existsSync,
	readFileSync,
	watch,
	type FSWatcher,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import {
	ActualFixtureError,
	type ProcessIdentity,
} from "./actual_process.ts";

export type ExitWatcher = {
	readonly identity: ProcessIdentity;
	wait(): Promise<void>;
	assertWatching(): Promise<void>;
	stop(): Promise<void>;
};

export type LogWatcher = {
	expectMatched(): Promise<void>;
	stop(): Promise<void>;
};

export async function within<T>(
	promise: Promise<T>,
	label: string,
	timeoutMs = 30_000,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(
					() => reject(new ActualFixtureError(`${label} timed out after ${timeoutMs}ms`)),
					timeoutMs,
				);
			}),
		]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

export async function waitForPath(path: string, label: string, signal?: AbortSignal): Promise<void> {
	if (existsSync(path)) return;
	const completed = Promise.withResolvers<void>();
	const watcher = watch(dirname(path), () => {
		if (existsSync(path)) completed.resolve();
	});
	const cancel = () => completed.reject(signal?.reason);
	watcher.on("error", completed.reject);
	signal?.addEventListener("abort", cancel, { once: true });
	try {
		if (signal?.aborted) cancel();
		if (existsSync(path)) completed.resolve();
		await within(completed.promise, label, 30_000);
	} finally {
		signal?.removeEventListener("abort", cancel);
		watcher.close();
	}
}

export async function waitForLog(
	paths: readonly string[],
	pattern: RegExp,
	label: string,
	timeoutMs = 90_000,
): Promise<string> {
	const read = (): string =>
		paths.map((path) => existsSync(path) ? readFileSync(path, "utf8") : "").join("\n");
	const initial = read();
	if (pattern.test(initial)) return initial;
	const completed = Promise.withResolvers<string>();
	const watchers: FSWatcher[] = [];
	const check = () => {
		const output = read();
		pattern.lastIndex = 0;
		if (pattern.test(output)) completed.resolve(output);
	};
	try {
		for (const path of paths) {
			const watcher = watch(path, check);
			watchers.push(watcher);
			watcher.on("error", completed.reject);
		}
		check();
		return await within(completed.promise, label, timeoutMs);
	} finally {
		for (const watcher of watchers) watcher.close();
	}
}

export async function startExitWatcher(
	identity: ProcessIdentity,
	marker: string,
	runtime: string,
	name: string,
	allowAbnormal = false,
	timeoutSeconds = 30,
): Promise<ExitWatcher> {
	const ready = join(runtime, `watch-${name}-${identity.pid}.ready.json`);
	const result = join(runtime, `watch-${name}-${identity.pid}.result.json`);
	const cancellation = new AbortController();
	const readyEvent = waitForPath(ready, `exit watcher ready for ${name}`, cancellation.signal);
	const observedReady = Promise.allSettled([readyEvent]);
	let proc: Subprocess<"ignore", "pipe", "pipe">;
	try {
		proc = Bun.spawn(
		[
			"python3",
			join(import.meta.dir, "actual_wait_exit.py"),
			String(identity.pid),
			identity.fingerprint,
			marker,
			ready,
			result,
			String(timeoutSeconds),
			allowAbnormal ? "any" : "zero",
		],
		{ stdin: "ignore", stdout: "pipe", stderr: "pipe" },
		);
	} catch (error) {
		cancellation.abort();
		await observedReady;
		throw error;
	}
	const stdout = new Response(proc.stdout).text();
	const stderr = new Response(proc.stderr).text();
	try {
		await Promise.race([
			readyEvent,
			proc.exited.then(async () => {
				if (existsSync(ready)) return;
				throw new ActualFixtureError(`exit watcher ended before ready for ${name}: ${await stderr}`);
			}),
		]);
	} catch (error) {
		if (proc.exitCode === null) proc.kill("SIGTERM");
		await within(proc.exited, `failed exit watcher stop for ${name}`, 5_000);
		await Promise.all([stdout, stderr]);
		throw error;
	} finally {
		cancellation.abort();
		await observedReady;
	}
	return {
		identity,
		async wait(): Promise<void> {
			const [code, out, err] = await within(
				Promise.all([proc.exited, stdout, stderr]),
				`kernel exit note for ${name}`,
				35_000,
			);
			if (code !== 0 || !existsSync(result)) {
				throw new ActualFixtureError(`exit watcher failed for ${name}: ${out}${err}`);
			}
		},
		async assertWatching(): Promise<void> {
			if (proc.exitCode === null) return;
			const [out, err] = await Promise.all([stdout, stderr]);
			throw new ActualFixtureError(
				`exit watcher stopped during ${name}: ${proc.exitCode}:${out}${err}`,
			);
		},
		async stop(): Promise<void> {
			if (proc.exitCode === null) proc.kill("SIGTERM");
			await within(proc.exited, `exit watcher stop for ${name}`, 5_000);
			await Promise.all([stdout, stderr]);
		},
	};
}

export async function startLogWatcher(
	paths: readonly string[],
	pattern: string,
	label: string,
): Promise<LogWatcher> {
	const child = Bun.spawn(
		[
			"/usr/bin/python3",
			join(import.meta.dir, "actual_log_watch.py"),
			pattern,
			"90",
			...paths,
		],
		{ stdin: "ignore", stdout: "pipe", stderr: "pipe" },
	);
	const errors = new Response(child.stderr).text();
	const decoder = new TextDecoder();
	let buffer = "";
	const lines: string[] = [];
	const waiters: ((line: string) => void)[] = [];
	const drain = (async () => {
		for await (const chunk of child.stdout) {
			buffer += decoder.decode(chunk, { stream: true });
			let newline: number;
			while ((newline = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, newline);
				buffer = buffer.slice(newline + 1);
				const waiter = waiters.shift();
				if (waiter) waiter(line);
				else lines.push(line);
			}
		}
	})();
	const next = (): Promise<string> => {
		const line = lines.shift();
		if (line !== undefined) return Promise.resolve(line);
		return new Promise((resolve) => waiters.push(resolve));
	};
	try {
		const ready = await within(next(), `${label} watcher ready`, 5_000);
		if (ready !== "ready") {
			throw new ActualFixtureError(`${label} watcher emitted ${ready}`);
		}
	} catch (error) {
		if (child.exitCode === null) child.kill("SIGTERM");
		await within(child.exited, `${label} failed watcher stop`, 5_000);
		await Promise.all([drain, errors]);
		throw error;
	}
	return {
		async expectMatched(): Promise<void> {
			const line = await within(next(), label, 95_000);
			if (line !== "matched") {
				throw new ActualFixtureError(`${label} watcher emitted ${line}`);
			}
			const code = await child.exited;
			await drain;
			if (code !== 0 || buffer.length > 0) {
				throw new ActualFixtureError(`${label} watcher failed: ${await errors}`);
			}
		},
		async stop(): Promise<void> {
			if (child.exitCode === null) child.kill("SIGTERM");
			await within(child.exited, `${label} watcher stop`, 5_000);
			await drain;
			await errors;
		},
	};
}

export function monitorProcessOutput(
	proc: Subprocess<"ignore", "pipe", "pipe">,
	pattern: RegExp,
	label: string,
): { readonly output: () => string; readonly ready: Promise<void> } {
	let output = "";
	const ready = Promise.withResolvers<void>();
	const drain = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
		const reader = stream.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			output = (output + new TextDecoder().decode(value)).slice(-80_000);
			pattern.lastIndex = 0;
			if (pattern.test(output)) ready.resolve();
		}
	};
	void Promise.all([drain(proc.stdout), drain(proc.stderr)]).then(() =>
		ready.reject(new ActualFixtureError(`${label} exited before ready:\n${output}`)));
	return { output: () => output, ready: within(ready.promise, label, 90_000) };
}
