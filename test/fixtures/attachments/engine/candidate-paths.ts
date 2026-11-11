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

/** Parallel test processes may race on an atomic rename; the loser re-runs the step, which verifies the winner's tree. */
export async function once<T>(step: () => T | Promise<T>, done: () => boolean): Promise<T> {
	try {
		return await step();
	} catch (error) {
		if (!done()) throw error;
		return await step();
	}
}
