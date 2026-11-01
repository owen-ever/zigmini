#!/usr/bin/env bun
/**
 * bun run formal:check [<repo>] (improvement 250). Runs the formal verification tools that the gateway setting turned
 * on and installed; off, not installed and no model are reported as skips with exit 0. Heavy: run it through
 * `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run formal:check` (the time limit is ZGW_FORMAL_TIMEOUT_S, 600 s).
 */
import { resolve } from "node:path";
import { formalCheck } from "../src/formal-verification.ts";
import { runtimePaths } from "../src/runtime/paths.ts";

const paths = runtimePaths();
const code = await formalCheck({
	repo: resolve(process.argv[2] ?? process.cwd()),
	settingsFile: paths.formalVerificationFile,
	toolsDir: paths.formalToolsDir,
	timeoutS: Number(process.env.ZGW_FORMAL_TIMEOUT_S ?? 600),
}, {
	run: async (cmd, args, cwd) => await Bun.spawn([cmd, ...args], { cwd, stdout: "inherit", stderr: "inherit" }).exited,
	log: (line) => console.log(line),
});
process.exit(code);
