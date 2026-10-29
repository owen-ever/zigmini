import { dirname, join } from "node:path";

export type SchemaUpdateEnvironment = Record<string, string> & {
	HOME: string;
	TMPDIR: string;
	BUN_INSTALL: string;
};

/** Explicit allowlist: no parent gateway, provider, auth, agent-dir or RPC controls. */
export function schemaUpdateEnvironment(root: string, inherited: Readonly<Record<string, string | undefined>>): SchemaUpdateEnvironment {
	return {
		PATH: `${join(root, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
		HOME: join(root, "home"), USER: inherited.USER ?? "", LOGNAME: inherited.LOGNAME ?? inherited.USER ?? "",
		TMPDIR: join(root, "tmp"), BUN_INSTALL: join(root, "bun"),
		BUN_INSTALL_CACHE_DIR: join(root, "cache", "install"),
		NODE_COMPILE_CACHE: join(root, "cache", "node"), BUN_RUNTIME_TRANSPILER_CACHE_PATH: join(root, "cache", "bun"),
		OMO_MEMORY_HOME: join(root, "memory"), DO_NOT_TRACK: "1", LANG: "en_US.UTF-8",
		...(inherited.ZIGMINI_PRIVATE_STRINGS ? { ZIGMINI_PRIVATE_STRINGS: inherited.ZIGMINI_PRIVATE_STRINGS } : {}),
	};
}

// Machine-readable probe for the real owned service child. Never print values of inherited controls.
if (import.meta.main) console.log(`SCHEMA_ENV ${JSON.stringify({ home: process.env.HOME, keys: Object.keys(process.env).sort() })}`);
