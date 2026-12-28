import { join } from "node:path";
import { serviceBase } from "../../src/supervisor/launch.ts";

/**
 * Improvement 700: `bun command-keeper-launch.ts <socket> <pi-pty module> <keeper folder>` starts the command keeper on Windows and ends
 * at once. taskkill finds a tree by its parents, detached or not, so a keeper that the engine started itself would end with the
 * engine, and the commands with it. The keeper gets the engine's pipes: the secret comes in, "ready" goes out.
 */
const [socket, pty, dir] = process.argv.slice(2) as [string, string, string];
Bun.spawn([process.execPath, join(import.meta.dir, "command-keeper.ts"), socket, pty, dir],
	{ cwd: dir, env: serviceBase(process.env), stdin: "inherit", stdout: "inherit", stderr: "ignore", detached: true, windowsHide: true }).unref();
