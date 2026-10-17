import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The real CLI only runs on an Apple Silicon Mac: setup refuses another process.platform/arch with exit 2, and stop and
// doctor ask launchctl. Tests that run the real CLI give it this controlled platform on macOS and on the Linux CI runner
// alike: Bun preloads MAC_PRELOAD (Darwin arm64) and PATH starts with a launchctl that answers `print` exactly like
// macOS for a label that is not registered (exit 113) and refuses every other subcommand, so nothing can touch launchd.
export const MAC_PRELOAD = join(import.meta.dir, "../fixtures/mac-platform-preload.ts");

export function macToolsDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mac-tools-"));
	writeFileSync(join(dir, "launchctl"), [
		"#!/bin/sh",
		'if [ "$1" = print ]; then echo "Bad request." >&2; echo "Could not find service \\"${2##*/}\\" in domain for user gui: $(id -u)" >&2; exit 113; fi',
		'echo "fake launchctl answers only print: $*" >&2',
		"exit 125",
		"",
	].join("\n"));
	chmodSync(join(dir, "launchctl"), 0o755);
	return dir;
}
