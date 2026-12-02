#!/usr/bin/env bun
// Entry of the session git hooks the bridge writes (src/security/git-guard.ts writeGuardHooks): bun hook.ts <hook> <args>.
import { join } from "node:path";
import { runtimeHome } from "../../src/runtime/paths.ts";
import { GUARD_ENV_PACKAGE, guardHome, runHook } from "../../src/security/git-guard.ts";
import { readUiLanguage } from "../../src/ui-language.ts";

const [name = "", ...args] = process.argv.slice(2);
const input = name === "pre-push" ? await new Response(Bun.stdin.stream()).text() : "";
const packageRoot = process.env[GUARD_ENV_PACKAGE] ?? join(import.meta.dir, "..", "..");
const result = await runHook(name, args, input, process.env, process.cwd(), { packageRoot, lang: readUiLanguage(guardHome(process.env) ?? runtimeHome()) });
if (result.message) process.stderr.write(result.message);
process.exit(result.code);
