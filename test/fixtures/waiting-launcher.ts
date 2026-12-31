import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * The omo of `omo` in the process shape of Windows (bug 984): the launcher starts the engine as its child and waits for it. On a Mac
 * the launcher becomes the engine with execve; without that function it takes the way it takes on Windows (omo-ai bin/lib/launcher.js).
 * It lies in a package folder of its own in `dir`, because the bridge finds the engine's connection code from the place of the launcher.
 */
export function waitingLauncher(dir: string, omo: string): string {
	const launcher = realpathSync(omo);
	const modules = join(dir, "node_modules");
	const script = join(modules, "omo-ai", "bin", "omo.js");
	const preload = join(dir, "no-execve.js");
	mkdirSync(dirname(script), { recursive: true });
	symlinkSync(join(dirname(dirname(dirname(launcher))), "@code-yeongyu"), join(modules, "@code-yeongyu"));
	writeFileSync(join(modules, "omo-ai", "package.json"), JSON.stringify({ name: "omo-ai" }));
	writeFileSync(preload, "process.execve = undefined;\n");
	writeFileSync(script, `#!/bin/sh\nexec "${process.execPath}" --preload "${preload}" "${launcher}" "$@"\n`, { mode: 0o755 });
	return script;
}
