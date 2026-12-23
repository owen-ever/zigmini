import { isWindows, platformPath } from "./runtime/platform.ts";

/** A conversation's stored thread id when it names a session file: an absolute path by the rules of the platform (improvement 700). */
export function storedSessionFile(threadId: string | null | undefined, platform: string = process.platform): string | null {
	return threadId && platformPath(platform).isAbsolute(threadId) ? threadId : null;
}

/** The session file of a conversation that has none yet. */
export function defaultSessionFile(sessionDir: string, convId: string, platform: string = process.platform): string {
	const name = `zgw-${convId}.jsonl`;
	return isWindows(platform) ? platformPath(platform).join(sessionDir, name) : `${sessionDir.replace(/\/$/, "")}/${name}`;
}
