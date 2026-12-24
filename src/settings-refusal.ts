import { homedir } from "node:os";

// Work 0d5f1d7d: engine 5.1.188 (senpi 2026.12.23-4) refuses every tool call of a session whose settings file did not load
// (permission-system/settings-load-guard.ts:9-23, index.ts:236-244 and 359-360). The refusal has no code, error name or
// details field: the tool result text "Permission setup failed: Failed to load <scope> settings at <path>[:line:col]:
// <error>. ..." is the only mark. So only its fixed start is read; test/engine-source/upstream-settings-refusal.test.ts runs the
// engine's own guard and fails when the engine changes that text. The rest of the line (the parser message, which can quote
// the file) is never kept.
const REFUSED = "Permission setup failed: ";
const FAILED_FILE = /^Failed to load (?:global|project) settings at (?!the )(.+?)(?::\d+:\d+)?: /gm;

/** The broken settings files a refused tool result names, home folder as ~; empty for any other result. */
export function settingsRefusalFiles(result: unknown, home = homedir()): string[] {
	const content = typeof result === "object" && result !== null ? (result as { content?: unknown }).content : undefined;
	const text = Array.isArray(content) ? content.filter((part) => part?.type === "text").map((part) => String(part.text ?? "")).join("\n") : "";
	if (!text.startsWith(REFUSED)) return [];
	return [...text.slice(REFUSED.length).matchAll(FAILED_FILE)].map(([, path]) =>
		home.length > 0 && path!.startsWith(home) && /^[\\/]/.test(path!.slice(home.length)) ? `~${path!.slice(home.length)}` : path!);
}
