import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requestDrain } from "../../src/engine/drain-request.ts";
import { engine } from "../../src/engine/index.ts";
import { engineProbe, waitForEngine } from "../../src/engine/ready.ts";
import { connectEngineSocket } from "../../src/engine/rpc-socket.ts";
import { createDrainFolder } from "../../src/engine/windows-stop.ts";
import { isolatedBridgeEnvironment, omoUnderTest, within } from "./harness.ts";

// Improvement 700: Windows has no SIGUSR1, so a Windows bridge drains its engine only through a file whose folder and name are the
// engine's own. An engine that renames it would ignore every drain without a word. The engine watches the file on every platform,
// so a Mac can hold this too.
test("the engine drains and exits when its request lands in the folder of its generation, without a signal", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-drain-"));
	const socketPath = join(root, "rpc.sock");
	const agentDir = join(root, "agent");
	const folder = createDrainFolder(join(root, "run"), "a", "generation-1");
	const binary = omoUnderTest();
	const host = Bun.spawn(engine.launchCommand({ home: root, socket: socketPath, sessionDir: join(root, "sessions"), extensions: [], bin: binary }), {
		cwd: root, env: { ...isolatedBridgeEnvironment(process.env), HOME: root, ...engine.env(agentDir), ...folder.env },
		stdin: "ignore", stdout: "ignore", stderr: "ignore",
	});
	try {
		await waitForEngine(host, engineProbe(socketPath, () => connectEngineSocket({ socketPath, binary, agentDir })));
		(await connectEngineSocket({ socketPath, binary, agentDir })).destroy();
		expect(host.exitCode).toBeNull();
		requestDrain(folder.request);
		expect(await within(host.exited, "the drain through the request file", 60_000)).toBe(0);
	} finally {
		if (host.exitCode === null) {
			host.kill("SIGKILL");
			await host.exited;
		}
		rmSync(root, { recursive: true, force: true });
	}
}, 150_000);
