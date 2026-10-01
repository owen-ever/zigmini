import {
	existsSync,
	watch,
	writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

class OperatorError extends Error {
	override readonly name = "OperatorError";
}

async function waitForRelease(path: string): Promise<void> {
	const completed = Promise.withResolvers<void>();
	const watcher = watch(dirname(path), () => {
		if (existsSync(path)) completed.resolve();
	});
	watcher.on("error", (error) => completed.reject(error));
	const timer = setTimeout(
		() => completed.reject(new OperatorError("operator release latch timed out")),
		30_000,
	);
	try {
		if (existsSync(path)) completed.resolve();
		await completed.promise;
	} finally {
		clearTimeout(timer);
		watcher.close();
	}
}

async function main(): Promise<void> {
	const [bundle, root, receipt, release, stdout, stderr] = process.argv.slice(2);
	if (!bundle || !root || !receipt || !release || !stdout || !stderr) {
		throw new OperatorError("operator arguments missing");
	}
	const bridge = Bun.spawn(
		[
			"/bin/sh",
			"-c",
			'kill -STOP $$; exec "$@"',
			"actual-replacement",
			process.execPath,
			bundle,
			`--fixture-root=${root}`,
		],
		{
			env: process.env,
			stdin: "ignore",
			stdout: Bun.file(stdout),
			stderr: Bun.file(stderr),
		},
	);
	bridge.unref();
	writeFileSync(receipt, `${JSON.stringify({
		operatorPid: process.pid,
		bridgePid: bridge.pid,
	})}\n`, { flag: "wx", mode: 0o600 });
	await waitForRelease(release);
}

await main();
