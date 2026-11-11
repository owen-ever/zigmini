import { closeSync, constants, openSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";
import { Q03BoundaryError } from "./live-q03-policy.ts";

/** Checks only the exact credential bytes in regular files owned by this run. */
export function q03CredentialWritten(root: string, credential: string | readonly string[], chunkSize = 65_536): boolean {
	const needles = (typeof credential === "string" ? [credential] : credential).map((value) => Buffer.from(value));
	if (needles.length === 0 || needles.some((needle) => needle.length === 0) ||
		!Number.isSafeInteger(chunkSize) || chunkSize < 1) {
		throw new Q03BoundaryError("invalid_request");
	}
	const maxLength = Math.max(...needles.map((needle) => needle.length));
	const directories = [root];
	while (directories.length > 0) {
		const directory = directories.pop();
		if (directory === undefined) break;
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			const path = join(directory, entry.name);
			if (entry.isDirectory()) {
				directories.push(path);
			} else if (entry.isFile()) {
				const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
				try {
					const buffer = Buffer.allocUnsafe(chunkSize);
					let previous = Buffer.alloc(0);
					for (;;) {
						const count = readSync(fd, buffer, 0, buffer.length, null);
						if (count === 0) break;
						const part = Buffer.concat([previous, buffer.subarray(0, count)]);
						for (const needle of needles) {
							if (part.includes(needle)) return true;
						}
						previous = part.subarray(Math.max(0, part.length - maxLength + 1));
					}
				} finally {
					closeSync(fd);
				}
			}
		}
	}
	return false;
}
