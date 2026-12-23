import { isWindows, platformPath } from "./runtime/platform.ts";

/** A conversation's stored thread id when it names a session file: an absolute path by the rules of the platform (improvement 700). */
export function storedSessionFile(threadId: string | null | undefined, platform: string = process.platform): string | null {
	return threadId && platformPath(platform).isAbsolute(threadId) ? threadId : null;
}

/** A new file in the session folder, spelled as the engine spells it back: the two are compared as text, and one that differs holds every later move. */
export function sessionFileIn(sessionDir: string, name: string, platform: string = process.platform): string {
	return isWindows(platform) ? platformPath(platform).join(sessionDir, name) : `${sessionDir.replace(/\/$/, "")}/${name}`;
}

/** The session file of a conversation that has none yet. */
export function defaultSessionFile(sessionDir: string, convId: string, platform: string = process.platform): string {
	return sessionFileIn(sessionDir, `zgw-${convId}.jsonl`, platform);
}
