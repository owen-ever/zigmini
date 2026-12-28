import { chmodSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { CommandKeeper, type PtySession } from "../../src/keeper/keeper.ts";
import type { StartOptions } from "../../src/keeper/protocol.ts";

/**
 * Bug 704: `bun command-keeper.ts <socket> <pi-pty module>`, started by src/keeper/client.ts. Everything it needs is loaded before it
 * says that it is ready, so it goes on after the cleanup removed the package or engine folder it came from. On Windows it also gets
 * the keepers' folder, for the record by which `zigmini stop` finds it and asks it to end (src/keeper/record.ts).
 */
const [socket, module, dir] = process.argv.slice(2) as [string, string, string?];
const [secret, pty, windows] = await Promise.all([
	new Response(Bun.stdin.stream()).text().then((text) => text.trim()),
	import(module) as Promise<{ TerminalSession: new (options: StartOptions) => PtySession }>,
	dir === undefined ? null : Promise.all([import("../../src/keeper/record.ts"), import("../../src/runtime/windows-command.ts")]),
]);
let forget = (): void => {};
const end = (code: number): never => {
	if (process.platform !== "win32") rmSync(socket, { force: true });
	forget();
	process.exit(code);
};
const keeper = new CommandKeeper({ secret, open: (options) => new pty.TerminalSession(options), onIdle: () => end(0),
	...(windows !== null && process.platform === "win32" ? { hold: () => windows[1].holdCommand() } : {}) });
const stop = () => void keeper.stop().then(() => end(0));
if (windows !== null) forget = await windows[0].writeRecord(dir!, stop);
const server = createServer((connection) => keeper.connect(connection));
// Only the socket is private from its first moment; the commands get the mask they always had.
const mask = process.umask(0o077);
server.listen(socket, () => {
	process.umask(mask);
	if (process.platform !== "win32") chmodSync(socket, 0o600);
	console.log("ready");
});
// The engine's end is not the keeper's: only its commands and its connections keep it.
process.on("SIGHUP", () => {});
process.on("SIGTERM", stop);
