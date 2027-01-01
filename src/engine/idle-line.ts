import { STALL_MS } from "./artifact-install.ts";

/**
 * Bug 1038: what every Bun gets that loads packages. By itself Bun waits six minutes on a connection that is there and brings nothing, as on a Wi-Fi
 * that has lost its line, and it tries six times. With this it waits as long as our own downloads do, so six tries end within four minutes. Each byte
 * begins the time anew: a slow line does not end.
 *
 * It has a file of its own for the updates: the old version's program can load a file of the new package late, and that one must not ask
 * artifact-install.ts, which is in memory since before, for a name that the old version does not have.
 */
export const BUN_IDLE = { BUN_CONFIG_HTTP_IDLE_TIMEOUT: String(STALL_MS / 1000) };

/** Whether `output` says that the line brought nothing or broke: in Bun's words for a download, or in those of our own downloads. */
export function lineDied(output: string): boolean {
	return /^error: (?:Timeout|Connection\w+|DNSResolveFailed|FailedToOpenSocket) downloading |stalled: nothing arrived for /m.test(output);
}
