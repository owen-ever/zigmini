import { existsSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/**
 * Bug 704: a draining engine host records every session it parks for the next host of ITS socket
 * (`<agent dir>/rpc-host-daemon/<endpoint>/handover-parked/*.json`). An update's next host is on the other slot's socket, so nobody
 * reads that record until the update after next. By then the session has gone on elsewhere, and the new host of the slot opened it by
 * itself as "nobody is here", which held the continuation of its turn. The gateway opens its sessions by their files, so a
 * generation that an update starts drops the parks an earlier generation of its slot left. Returns how many it dropped.
 */
export function dropLeftParks(agentDir: string, socket: string): number {
	const root = join(agentDir, "rpc-host-daemon");
	if (!existsSync(root)) return 0;
	let dropped = 0;
	for (const endpoint of readdirSync(root)) {
		const parked = join(root, endpoint, "handover-parked");
		if (!existsSync(parked) || !serves(join(root, endpoint, "endpoint.json"), socket)) continue;
		for (const name of readdirSync(parked)) {
			if (!name.endsWith(".json")) continue;
			rmSync(join(parked, name));
			dropped++;
		}
	}
	return dropped;
}

function serves(endpointFile: string, socket: string): boolean {
	try {
		const endpoint = JSON.parse(readFileSync(endpointFile, "utf8")) as { socket?: unknown };
		return typeof endpoint.socket === "string" && canonical(endpoint.socket) === canonical(socket);
	} catch {
		return false;
	}
}

/** The socket file itself is gone between two hosts; its folder is not. */
function canonical(socket: string): string {
	return join(realpathSync(dirname(socket)), basename(socket));
}
