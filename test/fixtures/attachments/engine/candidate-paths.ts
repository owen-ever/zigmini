// Bug 304: where the attachment engine candidate lives. Side-effect free so watchers can mutate it.
import { join } from "node:path";

export interface CandidateLocation {
	readonly candidateRoot: string;
	readonly engineRoot: string;
	readonly override: string | undefined;
}

/** Explicit ATTACHMENT_ENGINE_ROOT wins; otherwise a manifest-hashed cache outside the repository. */
export function candidateLocation(env: Record<string, string | undefined>, temp: string, manifestSha256: string): CandidateLocation {
	const override = env.ATTACHMENT_ENGINE_ROOT || undefined;
	const candidateRoot = join(env.ATTACHMENT_ENGINE_CACHE || join(temp, "zgw-attachment-engine"), manifestSha256);
	return { candidateRoot, engineRoot: override ?? join(candidateRoot, "omo", "5.1.51-zgw.4"), override };
}

/** Bug 323: the platform Claude SDK executable an engine tree needs (the stock install's optional dependency). */
export function sdkExecutable(engine: string, platform: string, arch: string): string {
	return join(engine, "node_modules", "@anthropic-ai", `claude-agent-sdk-${platform}-${arch}`, "claude");
}

/** Bug 323: an engine tree in the cache is usable only when both the entry file and the SDK executable exist. */
export function engineComplete(engine: string, platform: string, arch: string, exists: (path: string) => boolean): boolean {
	return exists(join(engine, "node_modules", "omo-ai", "bin", "omo.js")) && exists(sdkExecutable(engine, platform, arch));
}

/** Parallel test processes may race on an atomic rename; the loser re-runs the step, which verifies the winner's tree. */
export async function once<T>(step: () => T | Promise<T>, done: () => boolean): Promise<T> {
	try {
		return await step();
	} catch (error) {
		if (!done()) throw error;
		return await step();
	}
}
