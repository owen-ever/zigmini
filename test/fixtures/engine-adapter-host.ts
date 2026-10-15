#!/usr/bin/env bun
import { createServer } from "node:net";

// A process-level engine stand-in: no models, accounts, sessions, or detached helpers.
const socket = process.argv[process.argv.indexOf("--listen") + 1]?.replace("unix://", "");
if (!socket) throw new Error("listen_socket_missing");
const server = createServer((connection) => connection.end());
server.listen(socket, () => console.log(JSON.stringify({
	type: "engine-ready", pid: process.pid, args: process.argv.slice(2),
	env: Object.fromEntries(Object.entries(process.env).sort(([a], [b]) => a.localeCompare(b))),
})));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
