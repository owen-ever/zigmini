import { expect, test } from "bun:test";

function startCheck(mode?: "cancel") {
	const fixture = new URL("../fixtures/attachments/runtime/q03-sdk-proxy-check.py", import.meta.url).pathname;
	const proxy = new URL("../fixtures/attachments/runtime/q03-sdk-proxy.py", import.meta.url).pathname;
	const broker = new URL("../fixtures/attachments/runtime/q03-sdk-broker.py", import.meta.url).pathname;
	return Bun.spawn(["/Library/Developer/CommandLineTools/usr/bin/python3", "-B", fixture, proxy, broker, ...(mode ? [mode] : [])], {
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		env: { HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, PATH: "/usr/bin:/bin", LANG: "C" },
		signal: AbortSignal.timeout(15_000),
	});
}

test("Q03 SDK proxy forwards input and output through directional descriptors", async () => {
	const child = startCheck();
	const [exit, stdout, stderr] = await Promise.all([
		child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
	]);
	expect({ exit, stdout: stdout.trim(), stderr: stderr.trim() }).toEqual({
		exit: 0, stdout: "Q03_SDK_PROXY_IO_OK", stderr: "",
	});
});

test("Q03 SDK proxy fixture reaps its proxy when interrupted", async () => {
	const child = startCheck("cancel");
	const reader = child.stdout.getReader();
	const decoder = new TextDecoder();
	let stdout = "";
	while (!stdout.includes("Q03_PROXY_READY\n")) {
		const chunk = await reader.read();
		if (chunk.done) throw new Error("proxy_ready_missing");
		stdout += decoder.decode(chunk.value, { stream: true });
	}
	child.kill("SIGTERM");
	while (true) {
		const chunk = await reader.read();
		if (chunk.done) break;
		stdout += decoder.decode(chunk.value, { stream: true });
	}
	const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	expect({ exit, stdout: stdout.trim(), stderr: stderr.trim() }).toEqual({
		exit: 2, stdout: "Q03_PROXY_READY\nQ03_PROXY_CLEANED", stderr: "",
	});
});
