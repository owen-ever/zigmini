// Bug 304: modules that use the engine at load time import from here, so the candidate is built first.
import { buildCandidate } from "./candidate.ts";

export { candidateRoot, manifestSha256 } from "./candidate.ts";
export const engineRoot = await buildCandidate();
