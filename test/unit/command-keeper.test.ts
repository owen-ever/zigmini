import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as client from "../../src/keeper/client.ts";
import * as keeper from "../../src/keeper/keeper.ts";
import * as protocol from "../../src/keeper/protocol.ts";
import { GUARDS } from "./command-keeper.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
const onMac = process.platform === "win32" ? test.skip : test;
/** Windows has a named pipe instead of a socket file: it has no path limit, no folder and no file mode. */
const MAC_HOST = new Set([
	"704 a socket path that is too long for a Mac is refused before a keeper starts",
	"704 the socket is the user's own, in a folder of the installation",
]);
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(guard.name, () => guard.run({ client, keeper, protocol }));

const ROOT = join(import.meta.dir, "../..");

// Needs sh, ps, umask and a socket file; windows-keeper.test.ts runs a real keeper on Windows.
onMac("704 a running keeper needs neither the package nor the engine folder it came from, and only its user can open its socket", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-keeper-"));
	try {
		// A generation snapshot and an engine folder that the cleanup removes while the command runs.
		for (const part of ["src/keeper", "host/omo-bridge/command-keeper.ts"]) cpSync(join(ROOT, part), join(dir, "package", part), { recursive: true });
		const pty = join(dir, "engine", "session.ts");
		writeFileSync(join(dir, "package", "package.json"), "{}");
		cpSync(join(ROOT, "test/fixtures/keeper-pty.ts"), pty);
		const copy = await import(join(dir, "package/src/keeper/client.ts")) as typeof client;
		const kept = await new copy.KeeperClient(join(dir, "k")).start({ command: "sh", args: ["-c", "umask; exec cat"], cols: 80, rows: 24 }, pty);
		const { socket, token } = kept.record;
		expect(statSync(socket).mode & 0o777).toBe(0o600);
		const shown = Bun.spawnSync(["ps", "-axww", "-o", "command="]).stdout.toString().split("\n").find((line) => line.includes(socket))!;
		expect([shown.includes(pty), shown.includes(token)]).toEqual([true, false]);
		kept.detach();
		rmSync(join(dir, "package"), { recursive: true });
		rmSync(join(dir, "engine"), { recursive: true });
		const next = (await new client.KeeperClient(join(dir, "k")).attach({ socket, token }))!;
		let output = "";
		const echoed = Promise.withResolvers<void>();
		const handle = next.handle((chunk) => {
			output += chunk;
			if (output.endsWith("still here\n")) echoed.resolve();
		});
		handle.write("still here\n");
		await echoed.promise;
		expect(output).toBe(`${Bun.spawnSync(["sh", "-c", "umask"]).stdout}still here\n`);
		handle.kill();
		expect(await handle.waitExit()).toMatchObject({ exitCode: 143 });
		expect(readdirSync(dir)).toEqual(["k"]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);
