// Reuse compiled code, not module state. Each evaluation still receives fresh
// bindings, and each replay gets a different source map.
type CompiledModule = {
	readonly imports: readonly { readonly names: string; readonly from: string; readonly exported: boolean }[];
	readonly run: (scope: object) => Record<string, unknown>;
};

const modules = new WeakMap<ReadonlyMap<string, string>, Map<string, CompiledModule>>();

export function compileCompactionModule(sources: ReadonlyMap<string, string>, original: string): CompiledModule {
	const cache = modules.get(sources) ?? new Map<string, CompiledModule>();
	modules.set(sources, cache);
	const cached = cache.get(original);
	if (cached) return cached;
	const imports: CompiledModule["imports"][number][] = [];
	let body = original.replace(/^(import|export) (\{[^}]*\}|\* as \w+) from "([^"]+)";\n/gm, (_all, kind: string, names: string, from: string) => {
		imports.push({ names: names.trim(), from, exported: kind === "export" });
		return "";
	});
	const names = [...body.matchAll(/^export (?:async )?(?:function\*?|class|const|let) (\w+)/gm)].map((match) => match[1]);
	if (body.includes("export default function")) names.push("compactionExtension");
	body = body.replace(/^export default function /gm, "function ").replace(/^export /gm, "");
	const factory = new Function("scope", `with(scope) { ${body}\nreturn {${names.join(",")}}; }`);
	const compiled: CompiledModule = { imports, run: (scope) => factory(scope) };
	cache.set(original, compiled);
	return compiled;
}
